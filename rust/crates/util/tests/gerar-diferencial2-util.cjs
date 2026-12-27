'use strict';
// Diferencial aleatório dos módulos de decisão/gasto do util contra o Rust:
// schedule (agenda), quiet-hours (silêncio), performance-profiles (perfis),
// hidden-economy (economia de recursos) e game-clock (relógio de Brasília).
// Semente fixa (20261225), PRNG mulberry32. TZ=America/Sao_Paulo, como as fixtures antigas.
process.env.TZ = 'America/Sao_Paulo';
const fs = require('node:fs');
const path = require('node:path');
const sched = require('../../../../src/schedule.js');
const qh = require('../../../../src/quiet-hours.js');
const pp = require('../../../../src/performance-profiles.js');
const { normalize, shouldHide, apply } = require('../../../../src/hidden-economy.js');
const clock = require('../../../../src/game-clock.js');
const SEED = 20261225;
function mulberry32(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const ale = mulberry32(SEED);
const inteiro = (min, max) => min + Math.floor(ale() * (max - min + 1));
const escolha = l => l[Math.floor(ale() * l.length)];
const talvez = p => ale() < p;
const normalizar = v => JSON.parse(JSON.stringify(v === undefined ? null : v));
const relogio = (wd, h, m) => { const d = new Date(2026, 11, 20 + wd, h, m, 0); return { ts: +d, wd: d.getDay(), h: d.getHours(), m: d.getMinutes() }; };
const hhmm = () => String(inteiro(0, 23)).padStart(2, '0') + ':' + String(inteiro(0, 59)).padStart(2, '0');
function mutar(s) { const p = inteiro(0, s.length); const op = inteiro(0, 3); if (op === 0) return s.slice(0, p) + escolha('0123456789:x ') + s.slice(p); if (op === 1 && s.length) return s.slice(0, p) + s.slice(p + 1); if (op === 2) return escolha(['7:00', '24:00', '23:60', '', '07:0', '0700', ' 07:00', '07:00 ', 'xx:yy', '23:5']); return s.toUpperCase(); }
const horaMutada = () => mutar(String(inteiro(0, 24)).padStart(2, '0') + ':' + String(inteiro(0, 60)).padStart(2, '0'));

// --- agenda ---
const agendaValid = [];
const prefOk = () => ({ enabled: talvez(0.5), ranges: Array.from({ length: inteiro(0, 4) }, () => ({
  // days pode ser TEXTO no JS: "0123456".includes(dia) — não lança e decide por substring
  days: talvez(0.08) ? escolha(['0123456', '0246', '']) : Array.from({ length: inteiro(0, 3) }, () => inteiro(-1, 8)), start: talvez(0.8) ? hhmm() : horaMutada(), end: talvez(0.8) ? hhmm() : horaMutada()
})) });
for (let i = 0; i < 700; i++) {
  const v = ale() < 0.55 ? prefOk() : escolha([null, 1, 'x', [], {}, { enabled: true }, { enabled: true, ranges: [] }, prefOk(), { enabled: 1, ranges: prefOk().ranges }]);
  agendaValid.push([normalizar(v), sched.valid(v)]);
}
const agendaInside = [];
for (let i = 0; i < 500; i++) {
  // `inside` no JS não é defensivo: pref inválida lança TypeError (a porta Rust devolve false).
  // Só entrada com estrutura de agenda (o validador falha nelas em agendaValid).
  const pref = ale() < 0.8 ? prefOk() : { enabled: 1, ranges: prefOk().ranges };
  const wd = inteiro(0, 6), h = inteiro(0, 23), m = inteiro(0, 59);
  const d = relogio(wd, h, m);
  agendaInside.push([normalizar(pref), wd, h, m, sched.inside(pref, new Date(d.ts))]);
}
const decisao = [];
let jsFalhas = 0;
for (let i = 0; i < 250; i++) {
  const pref = ale() < 0.6 ? prefOk() : escolha([null, {}, { enabled: 1 },
    // days em texto: não lança no JS (includes de substring)
    { enabled: true, ranges: [{ days: '0123456', start: '08:00', end: '18:00' }] },
    { enabled: 1, ranges: [{ days: '0246', start: '08:00', end: '07:00' }] }]);
  const wd = inteiro(0, 6), h = inteiro(0, 23), m = inteiro(0, 59);
  const tipo = escolha(['data', 'data', 'data', 'vazio', 'nulo']);
  const d = tipo === 'data' ? relogio(wd, h, m) : null;
  const mono = escolha([inteiro(0, 1e9), inteiro(0, 1e9), 1.5, 0, 'NaN', 'Infinity', '-Infinity']);
  const monoNum = typeof mono === 'number' && Number.isFinite(mono);
  const until = escolha([0, monoNum ? mono : 0, monoNum ? Math.max(0, mono - 1) : 0, inteiro(0, 1e9), 'NaN', 'Infinity']);
  const deMarca = v => v === 'NaN' ? NaN : v === 'Infinity' ? Infinity : v === '-Infinity' ? -Infinity : v;
  const jsDate = tipo === 'data' ? new Date(d.ts) : tipo === 'vazio' ? {} : null;
  const args = { pref, date: jsDate, mono: deMarca(mono), until: deMarca(until), locked: talvez(0.15), manual: talvez(0.85), awake: talvez(0.35), busy: talvez(0.5) };
  const caso = { pref: normalizar(pref), date: tipo === 'data' ? { wd: d.wd, h: d.h, m: d.m } : (tipo === 'vazio' ? {} : null), mono: normalizar(mono), until: normalizar(until), locked: args.locked, manual: args.manual, awake: args.awake, busy: args.busy };
  let out = null, erro = null;
  try { out = sched.decision(args); } catch (e) { erro = e.constructor.name; }
  caso.saida = normalizar(out);
  caso.erro = erro;
  decisao.push(caso);
}
// Casos alinhados com efeito garantido: pref desligada quer acordar; ligada fora da faixa
// quer dormir. As variantes com busy/locked/manual trocados exercem os desvios.
const PREF_DESLIGADA = { enabled: false, ranges: [{ days: [1], start: '08:00', end: '18:00' }] };
const PREF_LIGADA = { enabled: true, ranges: [{ days: [1], start: '08:00', end: '18:00' }] };
for (const [pref, awake, busy, locked, manual] of [
  [PREF_DESLIGADA, false, false, false, true], [PREF_DESLIGADA, false, true, false, true],
  [PREF_LIGADA, true, false, false, true], [PREF_LIGADA, true, true, false, true],
  [PREF_DESLIGADA, true, false, false, true], [PREF_LIGADA, false, false, false, true],
  [PREF_DESLIGADA, false, false, true, true], [PREF_LIGADA, true, false, false, false]
]) {
  const d = relogio(inteiro(0, 6), inteiro(0, 23), inteiro(0, 59));
  const args = { pref, date: new Date(d.ts), mono: 1000, until: 0, locked, manual, awake, busy };
  let out = null, erro = null;
  try { out = sched.decision(args); } catch (e3) { erro = e3.constructor.name; }
  decisao.push({ pref: normalizar(pref), date: { wd: d.wd, h: d.h, m: d.m }, mono: 1000, until: 0, locked, manual, awake, busy, saida: normalizar(out), erro });
}

// --- silêncio ---
const silencioValid = [];
for (let i = 0; i < 500; i++) {
  const v = ale() < 0.5 ? { enabled: talvez(0.7), start: talvez(0.85) ? hhmm() : horaMutada(), end: talvez(0.85) ? hhmm() : horaMutada(), privacy: talvez(0.4) } : escolha([null, {}, { enabled: true }, { start: '22:00' }, { privacy: 1 }, { enabled: true, start: '24:00', end: '06:00' }, [], 'x', 1]);
  silencioValid.push([normalizar(v), qh.validOptions(v)]);
}
const silencioQuiet = [];
for (let i = 0; i < 400; i++) {
  const settings = ale() < 0.6 ? { enabled: talvez(0.7), start: talvez(0.85) ? hhmm() : horaMutada(), end: talvez(0.85) ? hhmm() : horaMutada() } : escolha([null, 'x', 123, {}, { enabled: 1, start: '23:00', end: '07:00' }, { start: '23:00', end: '07:00' }]);
  const d = new Date(2026, 11, inteiro(20, 26), inteiro(0, 23), inteiro(0, 59));
  const enc = Number.isFinite(d.getTime()) ? { h: d.getHours(), m: d.getMinutes() } : null;
  let saida;
  try { saida = qh.isQuiet(settings, d); } catch { jsFalhas++; continue; }
  silencioQuiet.push({ settings: normalizar(settings), date: enc, saida });
}
const silencioSilences = [];
for (let i = 0; i < 300; i++) {
  const settings = { enabled: talvez(0.7), start: hhmm(), end: hhmm() };
  const types = ale() < 0.5 ? (talvez(0.5) ? ['shiny'] : Array.from({ length: inteiro(0, 4) }, () => escolha(['shiny', 'x', 'problem', 'drop', null]))) : escolha(['shiny', 'x', null, 123, []]);
  const d = new Date(2026, 11, 24, inteiro(0, 23), inteiro(0, 59));
  let saida;
  try { saida = qh.silences(settings, types, d); } catch { jsFalhas++; continue; }
  silencioSilences.push({ settings: normalizar(settings), types: normalizar(types), date: { h: d.getHours(), m: d.getMinutes() }, saida });
}
const silencioOuting = [];
for (let i = 0; i < 200; i++) {
  const p = escolha([true, false, 1, null, 'sim', {}]);
  const t = escolha(['Título', '', 'A', 'ç', 5, null]);
  const x = escolha(['Texto', '', '💎', null, 1.5]);
  silencioOuting.push([normalizar(p), normalizar(t), normalizar(x), normalizar(qh.outing(p, t, x))]);
}

// --- perfis ---
const perfisValid = [];
for (let i = 0; i < 300; i++) {
  const id = ale() < 0.5 ? escolha(['Equilibrado', 'Economia', 'Máximo', 'Noite', 'Jogando']) : escolha(['Outro', 'equilibrado', 'Equilibrado ', null, 1, true, {}, '', 'MÁXIMO']);
  perfisValid.push([normalizar(id), pp.valid(id)]);
}
const perfisActive = [];
const PRESETS = { 'Equilibrado': [false, false, false, true], 'Economia': [true, true, false, true], 'Máximo': [false, false, false, false], 'Noite': [true, true, true, true], 'Jogando': [true, false, false, false] };
// Config alinhada ao preset (ativo de verdade) + variante com um booleano trocado (nulo).
const configDoPreset = (id, corrompe) => {
  const v = PRESETS[id].slice();
  if (corrompe) v[inteiro(0, 3)] = !v[inteiro(0, 3)];
  return { lightMode: v[0], economy: v[1], keepAwake: v[2], memory: { enabled: v[3] }, performanceProfile: id };
};
const monta = c => {
  let out, erro = null;
  try { out = pp.active(c); } catch (e2) { erro = e2.constructor.name; out = null; }
  perfisActive.push({ config: normalizar(c), saida: normalizar(out), erro });
};
for (const id of Object.keys(PRESETS)) for (const corrompe of [false, false, false, false, true]) monta(configDoPreset(id, corrompe));
for (let i = 0; i < 300; i++) {
  const c = ale() < 0.5 ? { lightMode: talvez(0.5), economy: talvez(0.5), keepAwake: talvez(0.5), memory: { enabled: talvez(0.5) }, performanceProfile: escolha(['Equilibrado', 'Economia', 'Máximo', 'Noite', 'Jogando', 'Outro', null]) } : escolha([null, {}, { lightMode: false }, { memory: {} }, { memory: { enabled: true } }, 1, 'x', [], { lightMode: 1, economy: false, keepAwake: 0, memory: { enabled: 'x' }, performanceProfile: 'Noite' }]);
  let out, erro = null;
  try { out = pp.active(c); } catch (e) { erro = e.constructor.name; out = null; }
  perfisActive.push({ config: normalizar(c), saida: normalizar(out), erro });
}
// apply/describe/snapshot/restore: a mutação de verdade (o pânico da pré-revisão estava aqui).
const CONFIGS_PP = () => ale() < 0.5 ? configDoPreset(escolha(Object.keys(PRESETS)), talvez(0.2))
  : escolha([null, {}, { lightMode: true }, { memory: {}, performanceProfile: 'Noite' },
    { memory: 5, performanceProfile: 'Noite' }, { memory: 'x', performanceProfile: 'Máximo' },
    { memory: true, performanceProfile: 'Economia' }, { memory: [], performanceProfile: 'Equilibrado' },
    1, 'x', [], { lightMode: false, economy: true, keepAwake: false, memory: { enabled: true }, performanceProfile: 'Jogando' }]);
const perfisApply = [];
for (let i = 0; i < 220; i++) {
  const c = CONFIGS_PP();
  const id = escolha(['Equilibrado', 'Economia', 'Máximo', 'Noite', 'Jogando', 'Outro', null, 1]);
  const c2 = JSON.parse(JSON.stringify(c === undefined ? null : c));
  let ret = null, depois = null, erro = null, erroMsg = null;
  try { ret = pp.apply(c2, id); depois = JSON.parse(JSON.stringify(c2)); } catch (e) { erro = e.constructor.name; erroMsg = e.message; }
  perfisApply.push({ config: normalizar(c), id: normalizar(id), retorno: normalizar(ret), configDepois: erro ? null : depois, erro, erroMsg });
}
const perfisDescribe = [];
const perfisSnapshot = [];
for (let i = 0; i < 120; i++) {
  const c = CONFIGS_PP();
  let out = null, erro = null;
  try { out = pp.describe(c); } catch (e) { erro = e.constructor.name; }
  perfisDescribe.push({ config: normalizar(c), saida: normalizar(out), erro });
  let out2 = null, erro2 = null;
  try { out2 = pp.snapshot(c); } catch (e) { erro2 = e.constructor.name; }
  perfisSnapshot.push({ config: normalizar(c), saida: normalizar(out2), erro: erro2 });
}
const perfisRestore = [];
for (let i = 0; i < 120; i++) {
  const c = CONFIGS_PP();
  const snap = escolha([
    { values: [true, false, true, false], id: 'Jogando' },
    { values: [false, false, false, true], id: 'Equilibrado' },
    { values: [1, 'x', true, false], id: 'Noite' },
    { values: [null, null, null, null], id: null },
    { values: [true, true, true, true] },
    null
  ]);
  const c2 = JSON.parse(JSON.stringify(c === undefined ? null : c));
  let erro = null, erroMsg = null;
  try { pp.restore(c2, snap); } catch (e) { erro = e.constructor.name; erroMsg = e.message; }
  perfisRestore.push({ config: normalizar(c), snapshot: normalizar(snap), configDepois: erro ? null : normalizar(c2), erro, erroMsg });
}

// --- economia ---
const economiaNorm = [];
for (let i = 0; i < 200; i++) { const v = escolha([true, false, 1, 0, 'true', '', null, {}, [], '1', 'false']); economiaNorm.push([normalizar(v), normalize(v)]); }
const economiaHide = [];
for (let i = 0; i < 400; i++) {
  const enabled = escolha([true, false, 1, 'sim', null, '']);
  const visible = talvez(0.5), minimized = talvez(0.4);
  economiaHide.push([normalizar(enabled), visible, minimized, shouldHide(enabled, { isVisible: () => visible, isMinimized: () => minimized })]);
}
const economiaApply = [];
for (let i = 0; i < 100; i++) { const p = talvez(0.5), h2 = talvez(0.4); let got = null; apply({ setVisible: v => { got = v; } }, p, h2); economiaApply.push([p, h2, got]); }

// --- relógio ---
const relogioCasos = [];
const BRT = 3 * 3600000;
const tente = fn => { try { return { ok: fn() }; } catch (e) { return { erro: e.constructor.name }; } };
for (let i = 0; i < 500; i++) {
  const x = ale();
  const ms = x < 0.5 ? inteiro(0, 4e12) : x < 0.7 ? inteiro(-8.64e15 + 2, -1) : x < 0.9 ? escolha([0, 1, -1, BRT, BRT - 1, 18 * 3600000, 18 * 3600000 - 1, 8.64e15 - 1, 8.64e15, 8.64e15 + 1, -8.64e15 + 1, -8.64e15 - 1, 8.64e15 + 18 * 3600000, 8.64e15 + 18 * 3600000 - 1, 8.64e15 + 18 * 3600000 + 1]) : inteiro(-1e12, 1e12);
  relogioCasos.push({ ms, day: tente(() => clock.dayKey(ms)), hour: normalizar(clock.hourOf(ms)), torre: tente(() => clock.torreDayKey(ms)), reset: normalizar(clock.nextTorreReset(ms)) });
}
const pasta = path.join(__dirname, 'fixtures');
fs.mkdirSync(pasta, { recursive: true });
const dados = { seed: SEED, jsFalhas, agendaValid, agendaInside, decisao, silencioValid, silencioQuiet, silencioSilences, silencioOuting, perfisValid, perfisActive, perfisApply, perfisDescribe, perfisSnapshot, perfisRestore, economiaNorm, economiaHide, economiaApply, relogio: relogioCasos };
const texto = '{\n' + Object.entries(dados).map(([k, v]) => JSON.stringify(k) + ':' + (Array.isArray(v) ? '[\n' + v.map(v => JSON.stringify(v)).join(',\n') + '\n]' : JSON.stringify(v))).join(',\n') + '\n}\n';
fs.writeFileSync(path.join(pasta, 'diferencial2_util.json'), texto);
console.log(Object.entries(dados).map(([k, v]) => k + '=' + (Array.isArray(v) ? v.length : 1)).join(' ') + ' jsFalhas=' + jsFalhas + ' (' + Buffer.byteLength(texto) + ' bytes)');