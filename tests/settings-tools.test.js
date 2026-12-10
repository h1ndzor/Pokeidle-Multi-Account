const test = require('node:test');
const assert = require('node:assert/strict');
const { about, confirmation, logText, LOG_EMPTY } = require('../src/settings-tools');

test('Sobre publica somente versões curtas e descarta campos extras', () => {
  assert.deepEqual(about('1.0.0-beta.2', { chrome: '142.0.1.2', electron: '<x>', node: 42, secret: true }),
    { appVersion: '1.0.0-beta.2', chrome: '142.0.1.2', electron: 'indisponível', node: 'indisponível' });
  assert.equal(about('1.0.0-' + 'x'.repeat(48)).appVersion, 'indisponível');
});
test('confirmação vale por cinco segundos e somente para a mesma ação', () => {
  let expire, armed = false;
  const gate = confirmation((fn, ms) => { assert.equal(ms, 5000); expire = fn; return 1; }, () => { expire = null; });
  const arm = () => { armed = true; return () => { armed = false; }; };
  assert.equal(gate.press('a', arm), false);
  assert.equal(gate.press('b', arm), false);
  expire();
  assert.equal(armed, false);
  assert.equal(gate.press('b', arm), false);
  assert.equal(gate.press('b', arm), true);
  assert.equal(armed, false);
  assert.equal(expire, null);
});

test('texto do registro: só o texto vindo do processo principal; vazio ou valor estranho não é linha', () => {
  assert.equal(logText(' a\r\nb\n'), 'a\nb');
  assert.equal(logText('<b>a</b>'), '<b>a</b>', 'marcação é texto como qualquer outro');
  for (const value of ['', ' \n', null, undefined, 42, { linhas: ['a'] }, ['a']]) assert.equal(logText(value), '');
  assert.equal(LOG_EMPTY, 'Nenhum evento registrado ainda.');
});
