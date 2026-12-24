'use strict';
// Gera tests/fixtures/torre_escolha.json rodando o JS original. Entradas sintéticas.
const fs = require('node:fs');
const path = require('node:path');
const { decidir, politicaPadrao } = require('../../../../src/torre-escolha');

const vivo = (id, hp = 100, hpMax = 100, extra = {}) => ({
  id, hp, hpMax, caido: hp === 0, temAoE: false, ...extra
});
const morto = (id, extra = {}) => ({ ...vivo(id, 0), ...extra });
const base = { tipoAndar: 'chefe', principalId: 1, equipe: [vivo(1)] };
const semCampos = (obj, campos) => {
  const o = { ...obj };
  for (const c of campos) delete o[c];
  return o;
};

const casos = [];
function add(dados) {
  casos.push({ entrada: dados === undefined ? null : dados, saida: decidir(dados) });
}

// --- topo: nulo, primitivos, listas, objetos vazios ou incompletos ---
for (const v of [undefined, null, 0, 1, -1, 42, 0.5, true, false, '', 'x', 'chefe', [], [vivo(1)],
  [[]], {}, { tipoAndar: 'chefe' }, { equipe: [vivo(1)] }, { tipoAndar: 'chefe', equipe: [] },
  { tipoAndar: 'chefe', equipe: null }, { tipoAndar: 'comum' }, { tipoAndar: 'comum', equipe: [] },
  { tipoAndar: 'chefe', equipe: [vivo(1)], extra: 'ignorado' }]) add(v);

// --- tipoAndar: só "chefe" e "comum" exatos ---
for (const tipoAndar of ['chefe', 'comum', 'CHEFE', 'Chefe', 'chefe ', ' chefe', 'chefe\n', 'boss',
  'Comum', '', null, 1, true, false, {}, [], undefined]) {
  add({ ...base, tipoAndar });
  add({ ...base, tipoAndar, equipe: [vivo(1, 30, 100)] });
  add({ ...base, tipoAndar, equipe: [vivo(1), vivo(2)] });
}

// --- equipe: tipos que não são lista ou estão vazias ---
for (const equipe of [null, undefined, 'x', 1, 0, true, false, {}, { 0: vivo(1), length: 1 },
  [], [null], [undefined], [0], ['x'], [true], [{}], [[vivo(1)]], [vivo(1), null]]) {
  add({ ...base, equipe });
}

// --- id: precisa ser inteiro seguro > 0 ---
for (const id of [0, -0, -1, -2, 0.1, 1.5, -1.5, 2 ** 53, 2 ** 53 + 1, 1e20, Number.MAX_VALUE,
  Number.MIN_VALUE, '1', ' 1', '1 ', true, false, null, undefined, {}, [], [1], NaN, Infinity, -Infinity]) {
  add({ ...base, equipe: [{ ...vivo(2), id }, vivo(1)] });
  add({ ...base, equipe: [vivo(1), { ...vivo(2), id }] });
}

// --- id repetido ---
for (const [a, b] of [[1, 1], [1, 1.0], [2, 2], [0, 0], [-1, -1],
  [9007199254740991, 9007199254740991], [1, 2], [2, 1]]) {
  add({ ...base, equipe: [vivo(a), vivo(b)] });
}

// --- hp / hpMax: conhecidos, finitos, 0 <= hp <= hpMax e hpMax > 0 ---
const paresHp = [[0, 100], [100, 100], [50, 100], [100, 0], [0, 0], [-1, 100], [101, 100],
  [100, -100], [1, 1], [1e300, 1e300], [5e-324, 1], [1e-300, 1e300],
  [Number.MAX_VALUE, Number.MAX_VALUE], [-0, 100], [0.5, 1], [1, 3], [2, 3],
  [99.99999999999999, 100], [35, 100], [34.99999999999999, 100], ['100', 100], [100, '100'],
  [null, 100], [100, null], [true, 100], [100, true], [{}, 100], [100, {}], [[], 100], [100, []],
  [NaN, 100], [100, NaN], [Infinity, 100], [100, Infinity], [undefined, 100], [100, undefined]];
for (const [hp, hpMax] of paresHp) {
  add({ tipoAndar: 'comum', principalId: 1, equipe: [vivo(1, hp, hpMax)] });
  add({ tipoAndar: 'chefe', principalId: 1, equipe: [vivo(1, hp, hpMax)] });
  add({ tipoAndar: 'chefe', principalId: 1, equipe: [vivo(1, hp, hpMax), vivo(2)] });
  add({ tipoAndar: 'comum', principalId: 1, equipe: [vivo(1, hp, hpMax), vivo(2, 50, 100)] });
}

// --- caido precisa ser booleano igual a (hp === 0) ---
for (const caido of [true, false, 0, 1, 'true', 'false', null, undefined, {}, [], NaN]) {
  add({ ...base, equipe: [{ ...vivo(1, 100), caido }] });
  add({ ...base, equipe: [{ ...vivo(1, 0), caido }] });
  add({ ...base, equipe: [{ ...vivo(1, 0), caido }, vivo(2)] });
}

// --- campos ausentes no integrante ---
for (const campo of ['id', 'hp', 'hpMax', 'caido', 'temAoE']) {
  add({ ...base, equipe: [semCampos(vivo(1), [campo])] });
  add({ ...base, equipe: [semCampos(vivo(1), [campo]), vivo(2)] });
  add({ tipoAndar: 'comum', principalId: 1, equipe: [semCampos(vivo(1), [campo])] });
}

// --- temAoE só booleano (somente no andar de chefe) ---
for (const temAoE of [true, false, 0, 1, 'true', 'false', null, undefined, {}, [], NaN]) {
  add({ tipoAndar: 'chefe', principalId: 1, equipe: [vivo(1, 100, 100, { temAoE })] });
  add({ tipoAndar: 'chefe', principalId: 1, equipe: [vivo(1, 100, 100, { temAoE }), vivo(2)] });
  add({ tipoAndar: 'chefe', principalId: 1, equipe: [vivo(1), vivo(2, 100, 100, { temAoE })] });
  add({ tipoAndar: 'chefe', principalId: 1, equipe: [vivo(1), vivo(2, 100, 100, { temAoE }), vivo(3, 100, 100, { temAoE })] });
}

// --- integrantes primitivos ou incompletos ---
for (const p of [0, 1, -1, 1.5, 'x', '', true, false, [], [1], {}, { id: 1 },
  { id: 1, hp: 100, hpMax: 100, caido: false }]) {
  add({ ...base, equipe: [vivo(1), p] });
  add({ ...base, equipe: [p] });
}

// --- política: objeto ausente usa o padrão; null explícito é inválido ---
const politicas = [
  undefined, null, {}, { limiarDefesaPct: 35 }, { vivosMinimosParaAoE: 3 },
  { limiarDefesaPct: 35, vivosMinimosParaAoE: 3 },
  { limiarDefesaPct: 0, vivosMinimosParaAoE: 1 },
  { limiarDefesaPct: 100, vivosMinimosParaAoE: 1 },
  { limiarDefesaPct: -0, vivosMinimosParaAoE: 1 },
  { limiarDefesaPct: 35.5, vivosMinimosParaAoE: 2 },
  { limiarDefesaPct: 35.00000000000001, vivosMinimosParaAoE: 3 },
  { limiarDefesaPct: 1e-300, vivosMinimosParaAoE: 3 },
  { limiarDefesaPct: 1e300, vivosMinimosParaAoE: 3 },
  { limiarDefesaPct: 35, vivosMinimosParaAoE: 1.5 },
  { limiarDefesaPct: 35, vivosMinimosParaAoE: 0 },
  { limiarDefesaPct: 35, vivosMinimosParaAoE: -1 },
  { limiarDefesaPct: 35, vivosMinimosParaAoE: -0 },
  { limiarDefesaPct: 35, vivosMinimosParaAoE: 1e20 },
  { limiarDefesaPct: 35, vivosMinimosParaAoE: 9007199254740991 },
  { limiarDefesaPct: 35, vivosMinimosParaAoE: 9007199254740992 },
  { limiarDefesaPct: 35, vivosMinimosParaAoE: '3' },
  { limiarDefesaPct: 35, vivosMinimosParaAoE: true },
  { limiarDefesaPct: 35, vivosMinimosParaAoE: null },
  { limiarDefesaPct: '35', vivosMinimosParaAoE: 3 },
  { limiarDefesaPct: true, vivosMinimosParaAoE: 3 },
  { limiarDefesaPct: null, vivosMinimosParaAoE: 3 },
  { limiarDefesaPct: NaN, vivosMinimosParaAoE: 3 },
  { limiarDefesaPct: Infinity, vivosMinimosParaAoE: 3 },
  { limiarDefesaPct: -1, vivosMinimosParaAoE: 3 },
  { limiarDefesaPct: 101, vivosMinimosParaAoE: 3 },
  { limiarDefesaPct: 35, vivosMinimosParaAoE: 3, extra: 'x' },
  { limiarDefesaPct: 35, vivosMinimosParaAoE: 3, principalId: 99 },
  [], ['chefe'], 'x', 1, 0, true, false
];
const equipesPolitica = [
  [vivo(1)],
  [vivo(1, 30, 100)],
  [vivo(1, 30, 100), vivo(2, 40, 100)],
  [vivo(1, 50, 100), vivo(2, 20, 100)],
  [vivo(1), vivo(2, 100, 100, { temAoE: true }), vivo(3, 100, 100, { temAoE: true })],
  [vivo(1), morto(2), vivo(3)]
];
for (const politica of politicas) {
  for (const equipe of equipesPolitica) {
    add({ tipoAndar: 'chefe', principalId: 1, equipe, politica });
    add({ tipoAndar: 'comum', principalId: 1, equipe, politica });
  }
}

// --- andar comum: média dos percentuais, incluindo caídos ---
const equipesComum = [
  [vivo(1, 35, 100)],
  [vivo(1, 34, 100)],
  [vivo(1, 0, 100)],
  [vivo(1, 100, 100)],
  [vivo(1, 60, 100), vivo(2, 0, 1)],
  [vivo(1, 1, 3), vivo(2, 1, 3)],
  [vivo(1, 1, 3), vivo(2, 1, 3), vivo(3, 1, 3)],
  [vivo(1, 7, 10), vivo(2, 7, 10), vivo(3, 7, 10)],
  [vivo(1, 1, 7), vivo(2, 2, 7), vivo(3, 4, 7)],
  [vivo(1, 1, 7), vivo(2, 2, 7), vivo(3, 5, 7)],
  [vivo(1, 1, 7), vivo(2, 2, 7), vivo(3, 3, 7), vivo(4, 6, 7)],
  [vivo(1, 35, 100), vivo(2, 35, 100)],
  [vivo(1, 34.99999999999999, 100), vivo(2, 35, 100)],
  [vivo(1, 10, 100), vivo(2, 20, 100), vivo(3, 30, 100), vivo(4, 40, 100), vivo(5, 50, 100)]
];
const limiares = [0, 1, 34.99999999999999, 35, 35.00000000000001, 35.5, 36, 50, 99.99999999999999, 100];
for (const equipe of equipesComum) {
  add({ tipoAndar: 'comum', principalId: 1, equipe });
  add({ tipoAndar: 'comum', principalId: 1, equipe, politica: { limiarDefesaPct: 36 } });
  for (const limiarDefesaPct of limiares) {
    add({ tipoAndar: 'comum', principalId: 1, equipe, politica: { limiarDefesaPct } });
  }
}

// --- andar de chefe: reviver x AoE x cura conforme vivosMinimosParaAoE ---
const equipesChefe = [
  [vivo(1)],
  [vivo(1, 100, 100, { temAoE: true })],
  [vivo(1), vivo(2)],
  [vivo(1), vivo(2), vivo(3)],
  [vivo(1), vivo(2), vivo(3), vivo(4)],
  [vivo(1), vivo(2, 100, 100, { temAoE: true }), vivo(3, 100, 100, { temAoE: true })],
  [vivo(1), morto(2)],
  [vivo(1), morto(2), vivo(3)],
  [vivo(1), morto(2), vivo(3), vivo(4)],
  [vivo(1), morto(2), morto(3)],
  [morto(1)],
  [morto(1), morto(2)],
  [morto(1), vivo(2, 100, 100, { temAoE: true })],
  [morto(1), vivo(2), vivo(3), vivo(4)],
  [morto(1), vivo(2), vivo(3), vivo(4), vivo(5)],
  [morto(1, { poder: 5 }), vivo(2), vivo(3, 100, 100, { temAoE: true }), vivo(4, 100, 100, { temAoE: true })]
];
for (const equipe of equipesChefe) {
  add({ tipoAndar: 'chefe', principalId: 1, equipe });
  for (const vivosMinimosParaAoE of [1, 2, 3, 4, 5, 6, 9007199254740991]) {
    add({ tipoAndar: 'chefe', principalId: 1, equipe, politica: { limiarDefesaPct: 35, vivosMinimosParaAoE } });
  }
  for (const vivosMinimosParaAoE of [0, -1, 1.5, '3', null, true, {}, []]) {
    add({ tipoAndar: 'chefe', principalId: 1, equipe, politica: { limiarDefesaPct: 35, vivosMinimosParaAoE } });
  }
}

// --- escolherAlvo: poder, depois nível; só métricas conhecidas de todos ---
const combosMetricas = [
  [{}, {}],
  [{ poder: 10 }, { poder: 10 }],
  [{ poder: 10 }, { poder: 20 }],
  [{ poder: 20 }, { poder: 10 }],
  [{ poder: 20, nivel: 1 }, { poder: 20, nivel: 2 }],
  [{ poder: 20, nivel: 5 }, { poder: 20, nivel: 5 }],
  [{ poder: 20, nivel: 5 }, { nivel: 5 }],
  [{ poder: 20 }, { poder: 20, nivel: 5 }],
  [{ poder: 20, nivel: 10 }, { poder: 20, nivel: 2 }],
  [{ poder: 1, nivel: 10 }, { poder: 2, nivel: 5 }],
  [{ poder: 9, nivel: 2 }, { nivel: 4 }],
  [{ poder: 9, nivel: 2 }, { poder: 0, nivel: 4 }],
  [{ poder: 9, nivel: 2 }, { poder: -1, nivel: 4 }],
  [{ poder: 9, nivel: 2 }, { poder: '9', nivel: 4 }],
  [{ poder: 9, nivel: 2 }, { poder: null, nivel: 4 }],
  [{ poder: 9, nivel: 2 }, { poder: NaN, nivel: 4 }],
  [{ poder: 9, nivel: 2 }, { poder: true, nivel: 4 }],
  [{ poder: 9, nivel: 2 }, { poder: {}, nivel: 4 }],
  [{ poder: Infinity }, { poder: 5, nivel: 1 }],
  [{ poder: 9.5, nivel: 1 }, { poder: 9.5, nivel: 2 }],
  [{ poder: 5, nivel: 3 }, { nivel: 3 }],
  [{ nivel: 1 }, { nivel: 2 }],
  [{ nivel: 5 }, { nivel: 5 }],
  [{ nivel: 0 }, { nivel: 5 }],
  [{ nivel: -1 }, { nivel: 5 }],
  [{ nivel: '5' }, { nivel: 6 }],
  [{ nivel: 5.5 }, { nivel: 5.5 }],
  [{ nivel: 5.5 }, { nivel: 5.4 }],
  [{ poder: 5 }, { poder: 5, nivel: 3 }, { poder: 5, nivel: 3 }],
  [{ poder: 5 }, { poder: 5, nivel: 3 }, { poder: 5, nivel: 2 }],
  [{ poder: 5, nivel: 9 }, { poder: 5, nivel: 9 }, { poder: 5, nivel: 9 }]
];
const reviver = (caidos, principalId = 1) => ({
  tipoAndar: 'chefe',
  principalId,
  equipe: [...caidos, vivo(99, 100, 100, { temAoE: true }), vivo(98, 100, 100, { temAoE: true })],
  politica: { limiarDefesaPct: 35, vivosMinimosParaAoE: 3 }
});
const aoe = (candidatos, principalId = 1) => ({
  tipoAndar: 'chefe',
  principalId,
  equipe: [...candidatos, vivo(98, 100, 100, { temAoE: true })],
  politica: { limiarDefesaPct: 35, vivosMinimosParaAoE: 1 }
});

for (const combo of combosMetricas) {
  const caidos = combo.map((extra, i) => morto(i + 1, extra));
  for (const principalId of [1, 2, 3, 99, undefined, null, '1', '2', 0, -1, true, {}, [], 2.0, 9007199254740991]) {
    add(reviver(caidos, principalId));
  }
  add(reviver([...caidos].reverse(), 1));
  add(reviver([...caidos].reverse(), 2));
  add(reviver([...caidos].reverse(), undefined));

  const cands = combo.map((extra, i) => vivo(i + 1, 100, 100, extra));
  for (const principalId of [1, 2, 3, 98, undefined, null, '1', 0]) {
    add(aoe(cands, principalId));
  }
  add(aoe([...cands].reverse(), 2));
  add(aoe([...cands].reverse(), undefined));
}

// um só candidato ignora métricas ruins (o laço para em length === 1)
add(reviver([morto(7, { poder: 1, nivel: 1 })], 7));
add(reviver([morto(7, { poder: 'x' })], 7));
add(aoe([vivo(7, 100, 100, { poder: 'x', nivel: null })], 7));

// principal desempata antes do menor id; sem correspondência, menor id estável
add(reviver([morto(5, { poder: 10 }), morto(2, { poder: 10 }), morto(9, { poder: 10 })], 9));
add(reviver([morto(5, { poder: 10 }), morto(2, { poder: 10 }), morto(9, { poder: 10 })], 5));
add(reviver([morto(5, { poder: 10 }), morto(2, { poder: 10 }), morto(9, { poder: 10 })], 3));
add(reviver([morto(5, { poder: 10 }), morto(2, { poder: 10 }), morto(9, { poder: 10 })], '9'));
add(reviver([morto(5, { poder: 10 }), morto(2, { poder: 10 }), morto(9, { poder: 10 })], 9.0));
add(reviver([morto(5, { poder: 10 }), morto(2, { poder: 10 }), morto(9, { poder: 10 })], null));

// ids grandes, ainda seguros
const grandes = [morto(9007199254740991), morto(9007199254740990)];
add(reviver(grandes, 9007199254740991));
add(reviver(grandes, 9007199254740990));
add(reviver(grandes, 9007199254740992));
add(reviver([...grandes].reverse(), undefined));

// candidatos com AoE ficam de fora; só os sem AoE entram em escolherAlvo
add({
  tipoAndar: 'chefe', principalId: 2,
  equipe: [
    vivo(1, 100, 100, { temAoE: true, poder: 99 }),
    vivo(2, 100, 100, { temAoE: false, poder: 1 }),
    vivo(3, 100, 100, { temAoE: false, poder: 5 })
  ]
});

// cinco chefes distribuem cinco AoEs sem repetir (poder = id)
{
  const equipe = [5, 4, 3, 2, 1].map(id => vivo(id, 100, 100, { poder: id }));
  for (let passo = 0; passo <= 5; passo++) {
    add({ tipoAndar: 'chefe', principalId: 1, equipe: equipe.map(p => ({ ...p })) });
    const r = decidir({ tipoAndar: 'chefe', principalId: 1, equipe: equipe.map(p => ({ ...p })) });
    if (r.opcao === 'aoe') equipe.find(p => p.id === r.alvoId).temAoE = true;
  }
}

// --- casos do teste JS original ---
add({ ...base, equipe: [{ ...vivo(1), temAoE: true }] });
add({ ...base, equipe: [vivo(1), morto(2)] });
add({ ...base, equipe: [morto(1, { poder: 1, nivel: 10 }), morto(2, { poder: 2, nivel: 5 })] });
add({ ...base, equipe: [morto(1, { poder: 9, nivel: 2 }), morto(2, { nivel: 4 })] });
add({ ...base, equipe: [morto(2), morto(1)] });
add({ ...base, equipe: [morto(3), morto(2)] });
add({ tipoAndar: 'comum', principalId: 1, equipe: [vivo(1, 60), vivo(2, 0, 1)] });
add({ tipoAndar: 'comum', principalId: 1, equipe: [vivo(1, 35)] });
add({ tipoAndar: 'comum', principalId: 1, equipe: [vivo(1, 35)], politica: { limiarDefesaPct: 36 } });
add({ ...base, equipe: [morto(4), vivo(2), vivo(3)] });
add({ ...base, equipe: [morto(4), vivo(2), vivo(3), vivo(1)] });

// --- entradas que no JS lançam exceção capturada (nunca autorizam ação) ---
const lancam = [];
function addLanca(nome, fn) {
  let saida;
  let lancou = false;
  try {
    saida = fn();
  } catch (e) {
    lancou = true;
    saida = null;
  }
  lancam.push({ nome, lancou, saida });
}
addLanca('getter tipoAndar', () => decidir({ get tipoAndar() { throw new Error('x'); }, equipe: [vivo(1)] }));
addLanca('getter equipe', () => decidir({ tipoAndar: 'chefe', get equipe() { throw new Error('x'); } }));
addLanca('getter politica', () => decidir({ ...base, get politica() { throw new Error('x'); } }));
addLanca('getter id', () => decidir({ ...base, equipe: [{ ...vivo(1), get id() { throw new Error('x'); } }] }));
addLanca('getter poder', () => {
  const caido = morto(1);
  Object.defineProperty(caido, 'poder', { get() { throw new Error('x'); } });
  return decidir({
    ...base,
    equipe: [caido, morto(2), vivo(3, 100, 100, { temAoE: true })]
  });
});
addLanca('objeto congelado', () => decidir(Object.freeze({ ...base, equipe: Object.freeze([Object.freeze(morto(2)), Object.freeze(morto(1))]) })));

const fixture = {
  constantes: { politicaPadrao },
  casos,
  lancam
};
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures', 'torre_escolha.json'), JSON.stringify(fixture) + '\n');
console.log(`${casos.length} casos; ${lancam.length} entradas que lançam/capturam`);
console.log('opcoes:', JSON.stringify(casos.reduce((m, c) => {
  m[c.saida.opcao] = (m[c.saida.opcao] || 0) + 1;
  return m;
}, {})));
