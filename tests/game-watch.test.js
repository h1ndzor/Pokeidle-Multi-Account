const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { createGameState, PROBE, purchaseText } = require('../src/game-watch');

function clock(start = 1_000_000) {
  let t = start;
  return { now: () => t, advance: ms => { t += ms; } };
}
const frame = message => JSON.stringify(message);
const inGame = (extra = {}) => ({ inGame: true, taken: false, alert: null, vote: false, nick: 'Ash', session: null, purchases: [], ...extra });

test('welcome e estado em delta definem onde a conta está', () => {
  const c = clock(), g = createGameState({ now: c.now });
  assert.equal(g.place(), null);
  g.onFrame(frame({ t: 'welcome', estado: { nick: 'Ash', huntSlug: 'rota-1', noCentro: false, pokemons: [1, 2, 3] } }));
  assert.equal(g.place(), 'hunt');
  assert.equal(g.hunt(), 'rota-1');
  g.onFrame(frame({ t: 'estado', estado: { noCentro: true } }));
  assert.equal(g.place(), 'centro');
  assert.equal(g.hunt(), 'rota-1', 'o delta não apaga os outros campos');
  g.onFrame(frame({ t: 'estado', estado: { noCentro: false, boss: { arena: 'mewtwo' } } }));
  assert.equal(g.place(), 'arena');
  assert.equal(g.safeToReload(), false);
  g.onFrame(frame({ t: 'estado', estado: { boss: { arena: null } } }));
  assert.equal(g.place(), 'hunt');
  assert.equal(g.safeToReload(), true);
  g.onFrame(frame({ t: 'estado', estado: { cheio: true, nick: 'Ash', torre: { andar: 3 } } }));
  assert.equal(g.place(), 'torre', '"cheio" recomeça do zero');
  assert.equal(g.safeToReload(), false);
  g.setProbe(inGame({ inGame: false }));
  assert.equal(g.place(), 'login');
});

test('capturas shiny e P5, drops raros e eventos de outros jogadores', () => {
  const g = createGameState();
  g.onFrame(frame({ t: 'welcome', estado: { nick: 'Ash', huntSlug: 'x' } }));
  const events = g.onFrame(frame({ t: 'batalha', ev: [
    { k: 'capturado', pokemon: { nome: 'Pikachu', level: 12, shiny: true, potencia: 5 } },
    { k: 'capturado', pokemon: { nome: 'Rattata', level: 3, shiny: false, potencia: 2 } },
    { k: 'morte', quem: 'selvagem', drops: [{ itemId: 70011, nome: 'Key Fragment', qtd: 1 }, { itemId: 1, nome: 'Poké Ball', qtd: 3 }, { itemId: 999, nome: 'Safari Ticket', qtd: 2 }] },
    { k: 'morte', quem: 'meu', drops: [{ itemId: 70000, qtd: 1 }] }
  ] }));
  assert.deepEqual(events.map(e => e.type), ['shiny', 'p5', 'drop', 'drop']);
  assert.match(events[0].text, /Shiny capturado: Pikachu Nv 12/);
  assert.match(events[2].text, /Fragmento de Chave/);
  assert.match(events[3].text, /Safari Ticket ×2/);
  assert.deepEqual(g.onFrame(frame({ t: 'drop.raro', nick: 'Misty', tipo: 'casa', raridade: 'lendária' })), []);
  assert.match(g.onFrame(frame({ t: 'drop.raro', nick: 'ash', tipo: 'bicicleta', raridade: 'rara' }))[0].text, /Bicicleta rara/);
  assert.match(g.onFrame(frame({ t: 'lendario.captura', nick: 'Ash', pokemon: { nome: 'Mew' } }))[0].text, /Lendário capturado: Mew/);
  assert.deepEqual(g.onFrame('{"t":"chat","texto":"oi"}'), []);
  assert.deepEqual(g.onFrame('não é json'), []);
});

test('problemas: sessão tomada, login, conexão, silêncio e parada no Centro', () => {
  const c = clock(), g = createGameState({ now: c.now });
  assert.equal(g.problem(), null, 'sem consulta ainda');
  g.onFrame(frame({ t: 'welcome', estado: { nick: 'Ash', huntSlug: 'x', noCentro: false } }));
  g.socketOpened();
  g.setProbe(inGame());
  assert.equal(g.problem(), null);
  g.setProbe(inGame({ taken: true }));
  assert.equal(g.problem().kind, 'taken');
  assert.equal(g.safeToReload(), false);
  g.setProbe(inGame({ alert: 'Muitas contas online neste IP' }));
  assert.equal(g.problem().kind, 'alert');
  g.setProbe(inGame({ inGame: false }));
  assert.equal(g.problem().kind, 'login');
  g.setProbe(inGame());
  g.onFrame(frame({ t: 'estado', estado: { noCentro: true } }));
  c.advance(170000); g.onFrame('{"t":"pong"}');
  assert.equal(g.problem(), null, 'menos de 3 min no Centro');
  c.advance(20000); g.onFrame('{"t":"pong"}');
  assert.equal(g.problem().kind, 'stuck');
  assert.match(g.problem().text, /3 min/);
  g.onFrame(frame({ t: 'estado', estado: { noCentro: false } }));
  assert.equal(g.problem(), null);
  g.socketClosed(); c.advance(61000);
  assert.equal(g.problem().kind, 'offline');
  g.socketOpened(); c.advance(60000);
  assert.equal(g.problem().kind, 'silent', 'mais de 2 min sem nenhum frame');
});

test('resumo da sessão e lives oficiais', () => {
  const g = createGameState();
  assert.equal(g.summary(), null);
  g.setProbe(inGame({ session: { xpTreinador: 120000, gold: 30000, abates: 400, capturas: 25, shinies: 1, shiniesVistos: 3, bossTokens: 2, fragChave: 1, ms: 1800000 } }));
  assert.deepEqual(g.summary(), { minutes: 30, xpH: 240000, goldH: 60000, kills: 400, captures: 25, shinies: 1, seen: 3, drops: 3 });
  g.onFrame(frame({ t: 'welcome', estado: { nick: 'Ash', twitch: { oficiais: [
    { login: 'streamer_a', aoVivo: true, ativo: true, espectadores: 50 },
    { login: 'streamer_b', aoVivo: false, ativo: true },
    { login: 'streamer_c', aoVivo: true, ativo: false },
    { login: 'streamer d<script>', aoVivo: true, ativo: true },
    { login: 'streamer_e', aoVivo: true, espectadores: 900 }
  ] }, kick: { oficiais: [{ slug: 'kicker', aoVivo: true, ativo: true }] } } }));
  assert.deepEqual(g.lives(), { twitch: [{ name: 'streamer_e', viewers: 900 }, { name: 'streamer_a', viewers: 50 }], kick: [{ name: 'kicker', viewers: 0 }] });
});

test('consulta à página lê sessão, voto, telas de aviso e compras do Rotom Sniper', () => {
  const listeners = [];
  const classes = (...names) => ({ contains: name => names.includes(name) });
  const elements = {
    '#app': { classList: classes() },
    '#sessao-tomada': { classList: classes('hidden') },
    '#alerta-conta': { classList: classes(), querySelector: () => ({ textContent: '  Conta suspensa  ' }) },
    '#btn-votar.tem-voto': {}
  };
  const store = { nick: '"Ash"', 'sessao-hunt:ash': JSON.stringify({ xpTreinador: 10 }), 'chave-sessao': 'segredo' };
  const window = { addEventListener: (type, fn) => listeners.push(fn) };
  const context = vm.createContext({ window, document: { querySelector: sel => elements[sel] ?? null },
    localStorage: { getItem: key => store[key] ?? null } });
  window.window = window;
  const first = vm.runInContext(PROBE, context);
  assert.equal(first.inGame, true);
  assert.equal(first.taken, false);
  assert.equal(first.alert, 'Conta suspensa');
  assert.equal(first.vote, true);
  assert.equal(first.nick, 'Ash');
  assert.deepEqual(JSON.parse(JSON.stringify(first.session)), { xpTreinador: 10 });
  assert.ok(!JSON.stringify(first).includes('segredo'), 'não lê a chave da sessão');
  assert.equal(listeners.length, 1);
  listeners[0]({ source: window, data: { source: 'ROTOM_SNIPER', type: 'SNIPER_LOG', log: { status: 'CONFIRMADO', targetName: 'Ultra Ball', qty: 10, price: 1500, currency: 'gold' } } });
  listeners[0]({ source: window, data: { source: 'ROTOM_SNIPER', type: 'SNIPER_LOG', log: { status: 'TENTANDO', targetName: 'x' } } });
  listeners[0]({ source: {}, data: { source: 'ROTOM_SNIPER', type: 'SNIPER_LOG', log: { status: 'CONFIRMADO', targetName: 'falso' } } });
  const second = vm.runInContext(PROBE, context);
  assert.equal(listeners.length, 1, 'o ouvinte é instalado uma vez por página');
  assert.equal(second.purchases.length, 1);
  assert.equal(purchaseText(second.purchases[0]), '🎯 Sniper comprou 10× Ultra Ball por 1.500 Coins');
  assert.equal(vm.runInContext(PROBE, context).purchases.length, 0, 'cada compra é entregue uma vez');
});

test('ritmo de abates: avisa da conta sem abates na hunt e compara os últimos 15 min com a hora anterior', () => {
  let clock = Date.UTC(2026, 11, 5, 12, 0, 0);
  const g = createGameState({ now: () => clock });
  g.onFrame(JSON.stringify({ t: 'welcome', estado: { nick: 'Ash', huntSlug: 'rota-1' } }));
  const probe = (abates, ms) => g.setProbe({ inGame: true, nick: 'Ash', session: { abates, ms } });
  let kills = 0, ms = 0;
  const minute = perMinute => { clock += 60000; ms += 60000; kills += perMinute; g.onFrame(JSON.stringify({ t: 'pong' })); probe(kills, ms); };
  probe(0, 0);
  // 80 min a 10 abates por minuto, leitura a cada minuto.
  for (let i = 0; i < 80; i++) minute(10);
  assert.deepEqual(g.pace(), { last: 150, prev: 150 });
  assert.equal(g.problem(), null);
  // Fica lenta: 2 abates por minuto por 15 min.
  for (let i = 0; i < 15; i++) minute(2);
  assert.deepEqual(g.pace(), { last: 30, prev: 150 });
  // Para de vez: 9 min sem subir o contador.
  for (let i = 0; i < 9; i++) minute(0);
  assert.deepEqual(g.problem(), { kind: 'semAbates', text: 'Sem abater nada na hunt há 9 min (equipe sem força ou sem poção?).' });
  // Sessão nova (outra hunt): zera a comparação.
  probe(0, 1000);
  assert.equal(g.pace(), null);
  assert.equal(g.idleFor(), 0);
});

test('compra do Sniper com a quantidade no nome e sem preço não repete "1× 1×" nem mostra "por 0"', () => {
  assert.equal(purchaseText({ item: '1× Boss Token', qty: 1, price: 0, currency: '' }), '🎯 Sniper comprou 1× Boss Token');
  assert.equal(purchaseText({ item: '3x Boss Token', qty: 3, price: 18, currency: 'gemas' }), '🎯 Sniper comprou 3× Boss Token por 18 Gemas');
});
test('entradaEstoque: confirmação recente por campo; delta alheio não ressuscita estoque', () => {
  const c = clock(), g = createGameState({ now: c.now });
  const campos = { balls: { 1: 10 }, items: { 7: 3 }, automation: { ballIds: [1], lancar: true } };
  g.socketOpened();
  g.onFrame(frame({ t: 'welcome', estado: { nick: 'Ash', ...campos } }));
  assert.notEqual(g.entradaEstoque(), null);
  c.advance(120001);
  assert.equal(g.entradaEstoque(), null, 'sem quadro novo, nenhum campo fica fresco');
  g.onFrame(frame({ t: 'estado', estado: { noCentro: true } }));
  assert.equal(g.entradaEstoque(), null, 'estado só com noCentro não confirma bolas nem automação');
  g.onFrame(frame({ t: 'estado', estado: campos }));
  assert.notEqual(g.entradaEstoque(), null, 'os campos chegando de verdade confirmam de novo');
  c.advance(121000);
  g.onFrame(frame({ t: 'estado', estado: { noCentro: false } }));
  assert.equal(g.entradaEstoque(), null, 'passou da janela, só um delta alheio não salva');
  g.onFrame(frame({ t: 'estado', estado: campos }));
  assert.notEqual(g.entradaEstoque(), null);
  c.advance(130000);
  g.onFrame(frame({ t: 'estado', estado: { balls: { 1: 9 }, automation: { ballIds: [1], lancar: true } } }));
  const parcial = g.entradaEstoque();
  assert.notEqual(parcial, null, 'com um campo fresco, a entrada existe');
  assert.notEqual(parcial.balls, undefined, 'bolas confirmadas agora');
  assert.notEqual(parcial.automation, undefined, 'automação confirmada agora');
  assert.equal(parcial.items, undefined, 'poções sem confirmação recente vão ausentes, não velhas');
  g.onFrame(frame({ t: 'welcome', estado: { nick: 'Ash' } }));
  assert.equal(g.entradaEstoque(), null, 'sessão nova não herda a confirmação antiga');
  g.onFrame(frame({ t: 'welcome', estado: { nick: 'Ash', ...campos } }));
  assert.notEqual(g.entradaEstoque(), null, 'welcome com os campos confirma do zero');
});
