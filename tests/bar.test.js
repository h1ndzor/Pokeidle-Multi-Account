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
  assert.equal(result.title, 'XP/h: ' + format.full(12345) + ' · Gold/h: —');
});
test('sem resumo não mostra experiência', () => {
  for (const game of [null, {}, { summary: null }]) {
    assert.equal(capsuleOf({ game }).xpText, '—');
    assert.equal(capsuleOf({ game }).goldText, '—');
  }
});
test('entradas e números inválidos são seguros', () => {
  for (const account of [null, undefined, 0, '', false]) assert.doesNotThrow(() => capsuleOf(account));
  for (const xpH of [NaN, Infinity, null, 'abc', {}, Symbol('x')]) assert.equal(capsuleOf({ game: { summary: { xpH } } }).xpText, '—');
});

const { activeMode, modeLabel } = require('../src/bar');
for (const [name, state, expected] of [
  ['grid', { selected: null, viewMode: 'grid' }, 'grid'],
  ['colunas', { selected: null, viewMode: 'colunas' }, 'colunas'],
  ['foco zero', { selected: 0, viewMode: 'colunas' }, 'foco'],
  ['sem seleção', { viewMode: 'colunas' }, 'colunas'],
  ['seleção negativa', { selected: -1 }, 'grid'],
  ['modo desconhecido', { viewMode: 'outro' }, 'grid'],
  ['seleção fracionada', { selected: 0.5 }, 'grid'],
  ['seleção textual', { selected: '0' }, 'grid']
]) test('modo ativo: ' + name, () => assert.equal(activeMode(state), expected));
for (const [name, state, expected] of [
  ['três no grid', { accountCount: 3 }, '3 contas · três colunas'],
  ['três em colunas', { accountCount: 3, viewMode: 'colunas' }, '3 contas · três colunas'],
  ['quatro no grid', { accountCount: 4 }, '4 contas · grid 2 × 2'],
  ['quatro em colunas', { accountCount: 4, viewMode: 'colunas' }, '4 contas · colunas'],
  ['foco com nome', { selected: 0, name: 'Omega' }, 'Omega ampliada'],
  ['foco sem nome válido', { selected: 1, name: Symbol('nome') }, 'Conta ampliada']
]) test('rótulo do modo: ' + name, () => assert.equal(modeLabel(state), expected));
test('modos aceitam entradas inválidas sem lançar', () => {
  for (const state of [null, undefined, 0, '', false, Symbol('estado'), {}, { selected: NaN, accountCount: {} }]) {
    assert.equal(activeMode(state), 'grid');
    assert.equal(modeLabel(state), '4 contas · grid 2 × 2');
  }
});
