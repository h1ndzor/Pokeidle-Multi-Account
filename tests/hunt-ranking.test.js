'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizarRanking, melhorPor, melhorOutland, ehOutland, CAMPOS } = require('../src/hunt-ranking');

const linha = (extra = {}) => ({
  regiao: 'outland', nome: 'Rota 1', slug: 'rota-1', nivel: 10,
  xpH: 1000, ouroH: 100, abatesH: 50, shinyH: 0, liberada: true, inviavel: false, ...extra
});

test('normaliza linha válida e descarta inválidas, não liberadas ou inviáveis', () => {
  const rows = [
    linha(),
    linha({ slug: 'rota-2', liberada: false }),
    linha({ slug: 'rota-3', inviavel: true }),
    linha({ slug: 'ROTA-4' }),
    linha({ slug: 'rota_5' }),
    linha({ slug: 'rota 6' }),
    linha({ slug: 'x'.repeat(41) }),
    linha({ regiao: 'região!' }),
    linha({ nivel: NaN }),
    linha({ nivel: -1 }),
    linha({ xpH: -5 }),
    linha({ xpH: Infinity }),
    linha({ xpH: NaN }),
    null, undefined, 'texto', [], 42
  ];
  const saida = normalizarRanking(rows);
  assert.equal(saida.length, 1);
  assert.deepEqual(saida[0], {
    regiao: 'outland', nome: 'Rota 1', slug: 'rota-1', nivel: 10,
    xpH: 1000, ouroH: 100, abatesH: 50, shinyH: 0, liberada: true, inviavel: false, outland: 0
  });
});

test('apelidos configurados num único mapa e região normalizada', () => {
  const r = normalizarRanking([{ regiao: 'Outland 5', name: 'Área 5', id: 'area-5', level: 20,
    xpTreinadorH: 2000, goldH: 5, kph: 80, shinyPorHora: 2, liberado: 'true', blocked: 0, numeroOutland: 5 }]);
  assert.equal(r.length, 1);
  assert.deepEqual([r[0].regiao, r[0].nome, r[0].slug, r[0].nivel, r[0].xpH, r[0].ouroH, r[0].abatesH, r[0].shinyH, r[0].outland],
    ['outland-5', 'Área 5', 'area-5', 20, 2000, 5, 80, 2, 5]);
  assert.ok(Object.keys(CAMPOS).every(k => Array.isArray(CAMPOS[k])));
  assert.ok(Object.isFrozen(CAMPOS));
  const alt = { ...CAMPOS, xpH: ['xpEspecial'] };
  const cust = normalizarRanking([{ regiao: 'outland', nome: 'X', slug: 'x-1', nivel: 1, xpH: 1, xpEspecial: 777, liberada: true }], alt);
  assert.equal(cust[0].xpH, 777);
});

test('liberada/inviavel aceitam apenas os valores booleanos esperados', () => {
  for (const v of [true, 1, 'true', '1']) assert.equal(normalizarRanking([linha({ liberada: v })]).length, 1);
  for (const v of [false, 0, 'false', 'sim', null, undefined, {}, []]) assert.equal(normalizarRanking([linha({ liberada: v })]).length, 0);
  for (const v of [true, 1, 'true', '1']) assert.equal(normalizarRanking([linha({ inviavel: v })]).length, 0);
  for (const v of [false, 0, 'false', null, undefined]) assert.equal(normalizarRanking([linha({ inviavel: v })]).length, 1);
});

test('números enormes são limitados, inválidos descartam e ausentes viram zero', () => {
  const r = normalizarRanking([linha({ slug: 'grande', xpH: 1e308, nivel: 99999 })]);
  assert.equal(r[0].xpH, 1e9);
  assert.equal(r[0].nivel, 99999);
  assert.equal(normalizarRanking([linha({ slug: 'nv', nivel: 1e9 })]).length, 0);
  assert.equal(normalizarRanking([linha({ slug: 'str', xpH: '1e999' })]).length, 0);
  const semCampos = normalizarRanking([{ regiao: 'outland', slug: 'min-1', nivel: 1, liberada: true }]);
  assert.equal(semCampos.length, 1);
  assert.deepEqual([semCampos[0].xpH, semCampos[0].ouroH, semCampos[0].abatesH, semCampos[0].shinyH],
    [0, 0, 0, 0]);
  assert.equal(semCampos[0].nome, 'min-1');
});

test('slug segue exatamente /^[a-z0-9-]{1,40}$/ e duplicados são ignorados', () => {
  assert.equal(normalizarRanking([linha({ slug: 'a'.repeat(40) })]).length, 1);
  assert.equal(normalizarRanking([linha({ slug: 'a'.repeat(41) })]).length, 0);
  for (const slug of ['A', 'a_b', 'a/b', 'a\n', ' a', 'a?b', '', null, 1, {}])
    assert.equal(normalizarRanking([linha({ slug })]).length, 0, String(slug));
  const dup = normalizarRanking([linha({ xpH: 1 }), linha({ xpH: 2 }), linha({ slug: 'outra' })]);
  assert.deepEqual(dup.map(r => [r.slug, r.xpH]), [['rota-1', 1], ['outra', 1000]]);
});

test('entradas alternativas e hostis: {linhas}, {itens}, protótipo, getter e lista gigante', () => {
  assert.equal(normalizarRanking({ linhas: [linha()] }).length, 1);
  assert.equal(normalizarRanking({ itens: [linha()] }).length, 1);
  assert.deepEqual(normalizarRanking(null), []);
  assert.deepEqual(normalizarRanking(undefined), []);
  assert.deepEqual(normalizarRanking('x'), []);
  assert.deepEqual(normalizarRanking(42), []);
  assert.deepEqual(normalizarRanking({ linhas: 'x' }), []);
  const getter = {};
  Object.defineProperty(getter, 'regiao', { enumerable: true, get() { throw new Error('boom'); } });
  assert.deepEqual(normalizarRanking([getter, linha()]).map(r => r.slug), ['rota-1']);
  const herdado = Object.create({ regiao: 'outland', slug: 'herdada', nivel: 1, liberada: true });
  assert.deepEqual(normalizarRanking([herdado]), []);
  const semProto = Object.assign(Object.create(null), linha({ slug: 'null-proto' }));
  assert.equal(normalizarRanking([semProto])[0].slug, 'null-proto');
  const gigante = Array.from({ length: 600 }, (_, i) => linha({ slug: 's-' + i }));
  assert.equal(normalizarRanking(gigante).length, 500);
});

test('melhorPor escolhe o maior de cada objetivo, mantém empate e ignora objetivo inválido', () => {
  const rows = [
    linha({ slug: 'a', xpH: 100, ouroH: 900, abatesH: 10, shinyH: 0 }),
    linha({ slug: 'b', xpH: 300, ouroH: 500, abatesH: 10, shinyH: 5 }),
    linha({ slug: 'c', xpH: 300, ouroH: 100, abatesH: 80, shinyH: 2 })
  ];
  assert.equal(melhorPor(rows, 'xp').slug, 'b');
  assert.equal(melhorPor(rows, 'ouro').slug, 'a');
  assert.equal(melhorPor(rows, 'abates').slug, 'c');
  assert.equal(melhorPor(rows, 'shiny').slug, 'b');
  for (const obj of ['', 'gold', 'XP', null, 1, {}, '__proto__'])
    assert.equal(melhorPor(rows, obj), null);
  assert.equal(melhorPor([], 'xp'), null);
  assert.equal(melhorPor([linha({ slug: 'bad', liberada: false })], 'xp'), null);
  const escolhido = melhorPor(rows, 'xp');
  escolhido.xpH = -1;
  assert.equal(melhorPor(rows, 'xp').xpH, 300, 'resultado é cópia');
});

test('melhorOutland: número mais alto liberado e, dentro dele, mais abates/h', () => {
  const rows = [
    linha({ regiao: 'outland-2', slug: 'o2', outland: 2, abatesH: 999, xpH: 10 }),
    linha({ regiao: 'outland-5', slug: 'o5a', outland: 5, abatesH: 20, xpH: 10 }),
    linha({ regiao: 'outland-5', slug: 'o5b', outland: 5, abatesH: 60, xpH: 10 }),
    linha({ regiao: 'outland-5', slug: 'o5c', outland: 5, abatesH: 60, xpH: 99 }),
    linha({ regiao: 'kanto-1', slug: 'k', outland: null, abatesH: 5000, xpH: 5000 })
  ];
  assert.equal(melhorOutland(rows).slug, 'o5c');
  assert.ok(ehOutland({ regiao: 'outland' }) && !ehOutland({ regiao: 'kanto-1' }) && !ehOutland(null));
  const semNumero = [
    linha({ regiao: 'outland', slug: 'x', abatesH: 10 }),
    linha({ regiao: 'outland', slug: 'y', abatesH: 30 }),
    linha({ regiao: 'kanto', slug: 'k', abatesH: 100 })
  ];
  assert.equal(melhorOutland(semNumero).slug, 'y');
  assert.equal(melhorOutland([linha({ regiao: 'kanto', slug: 'k' })]), null);
  assert.equal(melhorOutland([]), null);
});

test('normalizar e melhor* não lançam nem mutam a entrada', () => {
  const rows = [linha(), linha({ slug: 'rota-2', xpH: 5 })];
  const antes = structuredClone(rows);
  normalizarRanking(rows); melhorPor(rows, 'xp'); melhorOutland(rows);
  assert.deepEqual(rows, antes);
  for (const entrada of [null, undefined, 'x', {}, [], () => {}, Symbol('s')]) {
    assert.doesNotThrow(() => { normalizarRanking(entrada); melhorPor(entrada, 'xp'); melhorOutland(entrada); });
  }
});
