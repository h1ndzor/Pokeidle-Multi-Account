'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildMobileSnapshot: build, createMobileEvents } = require('../src/mobile-snapshot');
const { createGameState } = require('../src/game-watch');
const fixture = require('./fixtures/mobile/detail.json');
const t = fixture.asOf;
const secret = 'CANARIO';
const extra = { nome: secret, nick: secret, chat: secret, url: 'https://CANARIO.invalid',
  token: secret, twitch: { points: 555555 }, kick: { login: secret, points: 555555 } };
const p = { id: 990001, slot: 1, speciesId: 25, level: 30, hp: 2, maxHp: 3, ...extra };
const frame = (g, estado, type = 'estado') => g.onFrame(JSON.stringify({ t: type, estado }));

function setup() {
  let time = t - 3000;
  const now = () => time;
  const config = { enabled: [true, false, true], accountCount: 3, privateAlerts: false,
    accountAlerts: { remote: [true, false, true] } };
  const events = createMobileEvents({ config: () => config, now });
  events.start(['shiny', 'drop']);
  time = t - 1000;
  const g = createGameState({ now }), h = createGameState({ now });
  g.socketOpened();
  h.socketOpened();
  frame(g, { ...extra, huntSlug: 'rota-12', activeId: 990002, pokemons: [
    { ...p, id: 990002, slot: 2, speciesId: 1, hp: 3, level: 12 }, p,
    { ...p, id: 990003, slot: null }
  ] }, 'welcome');
  g.setProbe({ inGame: true, ...extra, session: { ...extra, abates: 40, shinies: 1, shiniesVistos: 2,
    capturas: 5, ms: 120000, xpTreinador: 100, gold: 20, bossTokens: 4, fragChave: 0, fragMega: 3,
    xpPokemon: 555555, item: secret } });
  frame(h, { torre: { andar: 7, alvo: 20 }, activeId: p.id, huntSlug: 'rota-5',
    pokemons: [{ ...p, speciesId: 6, hp: 0, level: 55 }] }, 'welcome');
  h.setProbe({ inGame: true });
  events.push({ account: 0, at: t - 2000, type: 'drop', text: secret });
  events.push({ account: 2, at: t - 1000, type: 'shiny', text: secret });
  time = t;
  const input = { enabled: true, locked: false, now, config, events, viewState: () => 'current',
    gameStates: new Map([[0, g], [2, h]]), dailyOf: i => fixture.accounts[i ? 1 : 0].daily };
  return { g, input, first: () => build(input).accounts[0], advance: n => { time += n; } };
}

test('v1.1: fixture fechada, duas contas, avisos somente no buffer autorizado, sem IDs ou textos', () => {
  const { input } = setup();
  const dto = build(input);
  assert.deepEqual(dto, fixture);
  assert.doesNotMatch(JSON.stringify(dto), /99000[123]|555555|CANARIO|https:/);
  input.config.privateAlerts = true;
  const priv = build(input);
  assert.deepEqual(priv.accounts, dto.accounts);
  assert.ok(priv.events.every(e => e.id === null && e.type === null));
});

test('v1.1: pkParcial, pkMud, pkFora e troca de ativo sem reaproveitar a cópia anterior', () => {
  const { g, first } = setup();
  const old = first().detail;
  frame(g, { activeId: p.id, pkParcial: [{ id: p.id, level: 31, hp: 0, slot: 3 }] });
  assert.equal(first().detail.activeIndex, 1);
  assert.deepEqual(first().detail.team[1], { species: 'Pikachu', hpPct: 0, level: 31, xpH: null });
  frame(g, { pkFora: [990002], pkMud: [{ ...p, speciesId: 6 }] });
  assert.equal(first().detail.team.length, 1);
  assert.equal(first().detail.team[0].species, 'Charizard');
  frame(g, { pkParcial: [{ id: p.id, slot: null }] });
  assert.deepEqual(first().detail.team, []);
  assert.equal(first().detail.activeIndex, null);
  assert.deepEqual(old, fixture.accounts[0].detail);
});

test('v1.1: campos desconhecidos, canários em strings, níveis e contadores não viram zero', () => {
  const { g, first } = setup();
  frame(g, { activeId: 12, huntSlug: secret, pokemons: [{ ...p, hp: null, level: '1', speciesId: '25' }] });
  g.setProbe({ inGame: true, alert: secret, session: { fragChave: '3', bossTokens: -1, capturas: true } });
  const a = first();
  assert.deepEqual(a.detail.team, [{ species: null, level: null, hpPct: null, xpH: null }]);
  assert.equal(a.detail.problem, 'alert');
  assert.deepEqual([a.detail.hunt, a.detail.activeIndex, a.detail.captures], [null, null, null]);
  assert.ok(Object.values(a.detail.drops).every(n => n === null));
  assert.ok(Object.values(a.session).every(n => n === null));
  assert.ok(!JSON.stringify(a).includes(secret));
  for (const hp of [4, -1, 2 ** 53]) {
    frame(g, { pkMud: [{ ...p, hp, speciesId: 1026 }] });
    assert.equal(first().detail.team[0].hpPct, null);
    assert.equal(first().detail.team[0].species, null);
  }
});

test('v1.1: incoerência, delta sem base ou equipe acima do limite não publicam recorte', () => {
  const { g, first } = setup();
  for (const pokemons of [undefined, [p, { ...p, id: 2 }], [p, p],
    Array.from({ length: 7 }, (_, slot) => ({ ...p, slot, id: slot + 1 }))]) {
    frame(g, { cheio: true, pokemons });
    assert.equal(first().detail.team, null);
    assert.equal(first().detail.activeIndex, null);
  }
});

test('v1.1: chat recente não renova estado; descartar futuro, navegação, offline, probe vencido e bloqueio', () => {
  const { g, input, first, advance } = setup();
  advance(58999);
  assert.ok(first().detail);
  advance(1);
  g.onFrame(JSON.stringify({ t: 'chat', text: secret }));
  g.setProbe({ inGame: true });
  assert.equal(first().presence, 'online');
  assert.equal(first().detail, null);
  frame(g, { huntSlug: 'rota-1' });
  assert.ok(first().detail);
  const read = g.mobileReading;
  g.mobileReading = () => ({ ...read(), stateAt: input.now() + 1 });
  assert.equal(first().detail, null);
  g.mobileReading = () => assert.fail('não consultar');
  advance(60000);
  frame(g, { huntSlug: 'rota-2' });
  assert.equal(first().detail, null);
  g.setProbe({ inGame: true, taken: true });
  assert.equal(first().detail, null);
  g.setProbe({ inGame: true });
  input.viewState = () => 'changing';
  assert.equal(first().detail, null);
  input.locked = true;
  assert.deepEqual(build(input), { locked: true });
});

test('v1.1: quatro equipes, 12 categorias, estoque e 20 avisos cabem em 16 KiB', () => {
  const { g, input } = setup();
  const max = Number.MAX_SAFE_INTEGER;
  const species = require('../src/mobile-species.json');
  assert.ok(species.every(name => name.length <= 12));
  const speciesId = species.findIndex(name => name.length === 12) + 1;
  frame(g, { torre: { andar: max, alvo: max }, activeId: 1,
    pokemons: Array.from({ length: 6 }, (_, i) => ({ ...p, id: i + 1, slot: i + 1, speciesId, level: max })) });
  const drops = Object.fromEntries(Object.keys(fixture.accounts[0].detail.drops).map(k => [k, max]));
  g.setProbe({ inGame: true, alert: secret, session: { ...drops, abates: max, ms: 60000,
    gold: 1e14, xpTreinador: 1e14, capturas: max, shinies: max, shiniesVistos: max } });
  input.config.enabled = [true, true, true, true];
  input.config.accountCount = 4;
  for (let i = 0; i < 4; i++) input.gameStates.set(i, g);
  const group = { disponivel: true, ativo: false, duracaoMs: max, aviso: 'desligado' };
  input.estoque = () => ({ grupos: { bolas: group, pocoes: group, revives: group } });
  for (let n = 0; n < 30; n++) input.events.push({ at: t, type: 'shiny', account: 0 });
  const dto = build(input);
  assert.equal(dto.events.length, 20);
  assert.equal(dto.accounts.length, 4);
  for (const a of dto.accounts) {
    assert.equal(a.detail.team.length, 6);
    assert.deepEqual(a.detail.drops, drops);
    assert.equal(a.session.drops, null);
  }
  assert.ok(Buffer.byteLength(JSON.stringify(dto)) < 16384);
});

test('v1.1: horários, slug e espécie são os validados, mesmo com getters mutáveis', () => {
  const { g, first } = setup();
  const once = v => { let used = false; return () => { if (used) return secret; used = true; return v; }; };
  const sample = g.autoHuntSnapshot(), reading = g.mobileReading();
  Object.defineProperty(sample, 'frameAt', { get: once(t) });
  Object.defineProperty(sample, 'slug', { get: once('rota-12') });
  Object.defineProperty(reading, 'stateAt', { get: once(t) });
  Object.defineProperty(reading.team[0], 'speciesId', { get: once(1) });
  g.mobileReading = () => reading;
  g.autoHuntSnapshot = () => sample;
  assert.deepEqual(first().detail, { ...fixture.accounts[0].detail, lastFrameAt: t, stateAt: t });
});

test('v1.1: metadados do celular não entram na política de escolha da Torre', () => {
  const { g, first } = setup();
  frame(g, { noCentro: false, torre: { andar: 1, alvo: 5, escolha: { ate: t + 30000 } },
    pkParcial: [{ id: p.id, slot: 3, hp: 1, speciesId: 6 }] });
  assert.equal(first().detail.team[1].species, 'Charizard');
  assert.deepEqual(g.choicePolicyInput(p.id).equipe.find(m => m.id === p.id),
    { id: p.id, hp: 1, hpMax: 3, caido: false, nivel: 30, poder: null, temAoE: null });
});
