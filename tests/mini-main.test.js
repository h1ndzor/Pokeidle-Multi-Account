// Integração da janela real com Electron de mentira: moldura, faixa, persistência e rollback.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');

function setup() {
  const windows = [], saves = [];
  class Popup {
    constructor(options) {
      this.options = options;
      this.bounds = { x: options.x, y: options.y, width: options.width, height: options.height };
      this.handlers = {};
      this.webContents = { on() {}, setWindowOpenHandler() {}, send() {} };
      windows.push(this);
    }
    on(name, callback) { (this.handlers[name] ??= []).push(callback); }
    emit(name) { for (const callback of this.handlers[name] || []) callback(); }
    setMenu() {}
    loadFile(file) { this.file = file; }
    getBounds() { return { ...this.bounds }; }
    close() { this.emit('close'); this.destroy(); }
    destroy() { if (this.destroyed) return; this.destroyed = true; this.emit('closed'); }
  }
  const context = {
    config: { miniReport: false, reportBounds: null, appearance: {}, privateAlerts: false },
    reportWindow: null, closing: false, gate: { locked: false },
    screen: { getPrimaryDisplay: () => ({ id: 1, workArea: { x: 0, y: 0, width: 1000, height: 800 } }), getAllDisplays() { return [this.getPrimaryDisplay()]; } },
    normalizeBounds: require('../src/report').normalizeBounds,
    visibleOrder: () => [0, 1, 2, 3], BrowserWindow: Popup, path, __dirname: path.resolve(__dirname, '../src'), reportPath: '/tmp/report.html',
    save() { saves.push({ miniReport: context.config.miniReport, reportBounds: structuredClone(context.config.reportBounds) }); },
    updateMetrics() {}, publish() {}, reportOf: require('../src/report').reportOf,
    accounts: [], monitor: { accountState: () => null }, usage: null,
    setTimeout, clearTimeout
  };
  const start = main.indexOf('function reportBounds(saved)'), end = main.indexOf('const { dueToday }', start);
  assert.ok(start > 0 && end > start);
  vm.runInNewContext(main.slice(start, end), context);
  return { context, windows, saves };
}

test('alternar recria a janela como faixa frameless de 28 px, sempre por cima, e guarda modo e posição', () => {
  const { context: c, windows, saves } = setup();
  c.toggleReport();
  const normal = windows[0];
  assert.equal(normal.options.frame, true);
  assert.equal(normal.options.resizable, true);
  assert.equal(normal.options.alwaysOnTop, true);
  assert.deepEqual(normal.bounds, { x: 700, y: 0, width: 300, height: 260 });

  c.changeMiniReport(true);
  const mini = windows[1];
  assert.equal(normal.destroyed, true);
  assert.equal(c.reportWindow, mini);
  assert.equal(mini.options.frame, false);
  assert.equal(mini.options.resizable, false);
  assert.equal(mini.options.alwaysOnTop, true);
  assert.deepEqual(mini.bounds, { x: 314, y: 0, width: 686, height: 28 });
  assert.equal(mini.options.minHeight, 28);
  assert.equal(mini.options.maxHeight, 28);
  assert.equal(saves[0].miniReport, true);
  assert.equal(saves[0].reportBounds.mini, false, 'posição da janela normal foi capturada antes da troca');

  mini.bounds = { x: -20, y: 750, width: 686, height: 28 };
  mini.close();
  assert.equal(c.reportWindow, null);
  assert.deepEqual(saves.at(-1).reportBounds, { mini: true, x: 0, y: 750, width: 686, height: 28 });
  c.changeMiniReport(false);
  assert.equal(windows.length, 3);
  assert.equal(windows[2].options.frame, true);
  assert.equal(windows[2].options.height, 260);
  assert.equal(c.config.miniReport, false);
});

test('falha ao salvar não troca o modo nem destrói a janela; bloqueio não abre nem altera', () => {
  const { context: c, windows, saves } = setup();
  c.toggleReport();
  const normal = windows[0];
  c.save = () => { throw new Error('disco'); };
  assert.throws(() => c.changeMiniReport(true), /disco/);
  assert.equal(c.config.miniReport, false);
  assert.equal(c.reportWindow, normal);
  assert.ok(!normal.destroyed);
  assert.equal(windows.length, 1);
  assert.equal(saves.length, 0);

  c.gate.locked = true;
  c.toggleReport();
  c.changeMiniReport(true);
  assert.equal(windows.length, 1);
  assert.equal(c.config.miniReport, false);
});

test('entrar no bloqueio destrói a faixa para não deixar dados por cima da tela de senha', () => {
  let destroyed = 0, stopped = 0, disabled = 0;
  const context = {
    mobile: { stop() { disabled++; } },
    livesApp: { stop() { stopped++; } },
    visibilityShortcut: { suspend() {} }, config: { shortcuts: { enabled: false } },
    updates: { setLocked() {} }, lockEpoch: 0, ruleEngine: { interrupt() {} },
    trayPopup: null, activeMenu: null, dialogOwners: new Set(), stopWaitingRestart() {},
    layout() {}, lockView: null, uiView: { webContents: { send() {} } },
    reportWindow: { destroy() { destroyed++; } }, loginWindow: null,
    sniper: { closeAll() {} }, hunt: { closeAll() {} }, accounts: [], notifications: [],
    remote: { pause() {} }, applyKick: async () => {}
  };
  const start = main.indexOf('function enterLock()'), end = main.indexOf('const reportPath', start);
  vm.runInNewContext(main.slice(start, end), context);
  context.enterLock();
  assert.equal(disabled, 1);
  assert.equal(stopped, 1);
  assert.equal(destroyed, 1);
  assert.equal(context.lockEpoch, 1);
});
