// Verifica o contrato entre os controles da Twitch e o processo principal.
const test = require('node:test');
const assert = require('node:assert/strict');
const { messageOf, configFrom, viewOf } = require('../src/twitch-view');
test('cada erro conhecido orienta em português', () => {
  assert.equal(messageOf(''), '');
  for (const [code, hint] of Object.entries({ 'nao-conectado': /Entre/, 'risco-nao-aceito': /Aceite/,
    'leitura-falhou': /ler/, 'canal-invalido': /canal/ })) assert.match(messageOf(code), hint);
});
test('configuração completa exige booleanos e canal válido', () => {
  assert.deepEqual(configFrom({ acceptedRisk: 1, enabled: true, channel: 'a/b' }),
    { acceptedRisk: false, enabled: false, autoClaim: false, channel: '' });
  assert.deepEqual(configFrom({ acceptedRisk: true, enabled: 'true', channel: 'ABC_9' }),
    { acceptedRisk: true, enabled: false, autoClaim: false, channel: 'abc_9' });
  assert.deepEqual(configFrom({ acceptedRisk: true, enabled: true, autoClaim: true, channel: 'ABC_9' }),
    { acceptedRisk: true, enabled: true, autoClaim: false, channel: 'abc_9' });
  assert.equal(viewOf({ acceptedRisk: true, enabled: true, autoClaim: true }).autoClaim, false);
});
test('assistir exige aceite, ligação, conexão e canal; parar usa a ação inversa', () => {
  const ready = { acceptedRisk: true, enabled: true, connected: true, channel: 'abc' };
  assert.ok(viewOf(ready).canWatch);
  for (const key of Object.keys(ready)) assert.equal(viewOf({ ...ready, [key]: false }).canWatch, false);
  assert.equal(viewOf().canLogin, false);
  assert.equal(viewOf().canLogout, false);
  assert.equal(viewOf({ ...ready, watching: true }).watchAction, 'stop');
});
test('a tela não interpreta código nem marcação', () => {
  assert.doesNotMatch(require('node:fs').readFileSync(require.resolve('../src/twitch-view'), 'utf8'),
    /innerHTML|\beval\b|\bFunction\b|insertAdjacentHTML/);
});
