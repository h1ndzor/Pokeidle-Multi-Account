// Gera tests/fixtures/quiet-hours.json rodando o JS original. Entradas sinteticas. TZ fixada em Sao Paulo.
process.env.TZ = 'America/Sao_Paulo';
const fs = require('node:fs');
const path = require('node:path');
const qh = require('../../../../src/quiet-hours.js');
const encDate = d => { try { if (d && Number.isFinite(d.getTime())) return { h: d.getHours(), m: d.getMinutes() }; } catch {} return null; };
const cases = [];
for (const v of ['23:00', '07:00', '00:00', '24:00', '7:00', '23:5', '23:59', '07:05', '  07:00', '07:00 ', '', '0700', null, 123, true, {}, ['07:00']]) cases.push({ op: 'minutesOf', entrada: v, minutesOf: qh.minutesOf(v) });
const janelas = [
  ['23:00', '07:00', [0, 359, 360, 419, 420, 1439, -1, 1440, 1380, 5.5]],
  ['07:00', '23:00', [419, 420, 1380, 1379, 0, 1439]],
  ['00:00', '00:00', [0, 720, 1439]],
  ['24:00', '07:00', [60]],
  ['07:00', '24:00', [60]],
  [null, '07:00', [60]], ['23:00', null, [60]], ['23:00', '07:xx', [60]],
  ['00:00', '01:00', [0, 59, 60, 5.000001]]
];
for (const [s, e, mins] of janelas) for (const m of mins) cases.push({ op: 'inWindow', start: s, end: e, minute: m, inWindow: qh.inWindow(s, e, m) });
// Contraprova da revisao: literal JSON com casa decimal inteira (5.0 e 1439.0). JSON.stringify
// normalizaria para 5 e 1439 e esconderia o caso; o marcador vira literal na hora de gravar.
for (const [s, e, marcado, esperado] of [
  ['00:00', '01:00', '@@5.0@@', qh.inWindow('00:00', '01:00', 5.0)],
  ['23:00', '07:00', '@@1439.0@@', qh.inWindow('23:00', '07:00', 1439.0)],
]) cases.push({ op: 'inWindow', start: s, end: e, minute: marcado, inWindow: esperado });
const datas = [new Date(2026, 11, 24, 23, 59), new Date(2026, 11, 25, 0, 0), new Date(2026, 11, 24, 6, 59), new Date(2026, 11, 24, 7, 0), new Date(NaN)];
const settings = [
  { enabled: true, start: '23:00', end: '07:00' }, { enabled: false, start: '23:00', end: '07:00' },
  { enabled: true, start: '07:00', end: '23:00' }, { enabled: 1, start: '23:00', end: '07:00' },
  { start: '23:00', end: '07:00' }, null, 'x', { enabled: true, start: 'xx:00', end: '07:00' }
];
for (const s of settings) for (const d of datas) cases.push({ op: 'isQuiet', settings: s, date: encDate(d), isQuiet: qh.isQuiet(s, d) });
for (const s of [settings[0], settings[2]]) for (const t of ['shiny', ['shiny', 'x'], ['x', 'y'], ['x', ['shiny']], 'problem', null, 123, []])
  cases.push({ op: 'silences', settings: s, types: t, date: encDate(datas[0]), silences: qh.silences(s, t, datas[0]) });
for (const [p, t, x] of [[true, 'T', 'X'], [false, 'T', 'X'], ['sim', 'T', 'X'], [null, 'T', 'X'], [1, 'T', 'X']])
  cases.push({ op: 'outing', privateAlerts: p, title: t, text: x, outing: qh.outing(p, t, x) });
const quietOfs = [null, 'x', 123, {}, { enabled: true }, { enabled: true, start: '22:00', end: '06:00' }, { enabled: 'yes', start: '22:00', end: '06:00' }, { enabled: true, start: '24:00', end: '06:00' }, { enabled: true, start: '08:00', end: '08:00' }, { enabled: true, start: '08:00', end: '09:00', extra: 1 }];
for (const v of quietOfs) cases.push({ op: 'quietOf', entrada: v, quietOf: qh.quietOf(v) });
for (const v of [true, false, 1, 'true', null]) cases.push({ op: 'privacyOf', entrada: v, privacyOf: qh.privacyOf(v) });
const optValidos = [{ enabled: true }, { start: '22:00' }, { end: '06:00' }, { privacy: true }, { enabled: false, privacy: false }, { enabled: true, start: '22:00', end: '05:00', privacy: true }];
const optInvalidos = [{}, [], null, 'x', 1, { extra: 1 }, { enabled: 1 }, { start: '22:0' }, { start: 5 }, { privacy: 'sim' }, { enabled: true, extra: 2 }, { START: '22:00' }];
for (const v of [...optValidos, ...optInvalidos]) cases.push({ op: 'optionsOf', entrada: v, optionsOf: qh.optionsOf(v), validOptions: qh.validOptions(v) });
const cfgs = [null, {}, { quietHours: { enabled: true, start: '22:00', end: '06:00' }, privateAlerts: true }, { quietHours: { enabled: false, start: '20:00', end: '05:00' }, privateAlerts: false }];
const ops = [null, 'x', {}, { enabled: true }, { start: '01:00' }, { end: '02:00' }, { privacy: true }, { enabled: true, start: '01:00', end: '02:00', privacy: false }, { start: '06:00' }, { enabled: 'x' }];
for (const s of cfgs) for (const o of ops) cases.push({ op: 'withOptions', settings: s, entrada: o, withOptions: qh.withOptions(s, o) });
let texto = JSON.stringify(cases) + '\n';
texto = texto.replaceAll('"minute":"@@5.0@@"', '"minute":5.0').replaceAll('"minute":"@@1439.0@@"', '"minute":1439.0');
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures', 'quiet-hours.json'), texto);
console.log(cases.length + ' casos');
