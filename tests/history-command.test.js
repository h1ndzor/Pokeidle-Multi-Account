const test = require('node:test');
const assert = require('node:assert/strict');
const { allowed } = require('../src/command-guard');
const run = require('../src/history-command');
const empty = require('../src/history').empty;
function fixture() {
  const io = {
    privacy: false, locked: false, files: [],
    ensureActive() { if (io.locked) throw Error('Bloqueado'); },
    options: () => ({ privacy: io.privacy, accountCount: 2 }),
    choose: async () => ({ filePath: 'teste.csv' }),
    snapshot: () => empty(), write: (...args) => io.files.push(args)
  };
  return io;
}
test('histórico exclusivo da UI sem argumentos e desbloqueada', () => {
  for (const cmd of ['history-read','history-export']) {
    assert.ok(allowed('ui', cmd));
    for (const origin of ['lock','rail','status','report','recovery']) assert.ok(!allowed(origin, cmd));
    for (const arg of [null, false, 'teste.csv', {}]) assert.ok(!allowed('ui', cmd, arg));
    assert.ok(!allowed('ui', cmd, undefined, true));
  }
});
test('histórico e CSV respeitam privacidade inclusive durante o diálogo', async () => {
  for (const before of [false,true]) {
    const io = fixture();
    io.privacy = before;
    const view = await run('history-read', undefined, io);
    assert.equal(view.daily[0].accounts.length, before ? 0 : 2);
    io.choose = () => { io.privacy = !before; return { filePath:'teste.csv' }; };
    assert.equal(await run('history-export', undefined, io), true);
    const lines = io.files[0][1].trim().split('\r\n').slice(1);
    assert.equal(lines.length, 22);
    assert.ok(lines.every(line => line.split(',')[3] === '0'));
  }
});
test('bloqueio antes ou durante o diálogo impede escrita', async () => {
  for (const before of [false,true]) {
    const io = fixture();
    io.locked = before;
    io.choose = () => { io.locked = true; return { filePath:'teste.csv' }; };
    await assert.rejects(run('history-export', undefined, io), /Bloqueado/);
    assert.deepEqual(io.files, []);
  }
});
test('cancelamento e extensão indevida não gravam arquivo', async () => {
  const io = fixture();
  io.choose = () => ({ canceled:true });
  assert.equal(await run('history-export', undefined, io), false);
  io.choose = () => ({ filePath:'teste.json' });
  await assert.rejects(run('history-export', undefined, io), /Extensão/);
  assert.deepEqual(io.files, []);
});
