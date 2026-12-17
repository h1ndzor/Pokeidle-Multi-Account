'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseEvento, MAX_BONUS, MAX_RESTA } = require('../src/hunt-evento');

const INATIVO = { ativo: false, bonusXp: 0, bonusFarm: 0, bonusShiny: 0, restaSegundos: null };

test('evento de XP com bônus de farm e relógio H:MM:SS', () => {
  assert.deepEqual(parseEvento({ texto: 'EVENTO! +500% XP · +50% farm', tempo: '24:01:13' }),
    { ativo: true, bonusXp: 500, bonusFarm: 50, bonusShiny: 0, restaSegundos: 86473 });
});

test('outros tipos e ordens, inclusive shiny e MM:SS', () => {
  assert.deepEqual(parseEvento({ texto: 'EVENTO! farm +25% · XP +300% · shiny +15%', tempo: '45:10' }),
    { ativo: true, bonusXp: 300, bonusFarm: 25, bonusShiny: 15, restaSegundos: 2710 });
  assert.deepEqual(parseEvento({ texto: 'xp: +250% evento', tempo: '01:02:03' }),
    { ativo: true, bonusXp: 250, bonusFarm: 0, bonusShiny: 0, restaSegundos: 3723 });
  assert.equal(parseEvento({ texto: 'EVENTO! +500% XP' }).restaSegundos, null, 'sem tempo fica nulo');
});

test('tempo inválido, limites e textos sem evento', () => {
  const ativo = { texto: 'EVENTO! +500% XP' };
  assert.equal(parseEvento({ ...ativo, tempo: '00:00:00' }).restaSegundos, 0);
  assert.equal(parseEvento({ ...ativo, tempo: '59:59' }).restaSegundos, 3599);
  assert.equal(parseEvento({ ...ativo, tempo: '168:00:00' }).restaSegundos, MAX_RESTA);
  assert.equal(parseEvento({ ...ativo, tempo: '9999:00:00' }).restaSegundos, MAX_RESTA);
  assert.equal(MAX_RESTA, 604800);
  for (const tempo of ['24:60:00', '10:99', '-1:00', '1:2:3:4', 'abc', '', '  ', null, 123, {}, [], '1'.repeat(100)])
    assert.equal(parseEvento({ ...ativo, tempo }).restaSegundos, null, `tempo ${String(tempo).slice(0, 12)}`);
  assert.deepEqual(parseEvento({ texto: 'EVENTO!', tempo: '01:00' }),
    { ativo: true, bonusXp: 0, bonusFarm: 0, bonusShiny: 0, restaSegundos: 60 });
  for (const texto of ['', '   ', 'sem evento', 'chat do jogador', 'ranking da /hunt'])
    assert.deepEqual(parseEvento({ texto, tempo: '01:00' }), INATIVO);
});

test('bônus têm piso zero e teto de 10000', () => {
  assert.equal(parseEvento({ texto: 'EVENTO! +99999% XP' }).bonusXp, MAX_BONUS);
  assert.equal(MAX_BONUS, 10000);
  assert.deepEqual(parseEvento({ texto: 'EVENTO! -50% XP · +0% farm' }),
    { ativo: true, bonusXp: 0, bonusFarm: 0, bonusShiny: 0, restaSegundos: null });
  assert.equal(parseEvento({ texto: 'EVENTO! +12,5% shoot' }).bonusXp, 0, 'tipo desconhecido não vira XP');
});

test('entradas inválidas e hostis nunca lançam e viram inativo', () => {
  const gigante = { texto: 'EVENTO! +500% XP ' + 'x'.repeat(10000), tempo: '01:00' };
  const getter = {};
  Object.defineProperty(getter, 'texto', { enumerable: true, get() { throw new Error('armadilha'); } });
  const herdado = Object.create({ texto: 'EVENTO! +500% XP', tempo: '01:00' });
  const entradas = [
    null, undefined, 0, 1, 'texto', [], ['EVENTO!'], () => {}, true,
    { texto: 123 }, { texto: {} }, { texto: null, tempo: '01:00' }, { texto: 'só texto', tempo: 3600 },
    { texto: '\u0000\u0001\u0007', tempo: '01:00' }, gigante, getter, herdado,
    Object.create(null)
  ];
  for (const entrada of entradas) {
    let r;
    assert.doesNotThrow(() => { r = parseEvento(entrada); });
    assert.deepEqual(r, INATIVO);
  }
});

test('texto com caracteres de controle é limpo; Object.create(null) válido funciona; nada é mutado', () => {
  assert.deepEqual(parseEvento({ texto: '\u0000EVENTO!\u0007 +500% XP', tempo: '\u000024:01:13\u0000' }),
    { ativo: true, bonusXp: 500, bonusFarm: 0, bonusShiny: 0, restaSegundos: 86473 });
  const semProto = Object.assign(Object.create(null), { texto: 'EVENTO! +500% XP', tempo: '01:00' });
  assert.equal(parseEvento(semProto).bonusXp, 500);
  const entrada = { texto: 'EVENTO! +500% XP', tempo: '24:01:13' };
  const antes = structuredClone(entrada);
  parseEvento(entrada);
  assert.deepEqual(entrada, antes);
  assert.equal(typeof parseEvento({ texto: 'EVENTO! +500% XP', tempo: '01:00' }), 'object');
});
