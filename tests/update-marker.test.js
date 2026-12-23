const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createUpdateMarker } = require('../src/update-marker');

// fs de mentira: disco em memória, para testar sem tocar em arquivo nenhum de verdade.
function fakeFs(initial = {}) {
  const disk = { ...initial };
  const writes = [];
  return {
    disk, writes,
    fs: {
      writeFileSync: (file, data, options) => { writes.push([file, data, options]); disk[file] = data; },
      readFileSync: file => { if (!(file in disk)) throw Object.assign(Error('ENOENT'), { code: 'ENOENT' }); return disk[file]; },
      rmSync: file => { delete disk[file]; }
    }
  };
}

test('grava a versão esperada e confere na abertura seguinte', () => {
  const env = fakeFs();
  const marker = createUpdateMarker({ file: 'marca.json', fs: env.fs, now: () => 1 });
  assert.equal(marker.mark('1.3.0'), true);
  assert.equal(marker.consume(), '1.3.0');
  assert.equal(marker.consume(), null, 'uma conferência por abertura');
  assert.equal('marca.json' in env.disk, false, 'a marca sai do disco depois da conferência');
});

test('sem marca não há versão esperada', () => {
  const marker = createUpdateMarker({ file: 'marca.json', fs: fakeFs().fs, now: () => 1 });
  assert.equal(marker.consume(), null);
});

test('arquivo quebrado não derruba a conferência e sai do caminho', () => {
  const env = fakeFs({ 'marca.json': '{ versão quebrada' });
  const marker = createUpdateMarker({ file: 'marca.json', fs: env.fs, now: () => 1 });
  assert.equal(marker.consume(), null);
  assert.equal('marca.json' in env.disk, false);
});

test('conteúdo sem versão válida vale como sem marca', () => {
  const marker = createUpdateMarker({ file: 'marca.json', fs: fakeFs({ 'marca.json': JSON.stringify({ at: 5 }) }).fs, now: () => 1 });
  assert.equal(marker.consume(), null);
});

test('falha de disco na gravação não lança e não atrapalha a saída', () => {
  const fs = { writeFileSync: () => { throw Error('ENOSPC'); }, readFileSync: () => { throw Error('ENOENT'); }, rmSync: () => {} };
  const marker = createUpdateMarker({ file: 'marca.json', fs, now: () => 1 });
  assert.equal(marker.mark('1.3.0'), false);
});

test('versão vazia ou não textual não grava marca', () => {
  const env = fakeFs();
  const marker = createUpdateMarker({ file: 'marca.json', fs: env.fs, now: () => 1 });
  assert.equal(marker.mark(''), false);
  assert.equal(marker.mark(null), false);
  assert.deepEqual(env.writes, [], 'nada foi gravado no disco');
});
