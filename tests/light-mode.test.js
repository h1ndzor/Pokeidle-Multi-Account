// Confere o planejamento puro e a lista fechada de dados seguros dos cartões.
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeLight, normalizePinned, planGrid, cardOf } = require('../src/light-mode');
const grid = extra => planGrid({ order: [0, 1, 2, 3], enabled: () => true, ...extra });

test('modo leve começa desligado e rejeita valores estranhos', () => {
  for (const value of [undefined, null, false, 'true', 1, {}, [], NaN]) assert.equal(normalizeLight(value), false);
  assert.equal(normalizeLight(true), true);
});
test('desligado mantém todas as contas desenhando', () => {
  for (const light of [undefined, false, 'true']) assert.deepEqual(grid({ light, focus: 2 }), { draw: [0, 1, 2, 3], cards: [], focus: 2 });
});
test('desligado normaliza foco inválido sem escolher outra conta', () => {
  assert.deepEqual(grid({ focus: 9, enabled: id => id !== 1 }), { draw: [0, 2, 3], cards: [], focus: null });
});
test('ligado desenha somente o foco válido', () => {
  assert.deepEqual(grid({ light: true, focus: 2 }), { draw: [2], cards: [0, 1, 3], focus: 2 });
});
test('foco inválido usa a primeira conta habilitada', () => {
  for (const focus of [null, undefined, 9]) assert.deepEqual(grid({ light: true, focus }), { draw: [0], cards: [1, 2, 3], focus: 0 });
});
test('foco desabilitado usa a primeira habilitada e não vira cartão', () => {
  assert.deepEqual(grid({ light: true, focus: 0, enabled: id => id !== 0 }), { draw: [1], cards: [2, 3], focus: 1 });
});
test('sem contas habilitadas não desenha nem cria cartões', () => {
  for (const light of [true, false]) assert.deepEqual(grid({ light, focus: 0, enabled: () => false }), { draw: [], cards: [], focus: null });
});
test('cartões respeitam a ordem e não repetem ids', () => {
  const order = Object.freeze([3, 2, 3, 0, 1, 2]);
  assert.deepEqual(grid({ light: true, focus: 0, order }), { draw: [0], cards: [3, 2, 1], focus: 0 });
  assert.deepEqual(grid({ order }).draw, [3, 2, 0, 1]);
});
test('cartão completo contém somente os dados previstos', () => {
  assert.deepEqual(cardOf({ id: 2, name: 'Conta', color: '#Ab12EF', state: {
    nick: 'Ash', place: 'hunt', placeName: 'Caçando', hunt: 'Rota',
    summary: { xpH: 12.8, goldH: 9, kills: 8, captures: 7, shinies: 6, drops: 5 },
    vote: true, problem: 'Aviso', memory: 123.9, watching: true
  } }), { id: 2, name: 'Conta', color: '#Ab12EF', nick: 'Ash', place: 'hunt', placeName: 'Caçando', hunt: 'Rota',
    xpH: 12, goldH: 9, kills: 8, captures: 7, shinies: 6, drops: 5, vote: true, problem: 'Aviso', memoryMb: 123, pulse: 'problem', memoryPct: null, watching: true, waiting: false });
});
test('estado ausente aguarda com números zerados', () => {
  for (const state of [null, undefined]) {
    const card = cardOf({ id: 0, state });
    assert.equal(card.waiting, true);
    for (const key of ['xpH', 'goldH', 'kills', 'captures', 'shinies', 'drops']) assert.equal(card[key], 0);
    assert.equal(card.memoryMb, null);
    assert.equal(card.vote, false);
    assert.equal(card.watching, false);
  }
});
test('cartão limpa e limita textos e descarta extras e cor inválida', () => {
  const card = cardOf({ id: {}, name: '<b>Nome</b>\n', color: '#fff', state: {
    nick: 'n'.repeat(80), place: {}, placeName: 1, hunt: null, problem: 'p'.repeat(150), token: 'segredo', url: 'privada', stats: {}
  } });
  assert.equal(card.name, 'Nome');
  assert.equal(card.nick.length, 60);
  assert.equal(card.problem.length, 120);
  assert.equal(card.place, '');
  assert.equal(card.placeName, '');
  assert.equal(card.hunt, '');
  assert.equal(card.color, '#888888');
  assert.equal(card.id, 0);
  assert.deepEqual(Object.keys(card).sort(), 'id name color nick place placeName hunt xpH goldH kills captures shinies drops vote problem memoryMb watching waiting pulse memoryPct'.split(' ').sort());
  assert.ok(Object.values(card).every(value => value === null || typeof value !== 'object'));
});
test('números inválidos não atravessam o cartão', () => {
  for (const value of [-1, NaN, Infinity, -Infinity, '12', {}, undefined]) {
    const card = cardOf({ state: { memory: value, summary: { xpH: value }, vote: 1, watching: 0 } });
    assert.equal(card.xpH, 0);
    assert.equal(card.memoryMb, null);
    assert.equal(card.vote, true);
    assert.equal(card.watching, false);
  }
});

test('desligado preserva a ordem visível de três e quatro contas', () => {
  for (const order of [[2, 0, 1], [3, 1, 0, 2]]) {
    assert.deepEqual(planGrid({ light: false, order, enabled: () => true, focus: 0 }).draw, order);
    assert.deepEqual(planGrid({ light: false, order, enabled: id => id !== 1, focus: 1 }).draw, order.filter(id => id !== 1));
  }
});

test('pulso respeita prioridade e estado ausente', () => {
  for (const [state, pulse] of [[null, 'waiting'], [{ problem: 'erro', slow: true }, 'problem'], [{ slow: true, place: 'hunt' }, 'slow'], [{ place: 'hunt' }, 'ok'], [{ place: 'centro' }, 'busy']]) {
    assert.equal(cardOf({ state }).pulse, pulse);
  }
});
test('memória calcula porcentagem limitada e rejeita valores inválidos', () => {
  for (const [memory, memoryLimit, expected] of [[0, 100, 0], [33.6, 100, 34], [200, 100, 100], [1, 0, null], [-1, 100, null], [NaN, 100, null], [1, Infinity, null], ['1', 100, null], [1, undefined, null], [undefined, 100, null], [1, -1, null]]) {
    assert.equal(cardOf({ state: { memory, memoryLimit } }).memoryPct, expected);
  }
});

test('fixação rejeita lixo e listas com tamanho errado', () => {
  for (const value of [undefined, null, {}, 'true', 1, [], [true], Array(5).fill(true)]) {
    assert.deepEqual(normalizePinned(value), [false, false, false, false]);
  }
});
test('cada conta só é fixada com o booleano verdadeiro', () => {
  assert.deepEqual(normalizePinned([true, 'true', 1, false]), [true, false, false, false]);
});
test('foco e fixadas seguem a ordem da grade sem repetir contas', () => {
  assert.deepEqual(grid({ light: true, focus: 1, order: [3, 2, 3, 1, 0], pinned: [true, false, false, true] }),
    { draw: [3, 1, 0], cards: [2], focus: 1 });
});
test('conta fixada em foco aparece só uma vez', () => {
  assert.deepEqual(grid({ light: true, focus: 3, pinned: [false, false, false, true] }), { draw: [3], cards: [0, 1, 2], focus: 3 });
});
test('fixada desabilitada não desenha nem vira cartão', () => {
  assert.deepEqual(grid({ light: true, focus: 1, pinned: [true, false, false, false], enabled: id => id !== 0 }),
    { draw: [1], cards: [2, 3], focus: 1 });
});
test('todas as contas fixadas deixam a grade sem cartões', () => {
  assert.deepEqual(grid({ light: true, focus: 2, pinned: Array(4).fill(true) }), { draw: [0, 1, 2, 3], cards: [], focus: 2 });
});
test('modo desligado ignora as fixações', () => {
  assert.deepEqual(grid({ light: false, pinned: [true, false, false, false] }), { draw: [0, 1, 2, 3], cards: [], focus: null });
});
test('sem foco válido a primeira habilitada mantém o foco mesmo havendo fixada', () => {
  assert.deepEqual(grid({ light: true, focus: 0, enabled: id => id !== 0, pinned: [false, false, false, true] }),
    { draw: [1, 3], cards: [2], focus: 1 });
});
