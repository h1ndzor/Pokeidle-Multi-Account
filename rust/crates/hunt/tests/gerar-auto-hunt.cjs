'use strict';
// Gera tests/fixtures/hunt_auto_hunt.json rodando o JS original. Entradas sintéticas.
const fs = require('node:fs');
const path = require('node:path');
const { decide, validSlug, validPrefs, history, FRESH } = require('../../../../src/auto-hunt');

const t = 300000;
const safe = (agora, extra = {}) => ({
  enabled: true, active: true, inSchedule: true, online: true, place: 'centro',
  slug: 'rota-1', xp: 0, ready: true, supplies: true, access: true, clear: true,
  frameAt: agora, readAt: agora, placeFor: agora, ...extra
});
const sem = (s, ...chaves) => {
  const o = { ...s };
  for (const c of chaves) delete o[c];
  return o;
};
const memPronta = (s, extra = {}) => ({
  attempts: [], used: false, failed: false, since: 0,
  readAt: s.readAt - 1000, frameAt: s.frameAt - 1000, xp: s.xp, slug: s.slug, ...extra
});
const sw = (agora, extra = {}) => safe(agora, {
  place: 'hunt', switchEnabled: true, connection: {}, welcomed: true,
  document: {}, shortcut: true, ...extra
});

const casos = [];
function add(s, agora, destination) {
  const entradaS = s === undefined ? null : s;
  const dest = destination === undefined ? null : destination;
  try {
    casos.push({ s: entradaS, agora, destination: dest, saida: decide(s, agora, destination) });
  } catch (e) {
    casos.push({ s: entradaS, agora, destination: dest, erro: e.name });
  }
}

// --- entradas não objeto e base ---
for (const s of [null, undefined, 'x', 5, true, false, [], {}]) add(s, t);
add(safe(t), t);
add(safe(t), t + 1);
add(safe(t, { place: 'centro' }), t);

// --- enabled / suspended / failed / locked ---
for (const v of [false, null, 0, '', undefined, 1, 'true', true]) {
  add(safe(t, { enabled: v }), t);
}
for (const v of [true, 1, 'true', false, null, 0]) add(safe(t, { suspended: v }), t);
for (const v of [true, 1, 'x', '', false, null]) {
  add(safe(t, { failed: v }), t);
  add(safe(t, { memory: { failed: v } }), t);
}
add(safe(t, { failed: true, memory: { failed: false, attempts: [t - 1000] } }), t);
add(safe(t, { suspended: true, memory: { failed: true, attempts: [t - 1000], used: true } }), t);
add(safe(t, { enabled: false, suspended: true, memory: { failed: true, attempts: [t - 1000], used: true } }), t);
for (const v of [true, 1, 'sim', {}, [], -1, false, 0, '', null]) add(safe(t, { locked: v }), t);

// --- active / inSchedule / expanded / online / frameAt / readAt ---
for (const v of [false, 0, '', null, true, 1, 'sim', {}, []]) add(safe(t, { active: v }), t);
for (const v of [false, 0, '', null, true, 1, 'sim']) add(safe(t, { inSchedule: v }), t);
for (const v of [true, 1, 'sim', {}, [], -1, false, 0, '', null]) add(safe(t, { expanded: v }), t);
for (const v of [false, 0, '', null, true, 1, 'false', 'x']) add(safe(t, { online: v }), t);
for (const frameAt of [t, t - 1, t - 59999, t - 60000, t + 1, t + 0.5, null, 'x', undefined, true, {}, []]) {
  add(safe(t, { frameAt }), t);
}
for (const readAt of [t, t - 1, t - 59999, t - 60000, t + 1, t + 0.5, null, 'x', undefined, true, {}, []]) {
  add(safe(t, { readAt }), t);
}

// --- place / torre / outras atividades / ocupado ---
for (const place of ['centro', 'hunt', 'torre', 'outro', null, 1, {}, [], undefined]) add(safe(t, { place }), t);
for (const chave of ['tower', 'towerPending', 'arena', 'safari', 'mystic', 'home', 'busy', 'manual', 'modal']) {
  for (const v of [true, 1, 'sim', {}, [], -1, false, 0, '', null]) add(safe(t, { [chave]: v }), t);
}
for (const problem of [true, 1, 'x', 'stuck', 'STUCK', 'stuck ', '', null, 0, false, {}, []]) {
  add(safe(t, { problem }), t);
  add(sw(t, { problem }), t, 'rota-2');
}

// --- slug ---
const slugs = ['a', 'A', 'a_1-b', 'a'.repeat(40), 'a'.repeat(41), '-a', '_a', 'a b', 'a\n', '', null, 1, {}, [], 'Á', 'rota-1', '0-9', 'A_1-' + 'a'.repeat(36)];
for (const slug of slugs) {
  add(safe(t, { slug }), t);
  add(safe(t, { slug, memory: memPronta({ ...safe(t), slug }) }), t);
}

// --- memória: usada, tentativas e formas estranhas ---
for (const v of [true, 1, 'sim', {}, [], -1, false, 0, '', null]) {
  add(safe(t, { memory: { used: v, attempts: [] } }), t);
}
for (const memory of ['x', 5, true, false, [], [1, 2], null, undefined]) {
  add(safe(t, { memory }), t);
}
const tentativas = [t - 3599999, t - 3600000, t + 1, 0, '0', '100', null, true, false, 'x', {}, 5, -1, t - 1.5];
add(safe(t, { memory: { attempts: tentativas } }), t);
add(safe(t, { memory: { attempts: [t - 1, t - 2] } }), t);
add(safe(t, { memory: { attempts: [t - 1, t - 2, t - 3] } }), t);
add(safe(t, { memory: { attempts: [t - 3600000, t - 7200000, t - 10800000] } }), t);
for (const attempts of ['x', 5, true, false, {}, 0, '']) {
  add(safe(t, { memory: { attempts } }), t);
}
for (const memory of [null, undefined]) add(safe(t, { memory }), t);

// --- xp ---
for (const xp of [0, 1, 42, 9007199254740991, -0]) {
  const s = safe(t, { xp });
  add(s, t);
  add({ ...s, memory: memPronta(s) }, t);
}
for (const xp of [null, -1, 0.5, '0', true, {}, [], 1e20, 9007199254740992, undefined]) {
  add(safe(t, { xp }), t);
}

// --- troca de hunt (switching) ---
for (const dest of ['rota-2', 'ROTA-2', 'rota-1', 'a', 'a'.repeat(41), '', 1, true, {}, [], null, undefined]) {
  add(sw(t), t, dest);
}
for (const v of [false, null, 0, '', 1, 'x', true]) add(sw(t, { switchEnabled: v }), t, 'rota-2');
for (const v of [false, null, 0, '', undefined, {}, 1, 'x', true]) add(sw(t, { connection: v }), t, 'rota-2');
for (const v of [false, 1, 'true', null, undefined, true]) add(sw(t, { welcomed: v }), t, 'rota-2');
for (const v of [false, null, 0, '', undefined, {}, 1, true]) add(sw(t, { document: v }), t, 'rota-2');
for (const v of [false, null, 0, '', 1, 'x', true]) add(sw(t, { shortcut: v }), t, 'rota-2');
add(sw(t, { place: 'centro' }), t, 'rota-2');
add(sw(t, { memory: { attempts: [], used: true } }), t, 'rota-2');
// controles: dois descartados ainda autorizam; três pausam
add(sw(t, { memory: { attempts: [0, 1] } }), t, 'rota-2');
add(sw(t, { memory: { attempts: [0, 1, 2] } }), t, 'rota-2');
// `now - t` lança TypeError no JS quando o objeto tem `toString` próprio não
// chamável (direto ou dentro de array); o Rust deve devolver erro, nunca agir.
add(sw(t, { memory: { attempts: [0, 1, { toString: 0 }] } }), t, 'rota-2');
add(sw(t, { memory: { attempts: [0, 1, [{ toString: null }]] } }), t, 'rota-2');
add(sw(t, { memory: { attempts: [0, 1, { toString: 'x' }] } }), t, 'rota-2');
// NaN comum (objeto sem `toString` próprio) continua descartado sem erro
add(sw(t, { memory: { attempts: [0, 1, {}] } }), t, 'rota-2');
add(sw(t, { memory: { attempts: [0, 1, { valueOf: 0 }] } }), t, 'rota-2');
add(sw(t, { memory: { attempts: [0, 1, 2] } }), t, null);
add(sw(t, { slug: 'ROTA-1' }), t, 'rota-1');
add(sw(t, { slug: 'ROTA-1' }), t, 'ROTA-1');
add(sw(t, { tower: true }), t, 'rota-2');
add(sw(t, { arena: true }), t, 'rota-2');
add(sw(t, { problem: 'stuck' }), t, 'rota-2');

// --- espera, carência e continuidade ---
const sPronto = safe(t);
add({ ...sPronto, memory: memPronta(sPronto) }, t);
add(sem(sPronto, 'memory'), t);
for (const placeFor of [0, 1, 299999, 300000, 300001, 0.5, -1, null, '300000', undefined, 1e20]) {
  const s = safe(t, { placeFor });
  add({ ...s, memory: memPronta(s, { since: 0, readAt: s.readAt - 1000, frameAt: s.frameAt - 1000 }) }, t);
}
for (const graceMs of [300000, 1, 0, -1, 1.5, '300000', null, undefined, true, 300000.5, 9007199254740991, 9007199254740992]) {
  const s = safe(t, { graceMs, placeFor: 1, enteredAt: 0 });
  add({ ...s, memory: memPronta(s) }, t);
  const s2 = safe(t, { graceMs });
  add({ ...s2, memory: memPronta(s2) }, t);
}
for (const enteredAt of [0, 1, -1, 300000, t, t + 1, '0', 'x', null, undefined, true, {}, [], { toString: 0 }, [{ toString: null }]]) {
  const s = safe(t, { enteredAt });
  add({ ...s, memory: memPronta(s) }, t);
}
// `entered` também é coagido em `prev.since >= entered`; com `prev.since`
// ausente o JS ainda converte `entered` antes de comparar.
{
  const s = safe(t, { enteredAt: { toString: 0 } });
  add({ ...s, memory: { ...memPronta(s), since: undefined } }, t);
}
const baseCont = safe(t);
const mCont = memPronta(baseCont);
for (const patch of [
  { readAt: baseCont.readAt - 60000, frameAt: baseCont.frameAt - 1000 },
  { readAt: baseCont.readAt - 59999, frameAt: baseCont.frameAt - 1000 },
  { readAt: baseCont.readAt + 1, frameAt: baseCont.frameAt - 1000 },
  { readAt: baseCont.readAt - 1000, frameAt: baseCont.frameAt - 60000 },
  { readAt: baseCont.readAt - 1000, frameAt: baseCont.frameAt - 59999 },
  { readAt: baseCont.readAt - 1000, frameAt: baseCont.frameAt + 1 },
  { xp: 1, slug: 'rota-1' },
  { xp: '0' },
  { xp: null },
  { slug: 'outra' },
  { slug: null },
  { since: 0 },
  { since: 1 },
  { since: -1 },
  { since: -1000 },
  { since: '0' },
  { since: 'x' },
  { since: null },
  { since: undefined },
  { since: { toString: 0 } },
  { since: [{ toString: null }] },
  { since: {} },
  { since: { valueOf: 0 } },
  { readAt: 'x' },
  { frameAt: null },
  { attempts: undefined }
]) {
  add({ ...baseCont, memory: { ...mCont, ...patch } }, t);
}

// --- prontidão (equipe, itens, janelas, acesso) ---
add({ ...baseCont, memory: mCont, shortcut: true }, t);
add({ ...baseCont, memory: mCont, shortcut: true, ready: false, supplies: false, access: false, clear: false }, t);
for (const chave of ['ready', 'supplies', 'access', 'clear']) {
  for (const v of [false, null, 0, '', 1, 'true', undefined]) {
    add({ ...baseCont, memory: mCont, [chave]: v }, t);
  }
}
for (const v of [false, null, 0, '', 1, 'true', undefined]) {
  add({ ...baseCont, memory: mCont, shortcut: v, ready: false }, t);
}
add({ ...baseCont, memory: mCont, ready: false, weapons: false }, t);
// aguardando tem prioridade sobre a pausa de prontidão
{
  const s = safe(t, { placeFor: 1000, ready: false });
  add(s, t);
  add({ ...s, memory: memPronta(s, { since: 0 }) }, t);
}
// agir grava used e tenta; used depois cancela
{
  const s = safe(t);
  const m = memPronta(s);
  add({ ...s, memory: { ...m, attempts: [t - 10, t - 20] } }, t);
}

// --- roteiros com memória encadeada ---
const roteiros = [];
function roteiro(nome, passos) {
  let memoria;
  const saida = [];
  for (const passo of passos) {
    const s = { ...passo.s, memory: memoria };
    const dest = passo.destination === undefined ? null : passo.destination;
    let r;
    try {
      r = decide(s, passo.agora, passo.destination);
    } catch (e) {
      r = { erro: e.name };
    }
    saida.push({
      s: passo.s,
      agora: passo.agora,
      destination: dest,
      saida: r
    });
    if (r.error || r.erro) break;
    memoria = r.memory;
  }
  roteiros.push({ nome, passos: saida });
}

roteiro('cinco minutos no Centro e retorno', [
  ...[0, 30000, 60000, 90000, 120000, 150000, 180000, 210000, 240000, 270000, 300000].map(agora => ({
    s: safe(agora), agora
  })),
  { s: safe(300000), agora: 300000 },
  { s: safe(300001, { place: 'hunt' }), agora: 300001 },
  { s: safe(300002), agora: 300002 }
]);

roteiro('troca de hunt autorizada e tentativas', [
  { s: sw(0), agora: 0, destination: 'rota-2' },
  { s: sw(1000), agora: 1000, destination: 'rota-3' },
  { s: sw(2000), agora: 2000, destination: 'rota-4' },
  { s: safe(3000), agora: 3000 },
  { s: safe(3600020), agora: 3600020 }
]);

roteiro('falha persiste, pausa do celular e desligar reconhece', [
  { s: safe(0, { failed: true }), agora: 0 },
  { s: safe(1000, { suspended: true, failed: false }), agora: 1000 },
  { s: safe(2000, { suspended: false }), agora: 2000 },
  { s: safe(3000, { enabled: false }), agora: 3000 },
  { s: safe(4000), agora: 4000 },
  { s: safe(300000, { placeFor: 300000 }), agora: 300000 }
]);

roteiro('limite de três por hora some depois de uma hora', [
  { s: sw(0), agora: 0, destination: 'rota-2' },
  { s: sw(10), agora: 10, destination: 'rota-2' },
  { s: sw(20), agora: 20, destination: 'rota-2' },
  { s: safe(30), agora: 30 },
  { s: safe(3600021), agora: 3600021 },
  { s: safe(3600022), agora: 3600022 }
]);

roteiro('troca não autorizada preserva a memória e desligar zera falha', [
  { s: safe(0, { enabled: false, failed: true }), agora: 0 },
  { s: sw(10, { switchEnabled: false }), agora: 10, destination: 'rota-2' },
  { s: sw(20), agora: 20, destination: 'rota-2' },
  { s: sw(30), agora: 30, destination: 'rota-1' },
  { s: sw(40), agora: 40, destination: 'rota-2' }
]);

// --- validSlug / validPrefs ---
const slugsValid = [
  'a', 'A', '0', 'a'.repeat(40), 'A_1-' + 'a'.repeat(36), 'a-b_c', 'Z9-', 'a'.repeat(41),
  '-a', '_a', '', 'a b', 'a\n', 'a/b', 'a?b', '../x', 'https://x', 'Á', '😀', null, 1, {}, [], true,
  ' a', 'a ', 'a.b', 'a:b', 'a%b'
].map(v => ({ valor: v, esperado: validSlug(v) }));

const prefsValidas = [
  [true, false, true, false], [false, false, false, false], [true, true, true, true],
  [true, false, true], [true, false, true, false, true], [], [1, 0, 1, 0], [true, 'false', true, false],
  [true, null, true, false], 'true', null, {}, 4, true, false, [true, true, true, false]
].map(v => ({ valor: v === undefined ? null : v, esperado: validPrefs(v) }));

// --- history ---
const historicos = [];
const agoraHist = 5000000;
const histRows = [
  [], [1, 2, 3], [0], [], [agoraHist - 3600000], [agoraHist - 3599999],
  [agoraHist - 1000, agoraHist + 1000, 0], [1, 2, 3, 4], ['1'], [-1], [1.5],
  [9007199254740992], [9007199254740991], [true], [null], [{}], [[1]],
  null, {}, 'abcd', 5, true
];
for (const linhas of histRows) {
  historicos.push({ linhas, agora: agoraHist, esperado: history(linhas, agoraHist) });
}
for (const agora of [0, 1000, 1.5, -1, 3600000, 1e16]) {
  historicos.push({ linhas: [[0], [agora - 3600000], [agora + 1]], agora, esperado: history([[0], [agora - 3600000], [agora + 1]], agora) });
}
historicos.push({ linhas: undefined, agora: agoraHist, esperado: history(undefined, agoraHist) });
historicos.push({ linhas: null, agora: agoraHist, esperado: history(null, agoraHist) });
historicos.push({ linhas: { 0: [1, 2], 1: [0], 2: [], 3: [agoraHist - 1000] }, agora: agoraHist,
  esperado: history({ 0: [1, 2], 1: [0], 2: [], 3: [agoraHist - 1000] }, agoraHist) });
historicos.push({ linhas: [[1]], agora: agoraHist, esperado: history([[1]], agoraHist) });

const fixture = {
  constantes: { FRESH },
  casos, roteiros,
  validSlug: slugsValid, validPrefs: prefsValidas, history: historicos
};
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures', 'hunt_auto_hunt.json'), JSON.stringify(fixture) + '\n');
console.log(JSON.stringify({
  casos: casos.length, roteiros: roteiros.length,
  passos: roteiros.reduce((n, r) => n + r.passos.length, 0),
  validSlug: slugsValid.length, validPrefs: prefsValidas.length, history: historicos.length
}));
