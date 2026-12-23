// Integração do fechamento comum da janela (main.js): segunda chamada de close com flush pendente, desarme
// quando as sessões não gravam, saída assumida pelo instalador e bandeja. Electron de mentira: fatia literal
// do código (const FLUSH_ATTEMPTS … function commonClose) rodando no vm, com a gravação controlada pelo teste.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');

const tick = async () => { for (let i = 0; i < 3; i++) await new Promise(setImmediate); };

// A fatia define a própria sessionFlushes() a partir de `accounts`: cada conta de mentira expõe um
// flushStore controlado pelo teste.
const accountOf = flushStore => ({ view: { webContents: { session: { cookies: { flushStore } } } } });

function setup({ accounts = [] } = {}) {
  let destroyCount = 0;
  const disarms = [], errors = [];
  const context = {
    flushWithLimit: require('../src/session-flush').flushWithLimit,
    accounts,
    appLog: { error: message => errors.push(message), warn() {} },
    updates: { disarmInstall: message => disarms.push(message) },
    win: { destroy() { destroyCount++; }, isDestroyed: () => false },
    trayControl: { onWindowClose: () => 'close' },
    closing: false,
    quittingForInstall: false,
    saveWindowState() {},
    livesApp: { stop() {} },
    mobile: { stop() {} },
    closeTwitch() {},
    reportWindow: null,
    clearInterval() {},
    networkTimer: 0, ultraTimer: 0, dailyTimer: 0,
    monitor: { stopAll() {} },
    sniper: { closeAll() {} },
    applyKeepAwake() {},
    kickBridge: { stop: async () => {} }
  };
  const start = main.indexOf('const FLUSH_ATTEMPTS');
  const end = main.indexOf('// Redefinição explícita', start);
  assert.ok(start > 0 && end > start, 'fatia do fechamento comum encontrada no main.js');
  vm.runInNewContext(main.slice(start, end), context);
  return { context, destroyed: () => destroyCount, disarms, errors };
}

const prevented = () => { const events = []; return { events, make: () => ({ preventDefault: () => events.push(1) }) }; };

test('segunda chamada de close não fecha por cima da gravação pendente', async () => {
  const resolvers = [];
  const pending = () => new Promise(resolve => resolvers.push(resolve));
  const { context, destroyed, disarms } = setup({ accounts: [accountOf(pending), accountOf(pending)] });
  const first = prevented();
  context.commonClose(first.make());
  assert.deepEqual(first.events, [1], 'a primeira chamada segura o fechamento');
  assert.equal(context.closing, true);
  const second = prevented();
  context.commonClose(second.make());
  assert.deepEqual(second.events, [1], 'a segunda chamada também é impedida enquanto a gravação está pendente');
  await tick(); // as promessas de gravação começam no próximo turno
  assert.equal(resolvers.length, 2, 'as duas contas estão gravando');
  resolvers.forEach(resolve => resolve());
  await tick();
  assert.equal(destroyed(), 1, 'a janela é destruída uma única vez, pelo fim da gravação');
  assert.deepEqual(disarms, [], 'gravação bem-sucedida mantém a instalação armada');
});

test('sessões sem gravar ao fechar desarmam a instalação e destroem a janela uma vez', async () => {
  const { context, destroyed, disarms, errors } = setup({
    accounts: [accountOf(() => Promise.reject(Error('ENOSPC'))), accountOf(() => Promise.reject(Error('ENOSPC')))]
  });
  const event = prevented();
  context.commonClose(event.make());
  assert.deepEqual(event.events, [1]);
  await tick();
  assert.equal(disarms.length, 1);
  assert.match(disarms[0], /não instala ao fechar/);
  assert.equal(destroyed(), 1, 'mesmo com falha, a janela é destruída uma vez');
  assert.ok(errors.length >= 1, 'a falha fica registrada');
});

test('saída assumida pelo instalador deixa o fechamento passar', () => {
  const { context } = setup({ accounts: [] });
  context.closing = true;
  context.quittingForInstall = true;
  const event = prevented();
  context.commonClose(event.make());
  assert.deepEqual(event.events, [], 'o instalador assumiu a saída; o close não é segurado');
});

test('fechamento em andamento não deixa uma saída comum nova passar', () => {
  const { context } = setup({ accounts: [] });
  context.closing = true;
  context.quittingForInstall = false;
  const event = prevented();
  context.commonClose(event.make());
  assert.deepEqual(event.events, [1], 'segundo ✕ não fecha: a gravação decide quando destruir');
});

test('fechar para esconder na bandeja não inicia o fechamento', () => {
  const { context } = setup({ accounts: [] });
  context.trayControl.onWindowClose = () => 'hidden';
  context.commonClose({ preventDefault() {} });
  assert.equal(context.closing, false);
});
