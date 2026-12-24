// Gera tests/fixtures/schedule.json rodando o JS original. Entradas sinteticas. TZ fixada em Sao Paulo.
process.env.TZ = 'America/Sao_Paulo';
const fs = require('node:fs');
const path = require('node:path');
const { valid, normalize, inside, decision } = require('../../../../src/schedule.js');
const H = (wd, h, m) => { const d = new Date(2026, 11, 20 + wd, h, m, 0); return { ts: +d, wd: d.getDay(), h: d.getHours(), m: d.getMinutes() }; };
const P1 = { enabled: true, ranges: [{ days: [1, 2, 3, 4, 5], start: '08:00', end: '18:00' }] };
const P2 = { enabled: true, ranges: [{ days: [0, 6], start: '22:00', end: '06:00' }] };
const P3 = { enabled: true, ranges: [{ days: [1, 3, 5], start: '06:30', end: '07:15' }, { days: [2, 4], start: '19:00', end: '22:00' }] };
const P0 = { enabled: false, ranges: [] };
const prefsValidos = [P0, P1, P2, P3];
const prefsInvalidos = [
  null, 1, 'x', [], ['a'], {}, { enabled: true }, { enabled: true, ranges: [], extra: 1 },
  { enabled: 1, ranges: [] }, { enabled: true, ranges: {} },
  { enabled: true, ranges: [{ days: [0], start: '08:00', end: '18:00', extra: 1 }] },
  { enabled: true, ranges: [{ days: [], start: '08:00', end: '18:00' }] },
  { enabled: true, ranges: [{ days: [1, 1], start: '08:00', end: '18:00' }] },
  { enabled: true, ranges: [{ days: [7], start: '08:00', end: '18:00' }] },
  { enabled: true, ranges: [{ days: [-1], start: '08:00', end: '18:00' }] },
  { enabled: true, ranges: [{ days: [0.5], start: '08:00', end: '18:00' }] },
  { enabled: true, ranges: [{ days: ['1'], start: '08:00', end: '18:00' }] },
  { enabled: true, ranges: [{ days: [1], start: '8:00', end: '18:00' }] },
  { enabled: true, ranges: [{ days: [1], start: '24:00', end: '18:00' }] },
  { enabled: true, ranges: [{ days: [1], start: '08:00', end: '18:60' }] },
  { enabled: true, ranges: [{ days: [1], start: '08:00', end: '08:00' }] },
  { enabled: true, ranges: [{ days: [1], start: 8, end: '18:00' }] },
  { enabled: true, ranges: [{ days: [1], start: '08:00', end: '18:00' }, { days: [2], start: '08:00', end: '18:00' }, { days: [3], start: '08:00', end: '18:00' }, { days: [4], start: '08:00', end: '18:00' }, { days: [5], start: '08:00', end: '18:00' }, { days: [6], start: '08:00', end: '18:00' }, { days: [0], start: '08:00', end: '18:00' }, { days: [1, 6], start: '09:00', end: '19:00' }, { days: [2, 6], start: '09:00', end: '19:00' }] },
  { enabled: true, ranges: [] },
  { enabled: false, ranges: [{ days: [1], start: '08:00', end: '18:00' }] }
];
const cases = [];
for (const p of [...prefsValidos, ...prefsInvalidos]) cases.push({ op: 'valid', entrada: p, valid: valid(p) });
const listas = [null, 1, 'x', {}, [], [P1], [P1, P2], [P1, P2, P3, P0], [P1, P2, P3, P0, P1], [P1, {}, P3, P0], [{}, {}, {}, {}]];
for (const l of listas) cases.push({ op: 'normalize', entrada: l, normalize: normalize(l) });
for (const p of [P1, P2, P3]) for (const d of [
  H(1, 8, 0), H(1, 7, 59), H(1, 17, 59), H(1, 18, 0), H(1, 23, 59), H(6, 12, 0),
  H(6, 22, 0), H(6, 23, 30), H(0, 2, 0), H(0, 5, 59), H(0, 6, 0), H(0, 21, 59), H(0, 22, 0), H(0, 12, 0),
  H(1, 6, 29), H(1, 6, 30), H(1, 7, 14), H(1, 7, 15), H(2, 18, 59), H(2, 19, 0), H(2, 21, 59), H(2, 22, 0), H(2, 6, 30)
]) cases.push({ op: 'inside', pref: p, date: d, inside: inside(p, new Date(d.ts)) });
const decData = [H(1, 12, 0), H(1, 9, 0), H(6, 12, 0)];
for (const locked of [false, true]) for (const manual of [false, true]) for (const awake of [false, true]) for (const busy of [false, true])
  cases.push({ op: 'decision', pref: P1, date: decData[0], mono: 1000, until: 500, locked, manual, awake, busy, decision: decision({ pref: P1, date: new Date(decData[0].ts), mono: 1000, until: 500, locked, manual, awake, busy }) });
for (const d of decData) cases.push({ op: 'decision', pref: P1, date: d, mono: 1000, until: 1000, locked: false, manual: true, awake: true, busy: false, decision: decision({ pref: P1, date: new Date(d.ts), mono: 1000, until: 1000, locked: false, manual: true, awake: true, busy: false }) });
cases.push({ op: 'decision', pref: P0, date: decData[0], mono: 1000, until: 1000, locked: false, manual: true, awake: false, busy: false, decision: decision({ pref: P0, date: new Date(decData[0].ts), mono: 1000, until: 1000, locked: false, manual: true, awake: false, busy: false }) });
for (const extra of [
  { mono: 'NaN', until: 0 }, { mono: 0, until: 'NaN' }, { mono: Infinity, until: 0 }, { mono: 100, until: Infinity },
  { mono: 100, until: 200 }, { mono: 200, until: 200 }, { mono: 1.5, until: 1.5 }
]) {
  const args = { pref: P1, date: new Date(decData[0].ts), locked: false, manual: true, awake: true, busy: false, ...extra };
  cases.push({ op: 'decision', pref: P1, date: decData[0], ...extra, locked: false, manual: true, awake: true, busy: false, decision: decision(args) });
}
for (const d of [{ obj: {} }, null]) {
  let erro = null, out = null;
  try { out = decision({ pref: P1, date: d === null ? null : {}, mono: 1000, until: 500, locked: false, manual: true, awake: true, busy: false }); } catch (e) { erro = e.constructor.name; }
  cases.push({ op: 'decision', pref: P1, date: d, mono: 1000, until: 500, locked: false, manual: true, awake: true, busy: false, decision: out, erro });
}
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures', 'schedule.json'), JSON.stringify(cases) + '\n');
console.log(cases.length + ' casos');
