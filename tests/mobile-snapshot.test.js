'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildMobileSnapshot: build, createMobileEvents } = require('../src/mobile-snapshot');
const { createGameState } = require('../src/game-watch');
const { PLACE_NAMES } = require('../src/monitor');
const { painelDe } = require('../src/estoque-monitor');
const four = require('./fixtures/mobile/four.json');
const empty = require('./fixtures/mobile/empty.json');
const locked = require('./fixtures/mobile/locked.json');
const privateFixture = require('./fixtures/mobile/private.json');
const t = four.asOf;

function setup() {
  let time = t - 10000;
  const now = () => time;
  const config = {
    accountCount: 4, enabled: [true, true, true, true], privateAlerts: false,
    accountAlerts: { remote: [true, true, true, true] }
  };
  const events = createMobileEvents({ config: () => config, now });
  events.start(['shiny', 'quedas', 'drop']);
  time = t;
  const gameStates = new Map(four.accounts.map((row, i) => [i, {
    autoHuntSnapshot: () => ({ frameAt: t - row.ageMs, place: i === 1 ? 'login' : 'hunt', online: i !== 1 }),
    probeAge: () => 100,
    summary: () => four.accounts[0].session
  }]));
  return {
    enabled: true, locked: false, now, config, gameStates, events,
    advance: ms => { time += ms; },
    viewState: i => i === 3 ? 'absent' : 'current',
    monitor: { problemOf: () => null },
    dailyOf: i => four.accounts[i].daily,
    estoque: () => painelDe(null)
  };
}
const first = input => build(input).accounts[0];
const keys = (object, list) => assert.deepEqual(Object.keys(object).sort(), list.split(' ').sort());

test('desligado e bloqueado por padrão; não consulta fontes protegidas', () => {
  const bad = () => assert.fail('leitura indevida');
  const s = { now: bad, dailyOf: bad, events: { read: bad } };
  assert.equal(build(s), null);
  assert.deepEqual(build({ ...s, enabled: true }), locked);
  assert.deepEqual(build({ ...s, enabled: true, locked: true }), { locked: true });
  assert.equal(build({ ...setup(), now: () => NaN }), null);
});

test('fixtures reproduzíveis e conjuntos exatos de chaves', () => {
  const s = setup();
  s.events.push({ account: 1, type: 'quedas', at: t - 5000 });
  s.events.push({ account: 0, type: 'drop', at: t - 1000 });
  const dto = build(s);
  assert.deepEqual(dto, four);
  keys(dto, 'locked asOf accounts events');
  for (const a of dto.accounts) {
    keys(a, 'id presence place ageMs session daily stock detail');
    keys(a.daily, 'vote passe torre');
    if (a.session) keys(a.session, 'minutes xpH goldH kills shinies drops');
  }
  for (const e of dto.events) keys(e, 'at id type');
  s.config.accountCount = 1;
  s.config.privateAlerts = true;
  assert.deepEqual(build(s), privateFixture);
  s.config.enabled.fill(false);
  assert.deepEqual(build(s), empty);
});

test('0–4 contas, posições não renumeradas, sem coerção ou quinta conta', () => {
  const s = setup();
  s.config.enabled.push(true);
  for (const count of [0, 1, 2, 3, 4, 5]) {
    s.config.accountCount = count;
    assert.deepEqual(build(s).accounts.map(a => a.id), [1, 2, 3, 4].slice(0, count));
  }
  s.config.enabled = [false, true, 'true', true];
  assert.deepEqual(build(s).accounts.map(a => a.id), [2, 4]);
  s.config.accountCount = '4';
  assert.deepEqual(build(s), empty);
});

test('view ausente, trocada ou em navegação nunca aproveita amostra anterior', () => {
  const s = setup();
  s.dailyOf = s.estoque = () => assert.fail('leitura da conta antiga');
  for (const state of ['absent', 'changing', 'navigating', undefined]) {
    s.viewState = () => state;
    assert.deepEqual(first(s), { ...four.accounts[3], id: 1, presence: state === 'absent' ? 'inactive' : 'unknown' });
  }
});

test('idade usa o pior sinal, corta em 60 s; frame ausente/futuro e probe inválido não valem', () => {
  const s = setup();
  s.config.accountCount = 1;
  const game = s.gameStates.get(0);
  for (const [frameAt, probe, ageMs] of [
    [t - 59999, 42, 59999], [t, 59999, 59999], [t - 60000, 1, 60000], [t, 60000, 60000],
    [t + 1, 1, null], [0, 1, null], [null, 1, null], [t, Infinity, null], [t, -1, null]
  ]) {
    game.autoHuntSnapshot = () => ({ online: true, place: 'hunt', frameAt });
    game.probeAge = () => probe;
    const a = first(s);
    assert.equal(a.ageMs, ageMs);
    assert.equal(a.presence, ageMs === 59999 ? 'online' : 'unknown');
    if (a.presence !== 'online') assert.deepEqual([a.place, a.session, a.stock], [null, null, null]);
  }
});

test('watching não significa online; login, sessão tomada e desconexão têm precedência', () => {
  const s = setup();
  s.monitor.watching = () => true;
  const game = s.gameStates.get(0);
  game.autoHuntSnapshot = () => ({ frameAt: t, online: false, place: 'hunt' });
  assert.equal(first(s).presence, 'unknown');
  for (const kind of ['login', 'taken', 'offline']) {
    s.monitor.problemOf = () => ({ kind });
    assert.equal(first(s).presence, 'offline');
  }
  s.monitor.problemOf = () => null;
  game.autoHuntSnapshot = () => ({ frameAt: t, online: true, problem: 'offline' });
  assert.equal(first(s).presence, 'offline');
  s.gameStates.clear();
  assert.equal(first(s).presence, 'unknown');
});

test('game-watch real: usa summary com divisor mínimo, categorias e campos próprios da sessão', () => {
  const s = setup();
  const game = createGameState({ now: s.now });
  game.socketOpened();
  game.onFrame(JSON.stringify({ t: 'welcome', estado: { huntSlug: 'rota-1', noCentro: false } }));
  game.setProbe({ inGame: true, session: {
    ms: 10000, xpTreinador: 10, gold: 1, abates: 3, shinies: 1, bossTokens: 2, fragMega: 1, outros: 100
  } });
  s.gameStates.set(0, game);
  assert.deepEqual(first(s).session, { minutes: 0, xpH: 600, goldH: 60, kills: 3, shinies: 1, drops: 3 });
  s.advance(60000);
  assert.equal(first(s).session, null);
});

test('locais e diárias fechados; desconhecido é null', () => {
  const s = setup();
  for (const place of [...Object.keys(PLACE_NAMES), '__proto__', 'constructor', 1]) {
    s.gameStates.get(0).autoHuntSnapshot = () => ({ frameAt: t, online: true, place });
    assert.equal(first(s).place, Object.hasOwn(PLACE_NAMES, place) && place !== 'login' ? place : null);
  }
  for (const torre of ['feita', 'andamento', 'livre', 'sem-tokens', 'fechada', 'desconhecida']) {
    s.dailyOf = () => ({ vote: 'desconhecido', passe: 'pendente', torre });
    assert.deepEqual(first(s).daily, { vote: null, passe: 'pendente', torre: torre === 'desconhecida' ? null : torre });
  }
});

test('sem coerção, negativos, NaN, infinito ou números inseguros, inclusive em grupos de estoque', () => {
  const s = setup();
  s.gameStates.get(0).summary = () => ({ minutes: -1, xpH: NaN, goldH: Infinity, kills: '2', shinies: true, drops: 2 ** 53 });
  s.estoque = () => ({ grupos: {
    bolas: { disponivel: true, ativo: false, duracaoMs: 0, aviso: 'zerado', itens: [] },
    pocoes: { disponivel: true, ativo: 'true', duracaoMs: -1, aviso: 'texto' },
    revives: { disponivel: false, ativo: true }
  } });
  assert.deepEqual(first(s).session, { minutes: null, xpH: null, goldH: null, kills: null, shinies: null, drops: null });
  assert.deepEqual(first(s).stock, {
    bolas: { ativo: false, duracaoMs: 0, aviso: 'zerado' },
    pocoes: { ativo: null, duracaoMs: null, aviso: null }, revives: null
  });
});

test('buffer desligado, corte de ativação, seleção, limite de 20, cópia e limpeza', () => {
  const s = setup();
  const e = { at: t, type: 'drop', account: 0 };
  const b = createMobileEvents({ now: s.now, config: () => s.config });
  s.events = b;
  b.push(e);
  assert.deepEqual(b.read(t), []);
  b.start(['drop', 'kick']);
  for (const bad of [{ at: t - 1 }, { at: t + 1 }, { at: NaN }, { type: 'kick' }, { type: 'shiny' },
    { account: -1 }, { account: '0' }, { account: null }, { account: 4 }, { silenced: true }, { localOnly: true }]) {
    b.push({ ...e, ...bad });
  }
  assert.deepEqual(build(s).events, []);
  for (let i = 0; i < 25; i++) {
    b.push({ ...e, at: s.now() });
    s.advance(1);
  }
  const result = build(s).events;
  assert.deepEqual(result.map(r => r.at), Array.from({ length: 20 }, (_, i) => t + 24 - i));
  result[0].type = 'kick';
  assert.equal(build(s).events[0].type, 'drop');
  b.start(['drop']);
  assert.deepEqual(build(s).events, []);
  b.push({ ...e, at: s.now() });
  assert.equal(build(s).events.length, 1);
  b.stop();
  assert.deepEqual(build(s).events, []);
});

test('somente contas permitidas, Não incomodar com exceção shiny e privacidade irreversível na coleta', () => {
  const s = setup();
  const push = (account, type) => s.events.push({ account, type, at: t });
  s.config.enabled[1] = false;
  s.config.accountAlerts.remote[2] = false;
  s.config.accountCount = 3;
  for (const i of [1, 2, 3]) push(i, 'shiny');
  const hhmm = ms => [new Date(ms).getHours(), new Date(ms).getMinutes()].map(n => String(n).padStart(2, '0')).join(':');
  s.config.quietHours = { enabled: true, start: hhmm(t), end: hhmm(t + 3600000) };
  push(0, 'drop');
  s.config.privateAlerts = true;
  push(0, 'shiny');
  s.config.privateAlerts = false;
  s.config.quietHours.enabled = false;
  assert.deepEqual(build(s).events, [{ at: t, id: null, type: null }]);
  s.config.accountAlerts.remote[0] = false;
  assert.deepEqual(build(s).events, []);
});

test('canários nunca chegam ao JSON, nem por dados aninhados, enums, toJSON ou buffer injetado', () => {
  const s = setup();
  const secrets = {
    player: 'Jogador-Secreto', nick: 'Nick-Secreto', url: 'https://example.invalid/conta',
    token: 'token-abc-123', cookie: 'sid=XYZ', webhook: 'https://discord.invalid/api/webhooks/456',
    id: 'internal-777'
  };
  const trap = { ...secrets, toJSON: () => secrets };
  s.config.names = Object.values(secrets);
  s.monitor.problemOf = () => trap;
  s.dailyOf = () => ({ ...trap, vote: secrets.player, passe: secrets.url, torre: secrets.cookie, votedAt: t });
  s.estoque = () => ({ grupos: { bolas: { ...trap, disponivel: true, aviso: secrets.webhook } } });
  const game = s.gameStates.get(0);
  game.autoHuntSnapshot = () => ({ ...trap, online: true, place: secrets.nick, frameAt: t });
  game.summary = () => ({ ...trap, kills: secrets.id, xpH: secrets.token });
  s.events.push({ ...trap, at: t, type: 'drop', account: 0, text: secrets.webhook });
  const original = s.events;
  let reads = 0;
  s.events = { read: at => [
    ...original.read(at),
    { ...trap, at, id: 1, get type() { return reads++ ? secrets.cookie : 'shiny'; } },
    { at, id: 1, type: secrets.token }
  ] };
  const dto = build(s);
  assert.deepEqual(dto.events, [{ at: t, id: 1, type: 'drop' }, { at: t, id: 1, type: 'shiny' }]);
  assert.deepEqual(dto.accounts[0].daily, { vote: null, passe: null, torre: null });
  const json = JSON.stringify(dto);
  for (const secret of Object.values(secrets)) assert.ok(!json.includes(secret));
});
