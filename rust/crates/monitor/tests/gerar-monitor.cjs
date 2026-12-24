'use strict';
// Gera tests/fixtures/monitor.json rodando o JS original (src/monitor.js).
// Entradas sintéticas. nextDaily é testado no fuso padrão (America/Sao_Paulo).
const fs = require('node:fs');
const path = require('node:path');
const { nextDaily, memoryLimit, PLACE_NAMES } = require('../../../../src/monitor');

// isSlow não é exportado; a expressão original é lida da fonte e avaliada.
const fonte = fs.readFileSync(path.join(__dirname, '..', '..', '..', '..', 'src', 'monitor.js'), 'utf8');
const achado = fonte.match(/const isSlow = (pace => [^;]+);/);
if (!achado) throw new Error('isSlow não encontrado em src/monitor.js');
const isSlow = new Function('PACE_MIN', 'PACE_DROP', 'return (' + achado[1] + ');')(30, 0.4);

const UTC = (y, m, d, h = 0, mi = 0, s = 0, ms = 0) => Date.UTC(y, m - 1, d, h, mi, s, ms);

// --- nextDaily ---
const nextDailyCasos = [];
const origens = [];
// 2026-12-24 é quinta; 2027-01-01 muda de ano; 2028-02-29 é bissexto.
const dias = [[2026, 12, 24], [2026, 12, 31], [2027, 1, 1], [2028, 2, 29], [2026, 3, 1]];
for (const [y, m, d] of dias) {
  for (const h of [0, 3, 9, 12, 17, 18, 20, 23]) {
    origens.push(UTC(y, m, d, h, 0, 0, 0));
    origens.push(UTC(y, m, d, h, 30, 15, 250));
  }
  origens.push(UTC(y, m, d, 0, 0, 0, 1));
  origens.push(UTC(y, m, d, 23, 59, 59, 999));
}
// pouco antes e exatamente no alvo (18h BRT = 21h UTC), e logo depois
origens.push(UTC(2026, 12, 24, 20, 59, 58, 999));
origens.push(UTC(2026, 12, 24, 20, 59, 59, 0));
origens.push(UTC(2026, 12, 24, 20, 59, 59, 500));
origens.push(UTC(2026, 12, 24, 21, 0, 0, 0));
origens.push(UTC(2026, 12, 24, 21, 0, 0, 1));
origens.push(UTC(2026, 12, 24, 21, 0, 1, 0));
origens.push(UTC(2026, 12, 24, 23, 59, 59, 999));
origens.push(UTC(2026, 12, 25, 0, 0, 0, 0));
origens.push(0); // 1970-01-01
origens.push(UTCDateFim(2100, 12, 31, 23, 59, 59));
function UTCDateFim(y, m, d, h, mi, s) { return Date.UTC(y, m - 1, d, h, mi, s); }
for (const from of origens) {
  for (const hour of [0, 1, 5, 12, 18, 23, 24, 25, -1, 18.5, 18.9]) {
    nextDailyCasos.push({ hour, from, saida: nextDaily(hour, from) });
  }
}
// alguns casos só de hora
for (const hour of [6, 12, 18, 24, 36, -6, 18.25]) {
  nextDailyCasos.push({ hour, from: UTC(2026, 12, 24, 15, 0, 0), saida: nextDaily(hour, UTC(2026, 12, 24, 15, 0, 0)) });
}

// --- memoryLimit ---
const memoryCasos = [];
const memoryEntradas = [
  [100, null], [100, 0], [100, 50], [100, 100], [500, 400], [0, 1], [100, '100'], [100, 'x'],
  [100, -5], [-10, null], [null, null], ['50', 10], [true, 5], [100, 0.1], [100, 0.3125],
  [100, -0.3125], [100, 0.9375], [100, 2.1875], [100, 2.5], [600, 375], [1024, 640],
  [999, false], [999, ''], [999, []], [999, {}], [100, '50'], ['abc', 10],
];
for (const [limitMb, baseline] of memoryEntradas) {
  memoryCasos.push({ limitMb, baseline, saida: memoryLimit(limitMb, baseline) });
}
memoryCasos.push({ semArgs: true, saida: memoryLimit() });
memoryCasos.push({ limitMb: 200, semBaseline: true, saida: memoryLimit(200) });

// --- isSlow ---
const isSlowCasos = [];
const paces = [
  null, undefined, true, false, 0, 'x', [], {},
  { prev: 30, last: 12 }, { prev: 30, last: 11.999 }, { prev: 30, last: 11.99 }, { prev: 29.999, last: 0 },
  { prev: 100, last: 39 }, { prev: 100, last: 39.999 }, { prev: '30', last: '5' }, { prev: 'x', last: 0 },
  { prev: 40 }, { last: 1 }, { prev: 40, last: null }, { prev: null, last: 0 }, { prev: 40, last: 'x' },
  { prev: 40, last: 15.999 }, { prev: 40, last: 16 }, { prev: 40, last: -5 },
  { prev: 1000, last: 399.9 }, { prev: 1000, last: 400 },
];
for (const pace of paces) {
  isSlowCasos.push({ presente: pace !== undefined, entrada: pace === undefined ? null : pace, saida: isSlow(pace) });
}

const fixture = {
  descricao: 'monitor.js: nextDaily (America/Sao_Paulo), memoryLimit, PLACE_NAMES e isSlow',
  nextDaily: nextDailyCasos,
  memoryLimit: memoryCasos,
  placeNames: PLACE_NAMES,
  isSlow: isSlowCasos,
  isSlowFonte: achado[1],
};
const destino = path.join(__dirname, 'fixtures', 'monitor.json');
fs.mkdirSync(path.dirname(destino), { recursive: true });
fs.writeFileSync(destino, JSON.stringify(fixture, null, 1) + '\n');
console.log('nextDaily:', nextDailyCasos.length, 'memoryLimit:', memoryCasos.length, 'isSlow:', isSlowCasos.length);
