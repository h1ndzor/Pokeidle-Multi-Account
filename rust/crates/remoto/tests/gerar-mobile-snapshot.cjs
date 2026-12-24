// Gera tests/fixtures/mobile_snapshot.json rodando o JS original (src/mobile-snapshot.js).
// Entradas sintéticas (contas, leituras e avisos inventados). O `silences` de src/quiet-hours.js
// roda de verdade (fuso fixo) e cada chamada fica gravada: no Rust ele entra por trait.
'use strict';
process.env.TZ = 'America/Sao_Paulo';
const fs = require('node:fs');
const path = require('node:path');
const qh = require('../../../../src/quiet-hours');

let calls = null, version = 0;
const realSilences = qh.silences;
qh.silences = (settings, type, date) => {
  const r = realSilences(settings, type, date);
  const key = version + '|' + type + '|' + date.getTime();
  if (calls && Object.hasOwn(calls, key) && calls[key] !== r) throw new Error('chamada ambígua ' + key);
  if (calls) calls[key] = r;
  return r;
};
const { buildMobileSnapshot, createMobileEvents } = require('../../../../src/mobile-snapshot');

const AS_OF = 1_800_000_000_000; // 2027-01-15, 05:20 em São Paulo
const ABSENT = '__ausente__';
const strip = v => {
  if (Array.isArray(v)) return v.map(strip);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== ABSENT).map(([k, x]) => [k, strip(x)]));
  return v;
};
const clone = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));

// ---- pedaços ----
const team = [{ slot: 2, speciesId: 25, level: 30, hp: 1, maxHp: 3, active: false }, { slot: 1, speciesId: 1, level: 5, hp: 1, maxHp: 200, active: true },
  { slot: 3, speciesId: 1025, level: 0, hp: 0, maxHp: 10 }, { slot: 4, speciesId: 6, level: 100, hp: 3, maxHp: 3 }];
const teams = [team, [], ABSENT, null, 'x', Array.from({ length: 7 }, (_, i) => ({ slot: i })), [{ slot: 1 }, { slot: 1 }], [{ slot: 7 }], [{ slot: -1 }], [{ slot: 1.5 }], [null],
  [{ slot: 0, active: true }, { slot: 1, active: true }], [{ slot: 0, speciesId: 0 }, { slot: 1, speciesId: 1026 }, { slot: 2, speciesId: 1.5 }, { slot: 3, speciesId: 99999 }],
  [{ slot: 0, hp: 5, maxHp: 4 }, { slot: 1, hp: 1, maxHp: 0 }, { slot: 2, hp: -1, maxHp: 3 }, { slot: 3, hp: 2, maxHp: 3 }, { slot: 4, hp: 1, maxHp: 8 }],
  [{ slot: 6, speciesId: 151, active: true }, { slot: 0, speciesId: 150, active: 'true' }], [{ slot: '1' }], [{ slot: 0 }, 5]];
const drops = [{ bossTokens: 1, fragChave: 2, x: 5 }, {}, ABSENT, null, { bossTokens: -1, fragShiny: 1.5 }, { bossTokens: 2 ** 52, fragChave: 2 ** 52 },
  { bossTokens: 2 ** 52, fragChave: 2 ** 52 - 1 }, Object.fromEntries(['bossTokens', 'fragChave', 'fragShiny', 'fragBicicleta', 'ossoSacrificio', 'fragMega', 'fragMegaShiny',
    'tmPeca', 'tmPecaAoe', 'ticketMistico', 'ticketSafari', 'fragOvoShiny'].map((k, i) => [k, i])), [1, 2], 'drops'];
const session = d => ({ ms: 90000, kills: 5, shinies: 1, captures: 2, seen: 3, drops: d });
const sessions = [session(drops[0]), ABSENT, null, 0, 'texto', { ms: 30000 }, { ms: 89999, kills: -1, shinies: 1.5, captures: 'x' }, { ms: 'x' }, { ms: 2 ** 53 },
  ...drops.slice(1).map(session)];
const reading = (over = {}) => ({ stateAt: AS_OF - 500, session: session(drops[0]), team, floor: 12, goal: 50, ...over });
const readings = [reading(), ABSENT, null, 0, 5, {}, { session: null }, reading({ stateAt: ABSENT }), reading({ stateAt: 0 }), reading({ stateAt: AS_OF }), reading({ stateAt: AS_OF + 1 }),
  reading({ stateAt: AS_OF - 60000 }), reading({ stateAt: AS_OF - 59999 }), reading({ stateAt: 1.5 }), reading({ floor: 0, goal: -1 }), reading({ floor: 1.5, goal: '50' }),
  ...sessions.map(s => reading({ session: s })), ...teams.map(t => reading({ team: t }))];
const sample = (over = {}) => ({ frameAt: AS_OF - 1000, place: 'hunt', online: true, slug: 'rota-12', problem: null, ...over });
const samples = [sample(), ABSENT, null, 0, 5, 'x', {}, sample({ place: 'torre' }), sample({ place: 'login' }), sample({ place: 'novo' }), sample({ place: 1 }), sample({ online: false }),
  sample({ online: 'true' }), sample({ frameAt: ABSENT }), sample({ frameAt: 0 }), sample({ frameAt: AS_OF }), sample({ frameAt: AS_OF + 1 }), sample({ frameAt: AS_OF - 60000 }),
  sample({ frameAt: AS_OF - 59999 }), sample({ frameAt: 1.5 }), sample({ frameAt: -1 }), sample({ frameAt: '1' }), sample({ frameAt: 2 ** 53 }),
  ...['offline', 'taken', 'login', 'alert', 'stuck', 'semAbates', 'x', 3].map(p => sample({ problem: p })),
  ...['rota-1', 'rota-999', 'rota-1000', 'rota-0', 'rota-01', 'Rota-1', 'rota-1 ', 5, ABSENT].map(s => sample({ slug: s })), sample({ place: 'torre', slug: 'rota-3' })];
const probes = [100, ABSENT, 0, 59999, 60000, AS_OF + 1, -1, 1.5, '1', null, AS_OF];
const problems = [ABSENT, { kind: 'offline' }, { kind: 'taken' }, { kind: 'login' }, { kind: 'x' }, null, 'offline'];
const dailies = [ABSENT, { vote: 'pendente', passe: 'fora', torre: 'sem-tokens' }, { vote: 'x', passe: 'feito', torre: 'fechada' }, { vote: 'feito', passe: 1, torre: 'andamento' }, 5, null];
const estoques = [ABSENT, { grupos: { bolas: { disponivel: true, ativo: true, duracaoMs: 1000, aviso: 'baixo' }, pocoes: { disponivel: false }, revives: { disponivel: true, ativo: 'sim', duracaoMs: -1, aviso: 'x' } } },
  { grupos: {} }, { grupos: { bolas: { disponivel: 'true' } } }, null, { grupos: { pocoes: { disponivel: true } } }, { grupos: { revives: { disponivel: true, ativo: false, duracaoMs: 1.5, aviso: 'zerado' } } }];
const summaries = [{ minutes: 10, xpH: 1000, goldH: 5, kills: 3, shinies: 0, drops: 2 }, ABSENT, null, [], 5, { xpH: 1.5, goldH: -1, minutes: '1' }, { xpH: 2 ** 53, kills: 2 ** 53 - 1 }, {}];
const views = ['current', 'absent', 'other', ABSENT, null, 1];
const games = (g = {}) => ({ autoHuntSnapshot: sample(), probeAge: 100, mobileReading: reading(), summary: summaries[0], ...g });
const account = (over = {}) => ({ view: 'current', game: games(), problem: ABSENT, daily: dailies[1], estoque: estoques[1], ...over });

const QUIET = { enabled: true, start: '22:00', end: '07:00' };
const cfg = (over = {}) => ({ accountCount: 4, enabled: [true, true, true, true], accountAlerts: { remote: [true, true, true, true] },
  remote: { types: { shiny: true, drop: true, quedas: true, estoque: true } }, quietHours: { enabled: false }, privateAlerts: false, ...over });
const configs = [cfg(), cfg({ accountCount: 2 }), cfg({ accountCount: '4' }), cfg({ accountCount: 4.5 }), cfg({ accountCount: ABSENT }), cfg({ accountCount: 0 }),
  cfg({ enabled: { 0: true, 2: true } }), cfg({ enabled: [true, 'true', false, true] }), cfg({ enabled: ABSENT }), cfg({ enabled: 'true' }), cfg({ remote: ABSENT }), cfg({ remote: null }),
  cfg({ remote: { types: { shiny: false, drop: true } } }), cfg({ remote: {} }), cfg({ accountAlerts: { remote: [false, true] } }), cfg({ accountAlerts: { remote: { 1: true } } }),
  cfg({ accountAlerts: ABSENT }), cfg({ privateAlerts: true }), cfg({ privateAlerts: ABSENT }), cfg({ privateAlerts: 0 }), cfg({ quietHours: QUIET }), ABSENT, null, 5, [],
  cfg({ accountCount: 6, enabled: [true, true, true, true, true, true] })];
const ev = (at, id, type) => ({ at, id, type });
const rowsList = [
  [ev(AS_OF - 10, 1, 'shiny'), ev(AS_OF + 1, 1, 'shiny'), ev(AS_OF - 20, null, null), ev(AS_OF - 30, null, 'shiny'), ev(1.5, 1, 'shiny'), ev(AS_OF - 31, 5, 'shiny'),
    ev(AS_OF - 32, 0, 'drop'), ev(AS_OF - 33, 2, 'lenta'), null, 5, 'x', ev(AS_OF - 40, 2, 'drop'), ev(AS_OF - 41, 3, 'estoque'), ev(AS_OF - 42, 4, 'quedas'),
    ev(AS_OF - 43, '1', 'shiny'), ev(AS_OF - 44, 1.5, 'shiny'), ev(AS_OF - 45, 1, ABSENT), { at: AS_OF - 46, id: 1 }, { at: AS_OF - 47 }, [], ev(AS_OF - 48, 1, 'shiny')],
  Array.from({ length: 30 }, (_, i) => ev(AS_OF - i, i % 2 ? null : 1, i % 2 ? null : 'drop')), ABSENT, 'naoLista', [], [ev(AS_OF - 7_200_000 * 3, 1, 'quedas'), ev(AS_OF - 5, 1, 'shiny')]];

// ---- montagem da entrada JS ----
function input(desc) {
  const d = strip(desc);
  const accs = d.accounts ?? [];
  const gameStates = new Map();
  accs.forEach((a, i) => {
    if (!a || !a.game) return;
    const g = {};
    for (const k of ['autoHuntSnapshot', 'probeAge', 'mobileReading', 'summary']) if (Object.hasOwn(a.game, k)) g[k] = () => clone(a.game[k]);
    gameStates.set(i, g);
  });
  return {
    enabled: d.enabled, locked: d.locked, config: clone(d.config),
    now: Object.hasOwn(d, 'now') ? () => d.now : undefined,
    viewState: (i, game) => accs[i]?.view,
    gameStates,
    monitor: { problemOf: i => clone(accs[i]?.problem) },
    dailyOf: i => clone(accs[i]?.daily),
    estoque: i => clone(accs[i]?.estoque),
    events: Object.hasOwn(d, 'events') ? { read: () => clone(d.events) } : undefined
  };
}
const base = () => ({ enabled: true, locked: false, now: AS_OF, config: cfg(), accounts: [account(), account(), account(), account()], events: rowsList[0] });
const cases = [];
function add(desc) {
  calls = {};
  const out = buildMobileSnapshot(input(desc));
  cases.push({ input: strip(desc), silences: calls, output: out });
  calls = null;
}
add(base());
for (const v of [false, 'true', ABSENT, 1]) add({ ...base(), enabled: v });
for (const v of [true, ABSENT, 0, null]) add({ ...base(), locked: v });
for (const v of [ABSENT, -1, 1.5, '1', 0, 2 ** 53, 2 ** 53 - 1]) add({ ...base(), now: v });
for (const c of configs) add({ ...base(), config: c });
for (const r of rowsList) add({ ...base(), events: r });
add({ ...base(), config: cfg({ quietHours: QUIET }), now: AS_OF, events: [ev(AS_OF - 1000, 1, 'shiny'), ev(AS_OF - 1001, 1, 'drop')] });
add({ ...base(), config: cfg({ quietHours: QUIET }), now: AS_OF + 3 * 3_600_000, events: [ev(AS_OF - 1000, 1, 'shiny'), ev(AS_OF - 1001, 1, 'drop')] });
for (const v of views) add({ ...base(), accounts: [account({ view: v })] });
const one = over => add({ ...base(), accounts: [account(over), account({ view: 'absent' })] });
for (const s of samples) one({ game: games({ autoHuntSnapshot: s }) });
for (const p of probes) one({ game: games({ probeAge: p }) });
for (const r of readings) one({ game: games({ mobileReading: r }) });
for (const r of readings.slice(0, 12)) one({ game: games({ mobileReading: r, autoHuntSnapshot: sample({ place: 'torre' }) }) });
for (const s of summaries) one({ game: games({ summary: s }) });
for (const s of summaries) one({ game: games({ summary: s, mobileReading: ABSENT }) });
for (const p of problems) one({ problem: p });
for (const d of dailies) one({ daily: d });
for (const e of estoques) one({ estoque: e });
one({ game: ABSENT });
one({ game: {} });

// combinações sorteadas com semente fixa
let seed = 0x5eed;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x80000000; };
const pickOf = a => a[Math.floor(rnd() * a.length)];
for (let n = 0; n < 400; n++) {
  const accs = Array.from({ length: 4 }, () => account({
    view: rnd() < 0.8 ? 'current' : pickOf(views),
    game: rnd() < 0.05 ? ABSENT : games({ autoHuntSnapshot: rnd() < 0.5 ? sample() : pickOf(samples), probeAge: rnd() < 0.6 ? 100 : pickOf(probes),
      mobileReading: rnd() < 0.3 ? reading() : pickOf(readings), summary: pickOf(summaries) }),
    problem: rnd() < 0.7 ? ABSENT : pickOf(problems), daily: pickOf(dailies), estoque: pickOf(estoques)
  }));
  add({ ...base(), config: rnd() < 0.5 ? cfg() : pickOf(configs), accounts: accs, events: pickOf(rowsList), now: rnd() < 0.9 ? AS_OF : pickOf([AS_OF + 3 * 3_600_000, AS_OF + 1, 0]) });
}

// ---- createMobileEvents ----
function events(script) {
  calls = {};
  version = 0;
  let config = cfg(), now = AS_OF;
  const buf = createMobileEvents({ config: () => clone(config), now: () => now });
  const log = [];
  for (const step of script) {
    const s = strip(step);
    switch (s.op) {
      case 'config': config = s.value; version++; break;
      case 'now': now = s.value; break;
      case 'start': buf.start(s.types); break;
      case 'stop': buf.stop(); break;
      case 'push': buf.push(s.event); break;
      case 'read': log.push(buf.read(s.asOf)); break;
      case 'snapshot': log.push(buildMobileSnapshot({ enabled: true, locked: false, now: () => now, config: clone(config), events: buf,
        viewState: () => 'absent', gameStates: new Map() })); break;
      default: throw new Error(s.op);
    }
  }
  const out = { script: strip(script), silences: calls, log };
  calls = null;
  version = 0;
  return out;
}
const T0 = AS_OF - 100_000;
const push = (at, account, type, extra = {}) => ({ op: 'push', event: { at, account, type, ...extra } });
const scripts = [
  [{ op: 'now', value: T0 }, { op: 'start', types: ['shiny', 'drop', 'lenta', 'quedas'] }, { op: 'now', value: AS_OF }, push(T0, 0, 'shiny'), push(T0 + 1, 1, 'drop'),
    push(T0 - 1, 0, 'shiny'), push(AS_OF + 1, 0, 'shiny'), push(T0 + 2, 0, 'lenta'), push(T0 + 3, 0, 'estoque'), push(T0 + 4, 0, 'shiny', { localOnly: true }),
    push(T0 + 5, 0, 'shiny', { silenced: 1 }), push(T0 + 6, 0, 'shiny', { silenced: 0 }), push(T0 + 7, 4, 'shiny'), push(T0 + 8, '0', 'shiny'), push(T0 + 9, 1.5, 'shiny'),
    push(1.5, 0, 'shiny'), { op: 'push', event: null }, { op: 'push', event: 5 }, { op: 'read', asOf: AS_OF }, { op: 'read', asOf: T0 + 1 }, { op: 'read', asOf: T0 - 1 },
    { op: 'read', asOf: 1.5 }, { op: 'snapshot' }, { op: 'config', value: cfg({ privateAlerts: true }) }, { op: 'read', asOf: AS_OF },
    { op: 'config', value: cfg({ privateAlerts: false }) }, { op: 'read', asOf: AS_OF }, { op: 'config', value: cfg({ accountAlerts: { remote: [false, true] } }) },
    { op: 'read', asOf: AS_OF }, { op: 'config', value: cfg({ remote: { types: { shiny: true } } }) }, { op: 'read', asOf: AS_OF }, { op: 'snapshot' },
    { op: 'stop' }, { op: 'read', asOf: AS_OF }, push(AS_OF, 0, 'shiny')],
  // privacidade marcada na entrada vale mesmo depois de desligar
  [{ op: 'config', value: cfg({ privateAlerts: ABSENT }) }, { op: 'start', types: ['shiny'] }, push(AS_OF, 0, 'shiny'), { op: 'config', value: cfg() }, push(AS_OF, 1, 'shiny'),
    { op: 'read', asOf: AS_OF }, { op: 'snapshot' }],
  // relógio que volta para trás para tudo
  [{ op: 'start', types: ['shiny'] }, push(AS_OF, 0, 'shiny'), { op: 'now', value: AS_OF - 1 }, push(AS_OF - 1, 0, 'shiny'), { op: 'now', value: AS_OF }, { op: 'read', asOf: AS_OF },
    push(AS_OF, 0, 'shiny'), { op: 'read', asOf: AS_OF }],
  [{ op: 'start', types: ['shiny'] }, { op: 'now', value: 1.5 }, push(AS_OF, 0, 'shiny'), { op: 'read', asOf: AS_OF }],
  [{ op: 'now', value: -1 }, { op: 'start', types: ['shiny'] }, { op: 'now', value: AS_OF }, push(AS_OF, 0, 'shiny'), { op: 'read', asOf: AS_OF }],
  [{ op: 'start', types: 'shiny' }, push(AS_OF, 0, 'shiny'), { op: 'read', asOf: AS_OF }, { op: 'start', types: [] }, push(AS_OF, 0, 'shiny'), { op: 'read', asOf: AS_OF }],
  // mais de 20: some o mais antigo
  [{ op: 'now', value: T0 }, { op: 'start', types: ['drop'] }, { op: 'now', value: AS_OF }, ...Array.from({ length: 25 }, (_, i) => push(T0 + i, i % 4, 'drop')),
    { op: 'read', asOf: AS_OF }, { op: 'read', asOf: T0 + 10 }, { op: 'snapshot' }],
  // "Não incomodar": silencia no horário do aviso ou no da leitura; shiny passa
  [{ op: 'config', value: cfg({ quietHours: QUIET }) }, { op: 'now', value: AS_OF - 3_600_000 * 6 }, { op: 'start', types: ['shiny', 'drop', 'quedas'] },
    push(AS_OF - 3_600_000 * 6, 0, 'drop'), push(AS_OF - 3_600_000 * 6, 0, 'shiny'), { op: 'now', value: AS_OF }, push(AS_OF - 3_600_000, 1, 'quedas'), push(AS_OF, 2, 'shiny'),
    { op: 'read', asOf: AS_OF }, { op: 'now', value: AS_OF + 3_600_000 * 3 }, push(AS_OF + 3_600_000 * 3, 3, 'drop'), { op: 'read', asOf: AS_OF + 3_600_000 * 3 },
    { op: 'config', value: cfg() }, { op: 'read', asOf: AS_OF + 3_600_000 * 3 }, { op: 'snapshot' }]
];
const eventCases = scripts.map(events);

const out = { asOf: AS_OF, cases, events: eventCases };
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures', 'mobile_snapshot.json'), JSON.stringify(out) + '\n');
console.log(cases.length + ' entradas, ' + eventCases.length + ' roteiros de avisos');
