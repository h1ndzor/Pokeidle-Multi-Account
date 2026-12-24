'use strict';
// Gera tests/fixtures/hunt_decisao.json rodando o JS original. Entradas sintéticas.
const fs = require('node:fs');
const path = require('node:path');
const { decidir, PADROES, CARENCIA_MIN, CARENCIA_MAX, VETOS } = require('../../../../src/hunt-decisao');

const inativo = () => ({ ativo: false, bonusXp: 0, bonusFarm: 0, bonusShiny: 0, restaSegundos: null });
const eventoXp = (bonusXp = 500, restaSegundos = 3600) => ({
  ativo: true, bonusXp, bonusFarm: 50, bonusShiny: 0, restaSegundos
});
const linhaR = (extra = {}) => ({
  regiao: 'outland-2', nome: 'O2', slug: 'out-2', nivel: 20,
  xpH: 1000, ouroH: 10, abatesH: 40, shinyH: 0, liberada: true, ...extra
});
const ranking = () => ([
  linhaR(),
  linhaR({ regiao: 'outland-5', nome: 'O5', slug: 'out-5', nivel: 50, xpH: 800, abatesH: 20 }),
  linhaR({ regiao: 'outland-5', nome: 'O5b', slug: 'out-5b', nivel: 50, xpH: 900, abatesH: 60 }),
  linhaR({ regiao: 'kanto-1', nome: 'K', slug: 'kanto-1', nivel: 10, xpH: 5000, abatesH: 999, shinyH: 10 })
]);
const base = (extra = {}) => ({
  config: {}, evento: inativo(), ranking: ranking(), agora: 1_000_000,
  ultimaTroca: null, atual: null, estado: {}, ...extra
});

const casos = [];
function add(entrada) {
  casos.push({ entrada: entrada === undefined ? null : entrada, saida: decidir(entrada) });
}
function semCampos(extra, campos) {
  const e = base(extra);
  for (const c of campos) delete e[c];
  return e;
}

// --- entrada e ordem das recusas ---
for (const entrada of [null, undefined, [], 'x', 1, true, 5]) add(entrada);
add({});
add({ config: 'x' });
add({ config: 'x', estado: null });
add({ config: {}, estado: null, agora: null });
add({ config: {}, estado: { torre: true }, agora: null });
add({ config: {}, estado: {}, agora: null, ultimaTroca: 'x' });
add({ config: {}, estado: {}, agora: 1, ultimaTroca: 'x', evento: null });
add({ config: {}, estado: {}, agora: 1, ultimaTroca: null, evento: null });
add({ config: {}, estado: {}, agora: 1, evento: inativo(), ranking: null });
add({ config: {}, estado: {}, agora: 1, evento: inativo(), ranking: ranking(), atual: 'a b' });
for (const campo of ['config', 'ultimaTroca', 'atual', 'estado', 'evento', 'ranking', 'agora']) {
  add(semCampos({}, [campo]));
}

// --- estado e vetos ---
for (const estado of [null, 'x', [], 1, true, false, {}]) add(base({ estado }));
for (const veto of VETOS) {
  for (const valor of [true, 1, 'sim', {}, [], -1, '0', false, 0, '', null, undefined]) {
    add(base({ estado: { [veto]: valor }, evento: eventoXp(), config: { modo: 'trocar' } }));
  }
}
add(base({ estado: { torre: true, arena: true, ocupada: true } }));
add(base({ estado: { extra: true } }));
add(base({ estado: { torre: false, arena: false, casa: 0, ocupada: '' } }));

// --- eventos ---
const eventos = [
  inativo(),
  { ...inativo(), ativo: true },
  { ...inativo(), ativo: false, bonusXp: 500, bonusFarm: 50, bonusShiny: 10, restaSegundos: 3600 },
  eventoXp(),
  eventoXp(500, 3600), eventoXp(200, 900), eventoXp(199, 3600), eventoXp(200, 899),
  eventoXp(500, null), eventoXp(500, 0), eventoXp(0, 0), eventoXp(10000, 604800),
  eventoXp(10000, 604801), eventoXp(10001, 3600), eventoXp(-1, 3600), eventoXp(500, -1),
  eventoXp(500, 899.9), eventoXp(500, 900.1), eventoXp(500.5, 3600), eventoXp(500, 3599.9),
  eventoXp(1e20, 3600), eventoXp(500, 1e20), eventoXp(500, '3600'), eventoXp('500', 3600),
  { ...eventoXp(), bonusFarm: 0, bonusShiny: 0 },
  { ...eventoXp(), bonusFarm: 10000 }, { ...eventoXp(), bonusShiny: 0.5 },
  { ...eventoXp(), ativo: false }, { ...eventoXp(), ativo: 1 }, { ...eventoXp(), ativo: 'true' },
  { ...eventoXp(), ativo: undefined },
  { ...eventoXp(), bonusXp: null }, { ...eventoXp(), bonusXp: undefined },
  { ...eventoXp(), bonusFarm: undefined }, { ...eventoXp(), bonusShiny: undefined },
  { ...eventoXp(), restaSegundos: undefined },
  { ativo: true, bonusXp: 500, bonusFarm: 50, bonusShiny: 0 },
  { ...eventoXp(), extra: 'x' },
  eventoXp(500, null), eventoXp(200, null), eventoXp(199, null),
  eventoXp(10000, 604800), eventoXp(10000, 0)
];
for (const evento of eventos) {
  add(base({ evento }));
  add(base({ evento, config: { plano: 'xp' } }));
}
for (const evento of [null, [], 'x', 1, true, {}]) add(base({ evento }));

// --- ranking ---
const rankings = [
  null, undefined, {}, [], 'x', 1, true, { linhas: 'x' }, { itens: 'x' },
  { linhas: ranking() }, { itens: ranking() }, { linhas: ranking(), itens: [linhaR({ slug: 'ignorada' })] },
  [{ regiao: 'kanto-1', nome: 'K', slug: 'kanto-1', nivel: 10, xpH: 5000, ouroH: 1, abatesH: 5, shinyH: 0, liberada: true }],
  [linhaR({ slug: 'bad', liberada: false }), null, { slug: 'X' }, { regiao: 'região!' }],
  [linhaR({ slug: 'aliased', regiao: 'Outland 5', xpTreinadorH: 777, goldH: 5, kph: 80, shinyPorHora: 2, liberado: 'true' })],
  [linhaR({ slug: 'dup', xpH: 1 }), linhaR({ slug: 'dup', xpH: 2 }), linhaR({ slug: 'outra', xpH: 3 })],
  [linhaR({ regiao: 'outland', slug: 'sem-numero', outland: null, abatesH: 10, xpH: 1 }),
    linhaR({ regiao: 'outland', slug: 'sem-numero-2', outland: null, abatesH: 30, xpH: 1 })],
  Array.from({ length: 20 }, (_, i) => linhaR({ slug: 'r-' + i, xpH: 100 + i, abatesH: 1 + i }))
];
for (const r of rankings) {
  add(base({ ranking: r }));
  add(base({ ranking: r, evento: eventoXp() }));
  add(base({ ranking: r, config: { plano: 'xp' } }));
}
const soKanto = [linhaR({ regiao: 'kanto-1', nome: 'K', slug: 'kanto-1', xpH: 5000, abatesH: 999 })];
add(base({ ranking: soKanto }));
add(base({ ranking: soKanto, evento: eventoXp() }));
add(base({ ranking: soKanto, evento: eventoXp(100, 3600) }));

// --- atual ---
const atuais = [null, undefined, '', '   ', 'out-5b', 'OUT-5B', ' out-5b ', '\tout-5b\n', 'out-2', 'kanto-1',
  'out-5b\n', ' a ', 'a', 'a b', 'a'.repeat(40), 'a'.repeat(41), 'A', 'ÁREA', 'outland_5', 'OUT-5B\n',
  1, {}, [], true, false];
for (const atual of atuais) {
  add(base({ atual }));
  add(base({ atual, evento: eventoXp() }));
}
add(base({ atual: ' KANTO-1 ', evento: eventoXp() }));
add(base({ atual: 'KANTO-1', config: { plano: 'xp' } }));
add(base({ atual: 'out-5b', config: { plano: 'xp' } }));

// --- configurações ---
const configs = [
  null, {}, { plano: 'farm' }, { plano: 'xp' }, { plano: 'outro' }, { plano: null },
  { plano: 1 }, { plano: false }, { plano: 'XP' }, { modo: 'trocar' }, { modo: 'sugerir' },
  { modo: 'TROCAR' }, { modo: null }, { modo: 1 }, { modo: false },
  { limiarXpEvento: 300 }, { limiarXpEvento: 0 }, { limiarXpEvento: 20000 },
  { limiarXpEvento: -5 }, { limiarXpEvento: '300' }, { limiarXpEvento: null }, { limiarXpEvento: 200.5 },
  { restanteMinimoEvento: 1200 }, { restanteMinimoEvento: 0 }, { restanteMinimoEvento: 999999 },
  { restanteMinimoEvento: -1 }, { restanteMinimoEvento: '900' }, { restanteMinimoEvento: null },
  { carenciaMinima: 0 }, { carenciaMinima: 10 }, { carenciaMinima: 999999999 },
  { carenciaMinima: 120.5 }, { carenciaMinima: 600.25 }, { carenciaMinima: '600' },
  { carenciaMinima: null }, { carenciaMinima: -1 },
  { plano: 'xp', limiarXpEvento: 300, restanteMinimoEvento: 1200, carenciaMinima: 0, modo: 'trocar' },
  [], 'x', 1, true, false
];
for (const config of configs) {
  add(base({ config }));
  add(base({ config, evento: eventoXp(500, 3600) }));
  add(base({ config, evento: eventoXp(300, 5000) }));
}
// config ausente e config controla limiar/tempo
add(semCampos({ evento: eventoXp(299, 5000) }, ['config']));
for (const [limiar, evento] of [[300, eventoXp(299, 5000)], [300, eventoXp(300, 5000)],
  [200, eventoXp(500, 1199)], [200, eventoXp(500, 1200)]]) {
  add(base({ config: { limiarXpEvento: limiar, restanteMinimoEvento: 1200 }, evento }));
}

// --- carência ---
const agora = 100_000_000_000;
const diffs = [0, 1, 119999, 120000, 599999, 600000, 86399999, 86400000, 120000.5, -1000, 1000];
const carencias = [undefined, 0, 10, 120, 120.5, 600, 600.25, 999999999, -1, '600', null];
for (const carencia of carencias) {
  for (const diff of diffs) {
    const config = { modo: 'trocar' };
    if (carencia !== undefined) config.carenciaMinima = carencia;
    add(base({ agora, ultimaTroca: agora - diff, config }));
  }
}
add(base({ agora, ultimaTroca: agora + 1000 }));
add(base({ agora, ultimaTroca: agora + 1000, config: { modo: 'trocar' } }));
add(base({ agora, ultimaTroca: agora + 1000, config: { modo: 'sugerir' } }));
for (const ultima of [null, undefined, 0, 1.5, -1, '1', true, {}, [], 1e20]) {
  add(base({ agora, ultimaTroca: ultima, config: { modo: 'trocar' } }));
}
for (const agoraInvalido of [null, undefined, -1, '1', true, {}, [], '0']) {
  add(base({ agora: agoraInvalido }));
}
for (const agoraValido of [0, 0.5, 1e20, 253402300799000]) {
  add(base({ agora: agoraValido }));
}

const fixture = {
  constantes: { PADROES, CARENCIA_MIN, CARENCIA_MAX, VETOS },
  casos
};
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures', 'hunt_decisao.json'), JSON.stringify(fixture) + '\n');
console.log(`${casos.length} casos`);
