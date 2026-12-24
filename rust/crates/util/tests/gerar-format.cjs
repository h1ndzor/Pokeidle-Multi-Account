// Gera tests/fixtures/format.json rodando o JS original. Entradas sinteticas.
const fs = require('node:fs');
const path = require('node:path');
const { compact, full } = require('../../../../src/format.js');
const enc = v => Object.is(v, -0) ? '-0' : Number.isNaN(v) ? 'NaN' : v === Infinity ? 'Infinity' : v === -Infinity ? '-Infinity' : v;
const nums = [0, 1, 7, 12.34, 12.35, 12.345, 999, 999.4, 999.5, 999.95, 1000, 1050, 1150, 1499, 1500,
  9999, 99949, 99950, 99999, 999499, 999500, 999999, 1000000, 1050000, 1150000, 999999999, 1e9,
  999999999999, 1e12, 1.5e12, 999999999999999, 1e15, 1.2e15, 123456789012345680, 9007199254740992,
  1e18, 1e21, 1e24, 1e27, 1e30, 2.5, 2.675, 1.0005, 0.4, 0.45, 0.5, 0.9, 1.5, 1.05, 123.456,
  -1, -1150, -1500, -999.5, -0.5, -0.04, -12.345,
  // Contraprovas da revisao: controle 999.94 e inteiros gigantes (digitos curtos, sem i128).
  999.94, 9007199254740994, 1e16, 9950000000000000, 9949900000000000, 10000100000000000,
  1e33, 1e34, 1e35, 1.5e35, 9.99e35, 1e51, 9.9e51, 1.23456789e51, 1e100, 1e308,
  123456789012345678901234567890123];
const outros = [NaN, Infinity, -Infinity, 'texto', '', null, true, false, {}, []];
const cases = [];
for (const v of [...nums, ...outros]) cases.push({ entrada: enc(v), compact: compact(v), full: full(v) });
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures', 'format.json'), JSON.stringify(cases) + '\n');
console.log(cases.length + ' casos');
