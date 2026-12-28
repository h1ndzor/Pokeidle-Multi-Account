const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { createGameState, PROBE } = require('../src/game-watch');

function clock(start = 1_000_000) {
  let t = start;
  return { now: () => t, advance: ms => { t += ms; } };
}
const frame = message => JSON.stringify(message);
const inGame = (extra = {}) => ({ inGame: true, taken: false, alert: null, vote: false, nick: 'Ash', session: null, ...extra });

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
  g.onFrame(frame({ t: 'estado', estado: { boss: { arena: null } } }));
  assert.equal(g.place(), 'hunt');
  g.onFrame(frame({ t: 'estado', estado: { cheio: true, nick: 'Ash', torre: { andar: 3 } } }));
  assert.equal(g.place(), 'torre', '"cheio" recomeça do zero');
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

test('consulta à página só lê sessão, voto e telas de aviso: não instala ouvinte, não escreve e não clica', () => {
  const touched = [];
  const forbidden = name => (...args) => { touched.push([name, ...args]); };
  const classes = (...names) => ({ contains: name => names.includes(name) });
  const elements = {
    '#app': { classList: classes() },
    '#sessao-tomada': { classList: classes('hidden') },
    '#alerta-conta': { classList: classes(), querySelector: () => ({ textContent: '  Conta suspensa  ' }) },
    '#btn-votar.tem-voto': {},
    '.menu-topo button[data-modal="passe"]': { classList: classes('tem-premio') }
  };
  const store = { nick: '"Ash"', 'sessao-hunt:ash': JSON.stringify({ xpTreinador: 10 }), 'chave-sessao': 'segredo' };
  const window = { addEventListener: forbidden('addEventListener'), postMessage: forbidden('postMessage') };
  for (const el of Object.values(elements)) Object.assign(el, { click: forbidden('click'), dispatchEvent: forbidden('dispatchEvent') });
  const context = vm.createContext({ window, fetch: forbidden('fetch'), WebSocket: forbidden('WebSocket'), document: { querySelector: sel => elements[sel] ?? null, addEventListener: forbidden('addEventListener') },
    localStorage: { getItem: key => store[key] ?? null, setItem: forbidden('setItem'), removeItem: forbidden('removeItem') } });
  window.window = window;
  const first = vm.runInContext(PROBE, context);
  assert.equal(first.inGame, true);
  assert.equal(first.taken, false);
  assert.equal(first.alert, 'Conta suspensa');
  assert.equal(first.vote, true);
  assert.equal(first.passe, 'pronto');
  assert.equal(first.nick, 'Ash');
  assert.deepEqual(JSON.parse(JSON.stringify(first.session)), { xpTreinador: 10 });
  assert.ok(!JSON.stringify(first).includes('segredo'), 'não lê a chave da sessão');
  const names = Object.keys(window);
  vm.runInContext(PROBE, context);
  assert.deepEqual(touched, []);
  assert.deepEqual(Object.keys(window), names, 'nada fica guardado na página');
  assert.deepEqual(Object.keys(first).sort(), ['alert', 'inGame', 'nick', 'passe', 'session', 'taken', 'vote']);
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

test('tower() só vale com conexão viva: campo de conexão caída não é evidência da Torre', () => {
  const c = clock(), g = createGameState({ now: c.now });
  assert.equal(g.tower(), null);
  g.socketOpened();
  g.onFrame(frame({ t: 'welcome', estado: { nick: 'Ash', torre: { andar: 3, alvo: 10 } } }));
  assert.deepEqual(g.tower(), { andar: 3, alvo: 10 });
  g.socketClosed();
  assert.equal(g.tower(), null, 'desconectada: o que foi visto antes não marca a Torre');
  g.socketOpened(); // reconectou, sem boas-vindas novas
  assert.equal(g.tower(), null);
  g.onFrame(frame({ t: 'welcome', estado: { nick: 'Ash', huntSlug: 'rota-1' } }));
  assert.equal(g.tower(), null, 'fora da Torre de verdade');
  g.onFrame(frame({ t: 'estado', estado: { torre: { andar: 5, alvo: 10 } } }));
  assert.deepEqual(g.tower(), { andar: 5, alvo: 10 }, 'conexão viva volta a valer');
});

test('welcome sem estado válido não confirma nada; torre só vale no dia corrente e dentro da janela de leitura', () => {
  let now = Date.parse('2026-12-05T20:58:00Z'); // 17h58 de Brasília: dia da Torre 2026-12-04
  const g = createGameState({ now: () => now });
  g.socketOpened();
  g.onFrame(frame({ t: 'welcome', estado: { nick: 'Ash', torre: { andar: 3, alvo: 10 } } }));
  assert.deepEqual(g.tower(), { andar: 3, alvo: 10 });
  // Sem frame novo, a evidência envelhece e deixa de valer como leitura atual.
  now += 60001;
  assert.equal(g.tower(), null, 'leitura velha não vale como atual');
  // Nova confirmação do campo na mesma conexão vale de novo.
  g.onFrame(frame({ t: 'estado', estado: { torre: { andar: 3, alvo: 10 } } }));
  assert.deepEqual(g.tower(), { andar: 3, alvo: 10 });
  // Virada das 18h: a leitura de antes não marca o dia novo como feito.
  now += 60000; // 18h00:01 de Brasília de 05/12: dia da Torre 2026-12-05
  assert.equal(g.tower(), null, 'observação de ontem não vale hoje');
  g.onFrame(frame({ t: 'estado', estado: { torre: { andar: 4, alvo: 10 } } }));
  assert.deepEqual(g.tower(), { andar: 4, alvo: 10 }, 'confirmação nova no dia novo vale');
  // Conexão nova sem confirmação: desconhecida, mesmo com o campo antigo guardado.
  g.socketOpened();
  assert.equal(g.tower(), null, 'conexão mudou: sem confirmação nesta conexão');
  g.onFrame(frame({ t: 'estado', estado: { torre: { andar: 4, alvo: 10 } } }));
  assert.equal(g.tower(), null, 'delta sem boas-vindas válidas não confirma');
  g.onFrame(frame({ t: 'welcome', estado: null }));
  assert.equal(g.tower(), null, 'boas-vindas sem estado válido não confirmam');
  g.onFrame(frame({ t: 'estado', estado: { torre: { andar: 4, alvo: 10 } } }));
  assert.equal(g.tower(), null, 'welcomed continua falso até boas-vindas válidas');
  g.onFrame(frame({ t: 'welcome', estado: { nick: 'Ash', torre: { andar: 5, alvo: 10 } } }));
  assert.deepEqual(g.tower(), { andar: 5, alvo: 10 }, 'boas-vindas válidas com estado e torre confirmam');
});
