// Gera tests/fixtures/relatorio.json: o normalizeBounds e o reportOf REAIS de src/report.js com lugares salvos bons, velhos
// e estragados, em um, dois e nenhum monitor, e com medidas de memória que existem ou não.
const fs = require('node:fs');
const path = require('node:path');
const { normalizeBounds, reportOf } = require('../../../../src/report.js');

const monitores = {
  um: [[0, 0, 1920, 1040]], dois: [[0, 0, 1920, 1040], [1920, -200, 2560, 1400]], esquerda: [[0, 0, 1920, 1040], [-1280, 0, 1280, 984]],
  estreito: [[0, 0, 400, 300]], barraEmCima: [[0, 48, 1920, 1032]], nenhum: []
};
const salvos = [null, {}, [], 'x', { x: 100, y: 100, width: 300, height: 260 }, { x: 100, y: 100, width: 300, height: 260, mini: false }, { x: 100, y: 100, width: 686, height: 28, mini: true },
  { x: 1900, y: 1030, width: 520, height: 640 }, { x: -200, y: -100, width: 300, height: 260 }, { x: 2000, y: -150, width: 9999, height: 1 }, { x: -1279, y: 900, width: 260.5, height: 160.49 },
  { x: 5000, y: 5000, width: 400, height: 400 }, { x: 10.5, y: 10, width: 400, height: 400 }, { x: '10', y: 10, width: '400', height: null }, { x: 10, width: 400 }, { x: 1920, y: 0, width: 300, height: 260 },
  { x: -300, y: 0, width: 300, height: 260 }, { x: -299, y: 0, width: 300, height: 260 }, { x: 0, y: -28, mini: true }, { x: 0, y: -27, mini: true }, { x: 300, y: 290, mini: 'true', width: 519.5, height: 639.5 }];
const lugares = [];
for (const [nome, areas] of Object.entries(monitores)) for (const salvo of salvos) for (const mini of [false, true]) for (const contas of mini ? [0, 1, 3, 4] : [4]) {
  const displays = areas.map(([x, y, width, height]) => ({ workArea: { x, y, width, height } }));
  lugares.push({ nome, areas, salvo, mini, contas, esperado: normalizeBounds(salvo, displays, { mini, accounts: contas }) });
}
const totais = [null, {}, { total: null }, ...[0, 0.4, 333.5, 1234.6, -1, null].map(memory => ({ total: { cpu: 1, memory } }))].map(uso => ({ uso, esperado: reportOf({ accounts: [], usage: uso }).totalMb }));
fs.writeFileSync(path.join(__dirname, 'fixtures/relatorio.json'), JSON.stringify({ lugares, totais }) + '\n');
console.log(lugares.length + ' lugares, ' + totais.length + ' totais');
