// Marca da versão esperada na saída comum (main.js): a instalação automática do electron-updater roda no evento
// 'quit' do app e NÃO emite before-quit-for-update. Fatia literal do código (comentário … antes do before-quit)
// rodando no vm, com um app de mentira que guarda os ouvintes registrados.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');

function setup({ armed, ready = true, version = '1.3.0', markResult = true, exitCode = 0, quittingForInstall = false } = {}) {
  const calls = { marks: [], markQuitting: 0, tray: 0, errors: [] };
  const context = {
    app: { handlers: {}, on(name, fn) { (this.handlers[name] ??= []).push(fn); } },
    updates: { getState: () => ({ phase: ready ? 'ready' : 'idle', nextVersion: version }), markQuitting: () => calls.markQuitting++ },
    applicationUpdater: { autoInstallOnAppQuit: armed },
    updateMarker: { mark: value => { calls.marks.push(value); return markResult; } },
    appLog: { error: (...args) => calls.errors.push(args.join(' ')), info() {} },
    trayControl: { markQuitting: () => calls.tray++ },
    quittingForInstall
  };
  const start = main.indexOf('// Instalação automática ao sair');
  const end = main.indexOf("app.on('before-quit'", start);
  assert.ok(start > 0 && end > start, 'fatia da marca na saída encontrada no main.js');
  vm.runInNewContext(main.slice(start, end), context);
  return { context, calls };
}

const fireQuit = (context, exitCode = 0) => context.app.handlers.quit[0]({ /* evento */ }, exitCode);

test('saída comum com a instalação armada grava a marca e confirma a saída', () => {
  const { context, calls } = setup({ armed: true });
  fireQuit(context);
  assert.deepEqual(calls.marks, ['1.3.0'], 'a versão esperada fica registrada para a conferência da abertura seguinte');
  assert.equal(calls.markQuitting, 1);
  assert.equal(calls.tray, 1);
  assert.deepEqual(calls.errors, []);
});

test('sem a instalação armada, a saída comum não marca nada', () => {
  const { context, calls } = setup({ armed: false });
  fireQuit(context);
  assert.deepEqual(calls.marks, []);
  assert.equal(calls.markQuitting, 0);
  assert.equal(calls.tray, 0);
});

test('sessões sem gravar desarmaram a instalação: a saída comum não marca', () => {
  // O desarme troca autoInstallOnAppQuit antes do 'quit': sem marca, a conferência seguinte não acusa
  // "atualização não terminou" de uma saída que não ia instalar.
  const { context, calls } = setup({ armed: false, ready: true });
  fireQuit(context);
  assert.deepEqual(calls.marks, []);
});

test('saída com código diferente de zero não marca', () => {
  const { context, calls } = setup({ armed: true });
  fireQuit(context, 1);
  assert.deepEqual(calls.marks, []);
});

test('a saída do instalador já foi marcada no evento próprio', () => {
  const { context, calls } = setup({ armed: true, quittingForInstall: true });
  fireQuit(context);
  assert.deepEqual(calls.marks, []);
  assert.equal(calls.markQuitting, 0);
});

test('sem a versão pronta não há o que registrar', () => {
  const { context, calls } = setup({ armed: true, ready: false });
  fireQuit(context);
  assert.deepEqual(calls.marks, []);
});

test('sem versão na tela não há o que registrar', () => {
  const { context, calls } = setup({ armed: true, version: '' });
  fireQuit(context);
  assert.deepEqual(calls.marks, []);
});

test('falha ao gravar a marca é registrada e não segura a saída', () => {
  const { context, calls } = setup({ armed: true, markResult: false });
  assert.doesNotThrow(() => fireQuit(context));
  assert.equal(calls.marks.length, 1, 'a tentativa foi feita');
  assert.equal(calls.errors.length, 1, 'a falha da marca fica no registro');
  assert.match(calls.errors[0], /versão esperada/);
});
