'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalize, shouldHide, apply } = require('../src/hidden-economy');
const { allowed } = require('../src/command-guard');
const { exportOf, mergeInto } = require('../src/backup');

const invalid = [undefined, null, 0, 1, 'true', 'false', [], { enabled: true }, { enabled: false, fps: 2 }];
const windowStub = (visible, minimized) => ({ isVisible: () => visible, isMinimized: () => minimized });

test('economia oculta: só true ativa e o padrão não consulta a janela', () => {
  assert.equal(normalize(true), true);
  for (const value of [false, ...invalid]) {
    assert.equal(normalize(value), false);
    assert.equal(shouldHide(value, null), false);
  }
});

test('economia oculta: janela aberta não depende de foco; bandeja e minimização bastam', () => {
  for (const visible of [true, false]) {
    for (const minimized of [true, false]) {
      const win = windowStub(visible, minimized);
      assert.equal(shouldHide(true, win), minimized || !visible);
      assert.equal(shouldHide(false, win), false);
    }
  }
});

test('economia oculta: criação oculta, retorno, mudança de foco e reversão sem tocar webContents', () => {
  const calls = [];
  const views = [0, 1].map(id => ({
    setVisible(visible) { calls.push([id, visible]); },
    get webContents() { assert.fail('não deve acessar a página'); }
  }));
  function layout(enabled, win, focus) {
    const hide = shouldHide(enabled, win);
    views.forEach((view, id) => apply(view, id === focus, hide));
    return calls.splice(0);
  }
  const tray = windowStub(false, false), open = windowStub(true, false), mini = windowStub(true, true);
  const hidden = [[0, false], [1, false]];
  assert.deepEqual(layout(true, tray, 0), hidden);
  assert.deepEqual(layout(true, open, 0), [[0, true], [1, false]]);
  assert.deepEqual(layout(true, mini, 0), hidden);
  assert.deepEqual(layout(true, mini, 1), hidden);
  assert.deepEqual(layout(true, open, 1), [[0, false], [1, true]]);
  assert.deepEqual(layout(true, tray, 1), hidden);
  assert.deepEqual(layout(false, tray, 1), [[0, false], [1, true]]);
});

test('hidden-economy: somente booleano da UI desbloqueada, sem objetos ou extras', () => {
  for (const value of invalid) assert.equal(allowed('ui', 'hidden-economy', value), false);
  for (const value of [true, false]) {
    assert.equal(allowed('ui', 'hidden-economy', value), true);
    assert.equal(allowed('ui', 'hidden-economy', value, true), false);
    for (const origin of ['lock', 'rail', 'status', 'report', 'focus-column', 'recovery', 'game']) {
      assert.equal(allowed(origin, 'hidden-economy', value), false);
    }
  }
});

test('economia oculta é local: não exporta nem substitui via backup', () => {
  const local = { hiddenEconomy: true, economy: false };
  assert.equal(Object.hasOwn(exportOf(local).preferencias, 'hiddenEconomy'), false);
  assert.equal(mergeInto(local, { hiddenEconomy: false }).hiddenEconomy, true);
});
