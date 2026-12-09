// Verifica prioridades e entradas incompletas das cápsulas.
const test = require('node:test');
const assert = require('node:assert/strict');
const { capsuleOf } = require('../src/bar');
const format = require('../src/format');
for (const [name, account, pulse] of [
  ['desligada', { enabled: false, health: { problem: true } }, 'off'],
  ['problema de saúde', { enabled: true, health: { problem: true } }, 'problem'],
  ['problema do jogo', { enabled: true, game: { problem: 'erro' } }, 'problem'],
  ['lento', { enabled: true, game: { slow: true } }, 'slow'],
  ['caçando', { enabled: true, game: { place: 'hunt' } }, 'ok'],
  ['outro lugar', { enabled: true, game: { place: 'town' } }, 'busy'],
  ['sem jogo', { enabled: true }, 'waiting']
]) test('cápsula: ' + name, () => {
  assert.equal(capsuleOf(account).pulse, pulse);
  assert.equal(capsuleOf(account).attention, pulse === 'problem');
});
test('experiência resumida e título completo', () => {
  const result = capsuleOf({ game: { summary: { xpH: 12345 } } });
  assert.equal(result.xpText, format.compact(12345));
  assert.equal(result.xpTitle, 'XP/h: ' + format.full(12345));
});
test('sem resumo não mostra experiência', () => {
  for (const game of [null, {}, { summary: null }]) {
    assert.equal(capsuleOf({ game }).xpText, '');
    assert.equal(capsuleOf({ game }).xpTitle, '');
  }
});
test('entradas e números inválidos são seguros', () => {
  for (const account of [null, undefined, 0, '', false]) assert.doesNotThrow(() => capsuleOf(account));
  for (const xpH of [NaN, Infinity, null, 'abc', {}, Symbol('x')]) assert.equal(capsuleOf({ game: { summary: { xpH } } }).xpText, '0');
});
