'use strict';
// Gera tests/fixtures/hunt_ranking.json rodando o JS original. Entradas sintéticas.
const fs = require('node:fs');
const path = require('node:path');
const { normalizarRanking, melhorPor, melhorOutland, ehOutland } = require('../../../../src/hunt-ranking');

const linha = (extra = {}) => ({
  regiao: 'outland', nome: 'Rota 1', slug: 'rota-1', nivel: 10,
  xpH: 1000, ouroH: 100, abatesH: 50, shinyH: 0, liberada: true, inviavel: false, ...extra
});

const casos = [];
const objetivosFixos = ['xp', 'ouro', 'abates', 'shiny'];
function add(ranking, campos) {
  const cam = campos === undefined ? null : campos;
  const melhores = {};
  for (const obj of objetivosFixos) melhores[obj] = melhorPor(ranking, obj, cam === null ? undefined : cam);
  casos.push({
    ranking,
    campos: cam,
    normalizado: normalizarRanking(ranking, cam === null ? undefined : cam),
    outland: melhorOutland(ranking, cam === null ? undefined : cam),
    melhores
  });
}

// --- linhas válidas, inválidas e formas do ranking ---
add([linha()]);
add([
  linha(),
  linha({ slug: 'rota-2', liberada: false }),
  linha({ slug: 'rota-3', inviavel: true }),
  linha({ slug: 'ROTA-4' }),
  linha({ slug: 'rota_5' }),
  linha({ slug: 'rota 6' }),
  linha({ slug: 'x'.repeat(41) }),
  linha({ regiao: 'região!' }),
  linha({ nivel: 'NaN' }),
  linha({ nivel: -1 }),
  linha({ xpH: -5 }),
  linha({ xpH: '1e999' }),
  linha({ xpH: 'NaN' }),
  null, undefined, 'texto', [], 42
]);
for (const r of [null, undefined, 'x', 42, {}, { linhas: 'x' }, { itens: 'x' }, [], [linha()]]) add(r);
add({ linhas: [linha()] });
add({ itens: [linha()] });
add({ linhas: [linha()], itens: [linha({ slug: 'ignorada' })] });
add({ linhas: 'x', itens: [linha()] });
add({ linhas: null, itens: [linha()] });

// --- apelidos e normalização de região ---
add([{ regiao: 'Outland 5', name: 'Área 5', id: 'area-5', level: 20,
  xpTreinadorH: 2000, goldH: 5, kph: 80, shinyPorHora: 2, liberado: 'true', blocked: 0, numeroOutland: 5 }]);
for (const regiao of ['Outland 5', 'OUTLAND-2', 'outland', ' outland ', 'OUTLAND\n2', 'outland\u00a05', 'outland\t5',
  'outland-0005', 'outland-00000', 'outland-5x', 'outland-', 'outland_5', 'outland/2', 'kanto-1', 'regiao',
  '😀', 'a'.repeat(30), 'a'.repeat(31), '', '   ', null, 5]) {
  add([linha({ slug: 'reg-' + casos.length, regiao })]);
}
for (const nome of ['Área 5', '  Área\u00a05  ', 'Rota\n1', 'Rota\t\t1', 'Rota 1 ', '', '   ', null, 123, {}, [],
  'a'.repeat(60), 'a'.repeat(61), 'Área ' + 'b'.repeat(80), '😀' + 'a'.repeat(80), 'João\nMaria', '\u0000Nome\u0007']) {
  add([linha({ slug: 'nome-' + casos.length, nome })]);
}

// --- liberada / inviavel: só os verdadeiros esperados ---
for (const v of [true, 1, 1.0, 'true', '1', false, 0, 'false', 'sim', null, undefined, {}, []]) {
  add([linha({ slug: 'lib-' + casos.length, liberada: v })]);
}
for (const v of [undefined, true, 1, 'true', '1', false, 0, 'false', '0', 'sim', null, {}, []]) {
  add([linha({ slug: 'inv-' + casos.length, inviavel: v })]);
}

// --- slug estrito e duplicados ---
for (const slug of ['a', 'a'.repeat(40), 'a'.repeat(41), 'A', 'a_b', 'a/b', 'a\n', ' a', 'a?b', '', null, 1, {}, [], '0-9']) {
  add([linha({ slug })]);
}
add([linha({ slug: 'dup', xpH: 1 }), linha({ slug: 'dup', xpH: 2 }), linha({ slug: 'outra', xpH: 3 })]);
add([linha({ slug: 'dup', liberada: false }), linha({ slug: 'dup', xpH: 2 })]);

// --- nível e taxas: limites, strings, zero x ausente ---
for (const nivel of [0, '0', '-0', 10, 10.0, 100000, 100001, '100000', '100001', '1e5', 99999.999, 1e9,
  '00010', '+10', null, undefined, true, [], {}]) {
  add([linha({ slug: 'nivel-' + casos.length, nivel })]);
}
const taxaCampos = {
  xpH: v => ({ xpH: v }),
  ouroH: v => ({ ouroH: v }),
  abatesH: v => ({ abatesH: v }),
  shinyH: v => ({ shinyH: v })
};
for (const [chave, monta] of Object.entries(taxaCampos)) {
  for (const v of [0, 1, 1.5, '12,5', ' 5 ', '+7', '-0', '-1', '0', null, undefined, true, [], {}, 'abc', '1e3',
    '1.5', '1,2,3', '.5', '5.', 1e9, 1e9 + 1, 1e308, '999999999999', '1e999']) {
    add([linha({ slug: 'taxa-' + chave + '-' + casos.length, ...monta(v) })]);
  }
}
add([linha({ slug: 'min-1', nome: undefined, regiao: 'outland', nivel: 1, liberada: true, xpH: undefined, ouroH: undefined, abatesH: undefined, shinyH: undefined })]);
add([{ regiao: 'outland', slug: 'min-2', nivel: 1, liberada: true }]);
add([{ regiao: 'outland', slug: 'min-3', nivel: 1, liberada: true, xpH: 1, xpTreinadorH: 2, xpPorHora: 3 }]);
add([{ regiao: 'outland', slug: 'min-4', nivel: 1, liberada: true, xpH: null, xpTreinadorH: 5 }]);

// --- outland: campo direto, sufixo, apelidos e empates ---
for (const outland of [0, 1, 5, 10000, 10001, '7', '7.0', '7,0', '+8', '-1', 1.5, 'abc', null, undefined, true, {}, []]) {
  add([linha({ slug: 'out-' + casos.length, regiao: 'outland-2', outland })]);
}
add([linha({ regiao: 'outland-2', slug: 'o2', outland: 2, abatesH: 999, xpH: 10 }),
  linha({ regiao: 'outland-5', slug: 'o5a', outland: 5, abatesH: 20, xpH: 10 }),
  linha({ regiao: 'outland-5', slug: 'o5b', outland: 5, abatesH: 60, xpH: 10 }),
  linha({ regiao: 'outland-5', slug: 'o5c', outland: 5, abatesH: 60, xpH: 99 }),
  linha({ regiao: 'kanto-1', slug: 'k', outland: null, abatesH: 5000, xpH: 5000 })]);
add([linha({ regiao: 'outland', slug: 'x', outland: null, abatesH: 10 }),
  linha({ regiao: 'outland', slug: 'y', outland: null, abatesH: 30 }),
  linha({ regiao: 'kanto', slug: 'k', outland: 99, abatesH: 100 })]);
add([linha({ regiao: 'kanto', slug: 'k', outland: 99 })]);
add([linha({ regiao: 'outland', slug: 'z0', outland: 0, abatesH: 5, xpH: 4 }),
  linha({ regiao: 'outland-1', slug: 'z1', outland: null, abatesH: 9, xpH: 4 })]);
add([linha({ regiao: 'outland-3', slug: 'e1', abatesH: 10, xpH: 1 }),
  linha({ regiao: 'outland-3', slug: 'e2', abatesH: 10, xpH: 1 })]);
add([]);

// --- campos configuráveis ---
const custom = { xpH: ['xpEspecial'] };
add([{ regiao: 'outland', nome: 'X', slug: 'x-1', nivel: 1, xpH: 1, xpEspecial: 777, liberada: true }], custom);
add([{ zona: 'outland-5', apelido: 'Z', chave: 'z-1', nv: 3, xp: 10, liberada: true }],
  { regiao: ['zona'], nome: ['apelido'], slug: ['chave'], nivel: ['nv'], xpH: ['xp'] });
add([linha()], { xpH: [] });
add([linha()], { xpH: [''] });
add([linha()], { xpH: ['ok', 2] });
add([linha()], { xpH: 'xpEspecial' });
add([linha()], { xpH: null });
add([linha()], ['xpEspecial']);
add([linha()], 'campos');
add([linha()], 12);
add([linha()], null);

// --- lista gigante (corte de 500 antes de deduplicar) ---
add(Array.from({ length: 600 }, (_, i) => linha({ slug: 's-' + i, xpH: i })));

// --- melhorPor com objetivos inválidos/estranhos ---
const baseObjetivos = [
  linha({ slug: 'a', xpH: 100, ouroH: 900, abatesH: 10, shinyH: 0 }),
  linha({ slug: 'b', xpH: 300, ouroH: 500, abatesH: 10, shinyH: 5 }),
  linha({ slug: 'c', xpH: 300, ouroH: 100, abatesH: 80, shinyH: 2 }),
  linha({ slug: 'bad', liberada: false, xpH: 9999 })
];
const objetivos = [];
for (const objetivo of ['', 'gold', 'XP', null, 1, {}, [], '__proto__', 'toString', 'hasOwnProperty', undefined]) {
  objetivos.push({ ranking: baseObjetivos, objetivo: objetivo === undefined ? null : objetivo, esperado: melhorPor(baseObjetivos, objetivo) });
}
objetivos.push({ ranking: baseObjetivos, objetivo: 'xp', esperado: melhorPor(baseObjetivos, 'xp') });
objetivos.push({ ranking: [], objetivo: 'xp', esperado: melhorPor([], 'xp') });
objetivos.push({ ranking: [linha({ slug: 'bad', liberada: false })], objetivo: 'xp', esperado: melhorPor([linha({ slug: 'bad', liberada: false })], 'xp') });
// resultado é cópia: ninguém mexe no original
const copiaOrigem = [linha({ slug: 'copy', xpH: 300 })];
const copia = melhorPor(copiaOrigem, 'xp');
copia.xpH = -1;
objetivos.push({ ranking: copiaOrigem, objetivo: 'xp', esperado: melhorPor(copiaOrigem, 'xp') });

const flags = [];
for (const linhaFlag of [
  linha(), { regiao: 'outland' }, { regiao: 'outland-5' }, { regiao: 'kanto-1' }, { regiao: 'outlandx' },
  { regiao: 'OUTLAND' }, { regiao: 'outland-' }, { regiao: '' }, { regiao: null }, { regiao: 1 },
  null, undefined, 'texto', 42, [], {}
]) {
  flags.push({ linha: linhaFlag === undefined ? null : linhaFlag, esperado: ehOutland(linhaFlag) });
}

const dados = { casos, objetivos, ehOutland: flags };
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures', 'hunt_ranking.json'), JSON.stringify(dados) + '\n');
console.log(`${casos.length} casos de normalização/melhores, ${objetivos.length} objetivos e ${flags.length} ehOutland`);
