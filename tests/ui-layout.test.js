const test = require('node:test');
const assert = require('node:assert/strict');
const { frame } = require('../src/ui-layout');

test('fechada, a interface ocupa só a barra e as contas começam logo abaixo', () => {
  assert.deepEqual(frame({ width: 1360, height: 900, headerHidden: false, settingsOpen: false }),
    { bar: 44, top: 44, ui: { x: 0, y: 0, width: 1360, height: 44 }, overlay: false });
});

test('aberta, a interface cobre a janela e as contas não mudam de lugar', () => {
  const open = frame({ width: 1360, height: 900, headerHidden: false, settingsOpen: true });
  assert.deepEqual(open.ui, { x: 0, y: 0, width: 1360, height: 900 });
  assert.equal(open.top, 44);
  assert.equal(open.overlay, true);
});

test('janela estreita usa a barra de duas linhas', () => {
  assert.equal(frame({ width: 1100, height: 900, headerHidden: false, settingsOpen: false }).bar, 74);
  assert.equal(frame({ width: 1101, height: 900, headerHidden: false, settingsOpen: false }).bar, 44);
  assert.deepEqual(frame({ width: 620, height: 480, headerHidden: false, settingsOpen: true }).ui, { x: 0, y: 0, width: 620, height: 480 });
});

test('com a barra oculta não há interface e as contas usam a janela toda', () => {
  assert.deepEqual(frame({ width: 1360, height: 900, headerHidden: true, settingsOpen: true }),
    { bar: 44, top: 0, ui: null, overlay: false });
});

test('altura menor que a barra não gera área negativa', () => {
  assert.equal(frame({ width: 1360, height: 20, headerHidden: false, settingsOpen: true }).ui.height, 44);
});
