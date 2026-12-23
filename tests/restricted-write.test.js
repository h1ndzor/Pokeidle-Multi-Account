// Temporário exclusivo do escritor restrito: só apaga o arquivo que ele mesmo criou.
const test = require('node:test');
const assert = require('node:assert/strict');
const { writeRestricted } = require('../src/restricted-write');

function fakeFs({ failOpen = null, failWrite = false, failRename = false } = {}) {
  const calls = { open: [], writes: [], closes: [], renames: [], removed: [] };
  let fdSeq = 0;
  return {
    calls,
    openSync(file, flags, mode) {
      calls.open.push([file, flags, mode]);
      if (failOpen) throw failOpen;
      return ++fdSeq;
    },
    writeFileSync(fd, data) {
      calls.writes.push([fd, data]);
      if (failWrite) throw new Error('disco cheio');
    },
    closeSync(fd) { calls.closes.push(fd); },
    renameSync(from, to) {
      calls.renames.push([from, to]);
      if (failRename) throw new Error('rename falhou');
    },
    rmSync(file, options) { calls.removed.push([file, options]); }
  };
}

test('colisão no nome do temporário (EEXIST) preserva o arquivo alheio e não chama rmSync', () => {
  const eexist = Object.assign(new Error('EEXIST: arquivo existe'), { code: 'EEXIST' });
  const disk = fakeFs({ failOpen: eexist });
  assert.throws(() => writeRestricted(disk, '/dados/preferences.json', 'dados'), /EEXIST/);
  assert.equal(disk.calls.open.length, 1);
  assert.equal(disk.calls.open[0][1], 'wx');
  assert.equal(disk.calls.open[0][2], 0o600);
  assert.equal(disk.calls.writes.length, 0, 'nada foi escrito');
  assert.equal(disk.calls.removed.length, 0, 'não apaga arquivo que não criou');
});

test('falha depois de criar o temporário fecha o descritor e limpa só o próprio temporário', () => {
  const disk = fakeFs({ failRename: true });
  assert.throws(() => writeRestricted(disk, '/dados/preferences.json', 'dados'), /rename falhou/);
  const [fd, data] = disk.calls.writes[0];
  assert.equal(data, 'dados');
  assert.deepEqual(disk.calls.closes, [fd], 'descritor fechado');
  assert.equal(disk.calls.removed.length, 1);
  assert.equal(disk.calls.removed[0][0], disk.calls.open[0][0], 'apaga o temporário que criou');
  assert.equal(disk.calls.removed[0][0], disk.calls.renames[0][0]);
  assert.deepEqual(disk.calls.removed[0][1], { force: true });
});

test('falha ao escrever no temporário próprio também fecha o descritor e limpa', () => {
  const disk = fakeFs({ failWrite: true });
  assert.throws(() => writeRestricted(disk, '/dados/preferences.json', 'dados'), /disco cheio/);
  assert.equal(disk.calls.closes.length, 1, 'descritor fechado mesmo com erro de escrita');
  assert.equal(disk.calls.closes[0], disk.calls.writes[0][0]);
  assert.equal(disk.calls.removed.length, 1);
  assert.equal(disk.calls.removed[0][0], disk.calls.open[0][0]);
  assert.equal(disk.calls.renames.length, 0, 'sem rename');
});
