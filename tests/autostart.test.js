// Confere o registro de inicialização sem tocar no Windows.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAutostart } = require('../src/autostart');
const flag = '--iniciado-pelo-windows';

test('não consulta nem altera o registro fora do Windows instalado', () => {
  for (const [platform, isPackaged] of [['linux', true], ['win32', false], ['win32', 1]]) {
    const control = createAutostart({ app: {}, platform, isPackaged });
    for (const result of [control.apply(true), control.status()]) assert.deepEqual(result, { supported: false, enabled: false });
  }
});
test('liga e desliga usando apenas o argumento exato e booleano estrito', () => {
  const calls = [];
  const control = createAutostart({ platform: 'win32', isPackaged: true, app: { setLoginItemSettings: opts => calls.push(opts) } });
  for (const value of [true, false, 1]) {
    assert.deepEqual(control.apply(value), { supported: true, enabled: value === true });
    assert.deepEqual(calls.pop(), { openAtLogin: value === true, args: [flag] });
  }
});
test('status consulta o mesmo argumento e expõe só booleanos', () => {
  for (const openAtLogin of [true, false, 'sim']) {
    const app = { getLoginItemSettings(opts) { assert.deepEqual(opts, { args: [flag] }); return { openAtLogin, extra: 'ignorado' }; } };
    assert.deepEqual(createAutostart({ app, platform: 'win32', isPackaged: true }).status(), { supported: true, enabled: openAtLogin === true });
  }
});
test('só reconhece o marcador inteiro entre os argumentos', () => {
  const { startedByWindows } = createAutostart({});
  assert.equal(startedByWindows(['app', flag]), true);
  for (const argv of [[], ['app', '--extra'], [flag + '=1'], [flag.toUpperCase()], flag]) assert.equal(startedByWindows(argv), false);
});
