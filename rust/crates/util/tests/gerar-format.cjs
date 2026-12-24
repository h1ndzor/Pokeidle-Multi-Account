// Gera tests/fixtures/format.json rodando o JS original. Entradas sinteticas.
const fs = require('node:fs');
const path = require('node:path');
const { compact, full } = require('../../../../src/format.js');
const enc = v => Object.is(v, -0) ? '-0' : Number.isNaN(v) ? 'NaN' : v === Infinity ? 'Infinity' : v === -Infinity ? '-Infinity' : v;
const nums = [0, 1, 7, 12.34, 12.35, 12.345, 999, 999.4, 999.5, 999.95, 1000, 1050, 1150, 1499, 1500,
  9999, 99949, 99950, 99999, 999499, 999500, 999999, 1000000, 1050000, 1150000, 999999999, 1e9,
  999999999999, 1e12, 1.5e12, 999999999999999, 1e15, 1.2e15, 123456789012345680, 9007199254740992,
  1e18, 1e21, 1e24, 1e27, 1e30, 2.5, 2.675, 1.0005, 0.4, 0.45, 0.5, 0.9, 1.5, 1.05, 123.456,
  -1, -1150, -1500, -999.5, -0.5, -0.04, -12.345];
const outros = [NaN, Infinity, -Infinity, 'texto', '', null, true, false, {}, []];
const cases = [];
for (const v of [...nums, ...outros]) cases.push({ entrada: enc(v), compact: compact(v), full: full(v) });
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures', 'format.json'), JSON.stringify(cases) + '\n');
console.log(cases.length + ' casos');
