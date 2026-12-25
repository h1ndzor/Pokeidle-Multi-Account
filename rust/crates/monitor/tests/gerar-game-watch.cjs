'use strict';
// Gera tests/fixtures/game_watch.json rodando o JS original (src/game-watch.js).
// Entradas sintéticas. Relógio (now e performance.now) e símbolos ficam sob
// controle para a gravação ser determinística.
const fs = require('node:fs');
const path = require('node:path');
const { createGameState, purchaseText } = require('../../../../src/game-watch');

const OrigSymbol = Symbol;
let ids = new Map();
let proximo = 0;
const proxy = new Proxy(OrigSymbol, {
  apply(alvo, thisArg, args) {
    const s = Reflect.apply(alvo, thisArg, args);
    if (args.length === 0) { proximo += 1; ids.set(s, proximo); }
    return s;
  },
});
function comSimbolos(fn) {
  const antes = globalThis.Symbol;
  globalThis.Symbol = proxy;
  try { return fn(); } finally { globalThis.Symbol = antes; }
}
function limpar(v) {
  const texto = JSON.stringify(v, (k, val) => {
    if (typeof val === 'symbol') return ids.get(val) ?? -1;
    if (val instanceof Set) return Array.from(val);
    return val;
  });
  return texto === undefined ? null : JSON.parse(texto);
}

const T0 = 1_800_000_000_000;
const M0 = 50000;
const SERV = at => at + 750; // dentro do erro da calibração inicial
const P = obj => JSON.stringify(obj);

const pkm = (id, slot, extra = {}) => ({
  id, slot, nome: 'Poke' + id, speciesId: 100 + id, level: 10 + id, hp: 50, maxHp: 80,
  poder: 20 + id, tipos: ['Fogo', 'Voador', 'Agua'], tmElemental: id === 1 ? 'fogo' : '', ...extra,
});

function estadoCompleto(extra = {}) {
  return {
    nick: 'Ana', noCentro: false, huntSlug: 'cave', servidorAgora: T0 + 500, level: 42, activeId: 1,
    torre: { andar: 3, alvo: 10, escolha: { ate: T0 + 600000, tipo: 'normal' }, aoe: [1, 2] },
    pokemons: [pkm(1, 1), pkm(2, 2, { hp: 0, poder: 'abc' }), pkm(3, 3, { slot: '4' })],
    balls: 20, items: { pocao: 5 }, automation: true,
    twitch: { oficiais: [
      { login: 'PokeTV', aoVivo: true, ativo: true, espectadores: 1200 },
      { login: 'silencioso', aoVivo: false, ativo: true, espectadores: 50 },
      { login: 'k', aoVivo: true, ativo: true, espectadores: 5 },
      { login: 'a'.repeat(30), aoVivo: true, ativo: true, espectadores: 9 },
      { login: 'inativo', aoVivo: true, ativo: false, espectadores: 9 },
      { login: 'semcinco', aoVivo: true, ativo: true, espectadores: 7 },
      null,
    ] },
    kick: { oficiais: [
      { slug: 'Canal-Kick', aoVivo: true, ativo: true, espectadores: '30' },
      { slug: 'x', aoVivo: true, ativo: true, espectadores: 3 },
      { slug: 'fora-do-ar', aoVivo: false, ativo: true, espectadores: 4 },
    ] },
    ...extra,
  };
}

function estadoHunt(extra = {}) {
  return estadoCompleto({ torre: null, ...extra });
}

function welcome(estado = estadoCompleto(), extra = {}) {
  return P({ t: 'welcome', estado, tabelaTipos: { fogo: { agua: 2 } }, ampliacaoHunt: 2, ...extra });
}
function delta(agora, extra = {}) {
  return P({ t: 'estado', estado: { servidorAgora: SERV(agora), ...extra } });
}

function criar(nome, fn, inicio = { agora: T0, mono: M0 }) {
  const passos = [];
  let agora = inicio.agora, mono = inicio.mono;
  const api = {
    em(a, m = mono) { agora = a; mono = m; return api; },
    av(dt, dm = dt) { agora += dt; mono += dm; return api; },
    get agora() { return agora; },
    get mono() { return mono; },
    op(nomeOp, arg) {
      const p = { op: nomeOp, agora, mono };
      if (arg !== undefined) p.arg = arg;
      passos.push(p);
      return api;
    },
    q(...nomes) { for (const n of nomes) api.op(n); return api; },
    pulso(extra = {}) { return api.op('onFrame', delta(agora, extra)); },
    connect(estado = estadoCompleto()) {
      api.op('socketOpened');
      api.op('choiceHandshake', T0 - 1000);
      api.op('onFrame', welcome(estado));
      return api;
    },
  };
  fn(api);
  return { nome, passos };
}

const roteiros = [];

// --- 1. caça feliz: welcome, deltas, lugares, batalha, consultas ---
roteiros.push(criar('hunt feliz', a => {
  a.connect();
  a.q('place', 'hunt', 'nick', 'tower', 'inCenter', 'activeId', 'trainerLevel', 'team', 'typeChart',
    'amplification', 'choiceWindow', 'choiceClock', 'choiceClockIssue', 'choicePolicyIssue', 'choiceFields',
    'choiceBlocksSwap', 'safeToHibernate', 'safeToReload', 'autoHuntSnapshot', 'connectionId', 'stats',
    'lives', 'appLives', 'liveSignals', 'entradaEstoque', 'mobileReading', 'summary', 'vote', 'idleFor',
    'pace', 'placeFor', 'hunt');
  a.op('choicePolicyIssue', 1);
  a.op('choicePolicyIssue', 2);
  a.op('choicePolicyIssue', '1');
  a.op('choicePolicyIssue', 99);
  a.op('choicePolicyInput', 1);
  a.op('choicePolicyInput', 2);
  a.op('choicePolicyInput', 99);
  a.av(1000);
  a.pulso({ balls: 12, items: { pocao: 3 }, automation: true, huntSlug: 'cave2', level: 43 });
  a.q('entradaEstoque', 'hunt', 'place', 'choiceFields', 'mobileReading', 'autoHuntSnapshot', 'summary',
    'choiceWindow', 'appLives', 'liveSignals');
  a.av(1000);
  a.pulso({ noCentro: true });
  a.q('place', 'choicePolicyIssue', 'choiceWindow', 'autoHuntSnapshot', 'safeToHibernate', 'safeToReload');
  a.op('choicePolicyIssue', 1);
  a.av(1000);
  a.pulso({ noCentro: false });
  a.q('place', 'autoHuntSnapshot', 'safeToHibernate');
  a.op('choicePolicyIssue', 1);
  a.av(1000);
  a.pulso({ torre: null, huntSlug: 'cave' });
  a.q('place', 'hunt', 'tower', 'choiceWindow', 'choiceFields', 'autoHuntSnapshot', 'choiceBlocksSwap');
  a.op('choicePolicyIssue', 1);
  a.op('choiceFields');
  a.av(1000);
  a.op('onFrame', P({ t: 'batalha', ev: [
    { k: 'capturado', pokemon: { nome: 'Raro', level: 9, shiny: true, potencia: 5 } },
    { k: 'morte', quem: 'selvagem', drops: [
      { itemId: 70000, nome: 'Boss Token', qtd: 2 },
      { itemId: '70011', nome: 'x', qtd: 1 },
      { itemId: 123, nome: 'Ticket de Evento', qtd: 3 },
      { itemId: 123, nome: 'Pedra', qtd: 5 },
    ] },
  ] }));
  a.q('stats', 'nick', 'place', 'hunt', 'autoHuntSnapshot', 'probeAge');
  a.op('problem');
}));

// --- 2. purchaseText (função livre) ---
const compras = [];
function compra(entrada) {
  let saida = null, erro = false;
  try { saida = purchaseText(entrada); } catch (e) { erro = e instanceof TypeError; }
  compras.push({ entrada: entrada === undefined ? null : entrada, saida, erro });
}
for (const p of [
  { item: '1× Boss Token', qty: '2', price: 1234, currency: 'orbs' },
  { item: 'Boss Token', qty: 1, price: 0, currency: 'coins' },
  { item: '10 x Poção', qty: 3, price: 1234567, currency: 'gema' },
  { item: '3X Item', qty: 0.9, price: '99', currency: 'GEMS' },
  { item: '2 ×Item', qty: -5, price: -30, currency: 'diamantes' },
  { item: '1x   Item com controle\u0001 e espaços  ', qty: 4, price: 1000000, currency: 'Diamante' },
  { item: '5×', qty: 1, price: 10, currency: 'orbs' },
  { item: 'x5 Item', qty: 1, price: 10, currency: null },
  { item: 123, qty: 'abc', price: 'abc', currency: 5 },
  { item: null, qty: null, price: null, currency: 'orb' },
  { item: 'Ácaí 😀 ' + 'z'.repeat(60), qty: 2, price: 12.5, currency: 'gemas' },
  { item: '1 ×\tTab', qty: 2, price: 50, currency: 'orbes' },
  { item: '1× 2× Item', qty: 2, price: 5, currency: ['orbs'] },
  { item: ' 3 x Item', qty: 2, price: 5, currency: 'Gemas' },
  { item: '3 x', qty: 2, price: 5, currency: 'gems' },
  { item: '3 xItem', qty: '1e21', price: 1e21, currency: 'orb' },
  { item: '😀'.repeat(20), qty: 1, price: 5.9, currency: 'diamante' },
  { item: 'z'.repeat(100), qty: 1, price: '5', currency: 'orbs' },
  { item: '  9 ×  Poção  ', qty: 2, price: 10, currency: null },
  null,
  'texto',
  42,
  true,
  [],
  {},
]) compra(p);

// --- 3. quadros inválidos ---
roteiros.push(criar('quadros invalidos', a => {
  for (const payload of [null, 1, true, [], {}, { t: 'welcome' }]) a.op('onFrame', payload);
  for (const s of [
    '{"t":"pong"}', '{"t":"campo"}', '{"t":"campo.init"}', '{"t":"chat"}', '{"t":"chat.global"}',
    '{"t":"ranking"}', '{"t":"ranking.x"}', '{"t":"praca.salas"}', '{"t":"market"}', '{"t":"mercado"}',
    '{"t":"mercado.x"}', '{"t":"onlineUnicos"}', '{"t":"comunidade"}', '{"t":"amigos"}', '{"t":"comercio"}',
    '{"t":"chat-x"}', '{"t":"mercadoX!"}', ' {"t":"pong"}', '{"t":"vivo"}', '{"t":"campo.init ","x":1}',
    'not json', '[]', 'null', '123', '"x"', '{"t":""}', '{"t":5}', '{"t":"xyz"}',
    '{"t":"estado","estado":null}', '{"t":"estado","estado":[]}', '{"t":"estado","estado":5}',
    '{"t":"welcome","estado":"x"}', '{"t":"estado","estado":{}}', '{"t":"batalha","ev":null}',
    '{"t":"batalha","ev":{}}', '{"t":"batalha"}', '{"t":"drop.raro"}', '{"t":"lendario.captura"}',
    '{"t":"torre"}', '{"t":"torre","info":null}', '{"t":"torre","info":[]}',
  ]) a.op('onFrame', s);
  a.q('stats', 'place', 'hunt', 'nick', 'typeChart');
}));

// --- 4. relógio ---
for (const [nome, handshake, server] of [
  ['relogio sem handshake', undefined, T0 + 500],
  ['relogio carimbo ausente', T0 - 1000, undefined],
  ['relogio carimbo nulo', T0 - 1000, null],
  ['relogio carimbo texto', T0 - 1000, '1000'],
  ['relogio carimbo zero', T0 - 1000, 0],
  ['relogio carimbo negativo', T0 - 1000, -5],
  ['relogio carimbo fracao', T0 - 1000, 1.5],
  ['relogio carimbo 2^53', T0 - 1000, 2 ** 53],
  ['relogio carimbo booleano', T0 - 1000, true],
]) {
  roteiros.push(criar(nome, a => {
    a.op('socketOpened');
    if (handshake !== undefined) a.op('choiceHandshake', handshake);
    const estado = estadoCompleto({ servidorAgora: server });
    if (server === undefined) delete estado.servidorAgora;
    a.op('onFrame', welcome(estado));
    a.q('choiceClockIssue', 'choiceClock', 'choiceFields', 'stats');
    a.av(1000);
    a.pulso({ level: 50 });
    a.q('choiceClockIssue', 'choiceClock');
  }));
}
for (const [nome, handshake] of [
  ['relogio span negativo', T0 + 1],
  ['relogio span zero', T0],
  ['relogio span 2500', T0 - 2500],
  ['relogio span 1500', T0 - 1500],
  ['relogio span 2000', T0 - 2000],
  ['relogio span 2000.1', T0 - 2000.1],
]) {
  roteiros.push(criar(nome, a => {
    a.op('socketOpened');
    a.op('choiceHandshake', handshake);
    a.op('onFrame', welcome());
    a.q('choiceClockIssue', 'choiceClock', 'choiceFields', 'stats');
  }));
}
roteiros.push(criar('relogio confirma e diverge', a => {
  a.connect();
  a.q('choiceClock');
  a.av(1000);
  a.pulso({ level: 43 }); // delta = -250, renova confirmedAt
  a.q('choiceClock');
  a.av(1000);
  a.pulso({ servidorAgora: SERV(a.agora) - 3000, level: 44 }); // |delta| > erro+1500
  a.q('choiceClockIssue', 'choiceClock');
}));
roteiros.push(criar('relogio divergencia no limite', a => {
  // erro inicial = 500; delta = -(500 + 1500) = -2000 exato (não diverge)
  a.connect();
  a.av(1000);
  a.pulso({ servidorAgora: a.agora - 2000 + 1000, level: 43 });
  a.q('choiceClock');
}));
roteiros.push(criar('relogio servidor ignorado', a => {
  a.connect();
  a.av(1000);
  a.pulso({ servidorAgora: a.agora + 1000 + 0.5 }); // não inteiro: não renova
  a.q('choiceClock');
  a.av(1000);
  a.pulso({ servidorAgora: T0 + 1500 }); // <= lastServer: não renova
  a.q('choiceClock');
  a.av(29000 * 1000); // ainda dentro dos 30 min desde o welcome
  a.q('choiceClockIssue', 'choiceClock');
}));
roteiros.push(criar('relogio expira', a => {
  a.connect();
  a.av(1800000);
  a.q('choiceClockIssue', 'choiceClock'); // idade == TTL: ainda vale
  a.av(1);
  a.q('choiceClockIssue', 'choiceClock'); // > TTL: expirado
}));
roteiros.push(criar('relogio salto monotono', a => {
  a.connect();
  a.av(1000, 1251);
  a.q('choiceClockIssue', 'choiceClock');
}));
roteiros.push(criar('relogio salto no limite', a => {
  a.connect();
  a.av(1000, 1250);
  a.q('choiceClockIssue', 'choiceClock');
}));
roteiros.push(criar('relogio volta', a => {
  a.connect();
  a.av(-1000, -1000);
  a.q('choiceClockIssue', 'choiceClock');
}));

// --- 5. equipe e escolha ---
roteiros.push(criar('equipe inicial', a => {
  a.connect();
  a.op('choicePolicyIssue', 1);
  a.op('choicePolicyIssue', 2);
  a.op('choicePolicyIssue', 3);
  a.op('choicePolicyInput', 1);
  a.op('choicePolicyInput', 2);
  a.q('team', 'mobileReading', 'choiceFields', 'choiceWindow', 'tower');
}));
roteiros.push(criar('equipe pkMud', a => {
  a.connect();
  a.av(1000);
  a.pulso({ pkMud: [{ id: 2, slot: null }] });
  a.op('choicePolicyIssue', 2);
  a.op('choicePolicyInput', 2);
  a.op('choicePolicyInput', 1);
  a.q('team', 'mobileReading');
  a.av(1000);
  a.pulso({ pkMud: [{ id: 3 }] }); // sem slot: hasTeam falso
  a.op('choicePolicyIssue', 1);
  a.q('team');
  a.av(1000);
  a.pulso({ pokemons: [pkm(1, 1), pkm(2, 2), pkm(3, 3)] });
  a.op('choicePolicyIssue', 1);
  a.av(1000);
  a.pulso({ pkMud: [{ id: 2, slot: '5', hp: 0 }] });
  a.q('team', 'choicePolicyInput');
  a.op('choicePolicyInput', 2);
}));
roteiros.push(criar('equipe pkParcial', a => {
  a.connect();
  a.av(1000);
  a.pulso({ pkParcial: [{ id: 1, hp: 0 }] });
  a.q('team', 'mobileReading');
  a.op('choicePolicyInput', 1);
  a.av(1000);
  a.pulso({ pkParcial: [{ id: 1, hp: 25, maxHp: 90, level: 77, poder: 'x', speciesId: 5, slot: 9 }] });
  a.op('choicePolicyInput', 1);
  a.av(1000);
  a.pulso({ pkParcial: [{ id: 2, slot: null }] });
  a.op('choicePolicyIssue', 2);
  a.op('choicePolicyInput', 1);
  a.av(1000);
  a.pulso({ pkParcial: [{ id: 99, slot: 1 }] });
  a.op('choicePolicyIssue', 1);
  a.av(1000);
  a.pulso({ pkParcial: null });
  a.op('choicePolicyIssue', 1);
  a.av(1000);
  a.pulso({ pkParcial: 'x' });
  a.op('choicePolicyIssue', 1);
  a.av(1000);
  a.pulso({ pkParcial: [{ id: '1' }] });
  a.op('choicePolicyIssue', 1);
  a.av(1000);
  a.pulso({ pkParcial: [{ id: 1 }] });
  a.op('choicePolicyIssue', 1);
  a.op('choicePolicyInput', 1);
  a.av(1000);
  a.pulso({ pkFora: [1, '2', 3, null] });
  a.q('team');
  a.op('choicePolicyIssue', 1);
  a.op('choicePolicyIssue', 2);
}));
const equipesInvalidas = [
  ['duplicada', [pkm(1, 1), pkm(2, 2), pkm(2, 3)]],
  ['id texto', [pkm(1, 1), { ...pkm(2, 2), id: '2' }]],
  ['id zero', [pkm(1, 1), { ...pkm(2, 2), id: 0 }]],
  ['id negativo', [pkm(1, 1), { ...pkm(2, 2), id: -1 }]],
  ['id fracao', [pkm(1, 1), { ...pkm(2, 2), id: 1.5 }]],
  ['id grande', [pkm(1, 1), { ...pkm(2, 2), id: 2 ** 53 }]],
  ['sem id', [pkm(1, 1), { slot: 2 }]],
  ['id nulo', [pkm(1, 1), { ...pkm(2, 2), id: null }]],
  ['sem slot', [pkm(1, 1), { id: 2 }]],
  ['primitivo nulo', [pkm(1, 1), null]],
  ['primitivo numero', [pkm(1, 1), 7]],
  ['lista aninhada', [pkm(1, 1), [2]]],
  ['vazia', []],
  ['nao lista', 'x'],
];
for (const [nome, pokemons] of equipesInvalidas) {
  roteiros.push(criar('equipe ' + nome, a => {
    a.connect();
    a.av(1000);
    a.pulso({ pokemons });
    a.op('choicePolicyIssue', 1);
    a.op('choicePolicyInput', 1);
    a.q('team', 'mobileReading', 'choiceFields');
  }));
}
roteiros.push(criar('equipe lista nao lista no delta', a => {
  a.connect();
  a.av(1000);
  a.pulso({ pokemons: null });
  a.op('choicePolicyIssue', 1);
  a.q('team');
  a.av(1000);
  a.pulso({ pokemons: { 0: pkm(1, 1) } });
  a.op('choicePolicyIssue', 1);
  a.q('team');
  a.av(1000);
  a.pulso({ cheio: true, pokemons: [pkm(1, 1)], torre: { andar: 3, alvo: 10, escolha: { ate: T0 + 900000, tipo: 'normal' } } });
  a.op('choicePolicyIssue', 1);
  a.q('team', 'entradaEstoque', 'mobileReading');
}));

const torresVariantes = [
  ['torre ausente', undefined],
  ['torre nula', null],
  ['torre primitiva', 7],
  ['andar zero', { andar: 0, alvo: 10, escolha: { ate: T0 + 900000, tipo: 'normal' } }],
  ['andar negativo', { andar: -1, alvo: 10, escolha: { ate: T0 + 900000, tipo: 'normal' } }],
  ['andar fracao', { andar: 1.5, alvo: 10, escolha: { ate: T0 + 900000, tipo: 'normal' } }],
  ['andar texto', { andar: '3', alvo: 10, escolha: { ate: T0 + 900000, tipo: 'normal' } }],
  ['alvo igual', { andar: 3, alvo: 3, escolha: { ate: T0 + 900000, tipo: 'normal' } }],
  ['alvo menor', { andar: 5, alvo: 3, escolha: { ate: T0 + 900000, tipo: 'normal' } }],
  ['alvo texto', { andar: 3, alvo: '10', escolha: { ate: T0 + 900000, tipo: 'normal' } }],
  ['escolha nula', { andar: 3, alvo: 10, escolha: null }],
  ['prazo zero', { andar: 3, alvo: 10, escolha: { ate: 0, tipo: 'normal' } }],
  ['prazo negativo', { andar: 3, alvo: 10, escolha: { ate: -1, tipo: 'normal' } }],
  ['prazo fracao', { andar: 3, alvo: 10, escolha: { ate: 1.5, tipo: 'normal' } }],
  ['prazo texto', { andar: 3, alvo: 10, escolha: { ate: '5', tipo: 'normal' } }],
  ['aoe valido', { andar: 3, alvo: 10, escolha: { ate: T0 + 900000, tipo: 'chefe' }, aoe: [1, 2] }],
  ['aoe vazio', { andar: 3, alvo: 10, escolha: { ate: T0 + 900000, tipo: 'chefe' }, aoe: [] }],
  ['aoe invalido', { andar: 3, alvo: 10, escolha: { ate: T0 + 900000, tipo: 'chefe' }, aoe: [1, '-2'] }],
  ['aoe nao lista', { andar: 3, alvo: 10, escolha: { ate: T0 + 900000, tipo: 'chefe' }, aoe: 3 }],
  ['sem tipo', { andar: 3, alvo: 10, escolha: { ate: T0 + 900000 } }],
];
for (const [nome, torre] of torresVariantes) {
  roteiros.push(criar('torre ' + nome, a => {
    a.connect();
    a.av(1000);
    if (torre === undefined) {
      a.op('onFrame', P({ t: 'estado', estado: { servidorAgora: SERV(a.agora), cheio: true, noCentro: false, nick: 'Ana', pokemons: [pkm(1, 1), pkm(2, 2)], escolha: undefined } }));
    } else {
      a.pulso({ torre, noCentro: false });
    }
    a.q('choiceWindow', 'choiceFields', 'choiceBlocksSwap', 'tower', 'autoHuntSnapshot', 'safeToHibernate');
    a.op('choicePolicyIssue', 1);
    a.op('choicePolicyInput', 1);
  }));
}
roteiros.push(criar('torre noCentro variantes', a => {
  a.connect();
  for (const [i, noCentro] of [true, 0, null, 'x', false, undefined].entries()) {
    a.av(1000);
    const extra = { noCentro };
    if (noCentro === undefined) delete extra.noCentro;
    a.pulso(extra);
    a.q('place', 'choiceWindow', 'choiceFields', 'autoHuntSnapshot');
    a.op('choicePolicyIssue', 1);
  }
}));
roteiros.push(criar('piso de recompensa', a => {
  a.connect();
  a.op('choiceBlocksSwap');
  a.av(1000);
  a.op('onFrame', P({ t: 'batalha', ev: [{ k: 'torreLimpo', andar: 3, escolha: {}, ultimo: false }] }));
  a.q('choiceBlocksSwap', 'autoHuntSnapshot');
  a.av(1000);
  a.op('onFrame', P({ t: 'batalha', ev: [{ k: 'torreLimpo', andar: 2, escolha: {} }] }));
  a.op('choiceBlocksSwap');
  a.av(1000);
  a.pulso({ torre: { andar: 4, alvo: 10, escolha: { ate: T0 + 900000, tipo: 'normal' } } });
  a.op('choiceBlocksSwap');
  a.av(1000);
  a.op('onFrame', P({ t: 'batalha', ev: [
    { k: 'torreLimpo', andar: 4, escolha: {}, ultimo: true },
    { k: 'torreLimpo', andar: 4, escolha: {} },
  ] }));
  a.op('choiceBlocksSwap');
  a.av(1000);
  a.pulso({ torre: { andar: 4, alvo: 10, escolha: { ate: T0 + 900000, tipo: 'normal' } } });
  a.op('choiceBlocksSwap');
  a.av(1000);
  a.pulso({ torre: { andar: 3, alvo: 10, escolha: { ate: T0 + 900000, tipo: 'normal' } } });
  a.op('choiceBlocksSwap');
  a.av(1000);
  a.op('onFrame', P({ t: 'batalha', ev: [
    { k: 'torreLimpo', andar: 3, ultimo: false },
    { k: 'torreLimpo', andar: 3.5, escolha: {}, ultimo: false },
    { k: 'torreLimpo', andar: 3, escolha: {}, ultimo: 0 },
  ] }));
  a.op('choiceBlocksSwap');
  a.av(1000);
  a.op('reset');
  a.op('choiceBlocksSwap');
  a.q('choiceWindow', 'autoHuntSnapshot');
}));
roteiros.push(criar('torre rotacao', a => {
  a.connect();
  for (const info of [5, '7', 0, null, 'abc', 2 ** 53, 3.5, undefined, {}]) {
    a.av(1000);
    const msg = { t: 'torre' };
    if (info !== undefined) msg.info = { rotacao: info };
    a.op('onFrame', P(msg));
    a.q('tower');
  }
  a.av(1000);
  a.op('onFrame', P({ t: 'torre', info: null }));
  a.q('tower');
  a.op('onFrame', P({ t: 'torre', info: [] }));
  a.q('tower');
}));

// --- 6. lugares, problemas, leituras ---
roteiros.push(criar('lugares', a => {
  a.connect();
  const variantes = [
    ['torre', { torre: { andar: 1, alvo: 5, escolha: { ate: T0 + 900000, tipo: 'normal' } }, noCentro: false }],
    ['centro', { noCentro: true }],
    ['arena', { boss: { arena: true }, torre: null }],
    ['mistico', { mistico: 1 }],
    ['safari', { safari: { dentro: true } }],
    ['casa', { casa: { dentro: true } }],
    ['hunt', { huntSlug: 'mata' }],
    ['outro', { nick: 'Ana' }],
  ];
  for (const [nome, campos] of variantes) {
    a.av(1000);
    a.pulso({ cheio: true, ...campos });
    a.q('place', 'placeFor', 'hunt', 'safeToHibernate', 'safeToReload', 'autoHuntSnapshot', 'choiceWindow',
      'appLives', 'liveSignals', 'inCenter', 'tower', 'choiceBlocksSwap');
  }
  a.av(1000);
  a.op('setProbe', { inGame: false });
  a.q('place', 'placeFor', 'safeToHibernate', 'safeToReload', 'autoHuntSnapshot', 'problem', 'nick');
  a.av(1000);
  a.op('setProbe', { inGame: true, taken: true });
  a.q('place', 'safeToHibernate', 'safeToReload', 'autoHuntSnapshot', 'problem');
  a.av(1000);
  a.op('setProbe', { inGame: true, taken: false });
  a.q('place', 'safeToReload', 'problem', 'probeAge', 'autoHuntSnapshot');
}));
roteiros.push(criar('problemas e probe', a => {
  a.connect();
  a.op('probeAge');
  a.op('problem');
  a.av(1000);
  a.op('setProbe', { inGame: true, taken: true });
  a.q('problem', 'autoHuntSnapshot');
  a.av(1000);
  a.op('setProbe', { inGame: true, taken: false, alert: 'Aviso\u0001  com   espaços  ' + 'x'.repeat(100) });
  a.q('problem', 'autoHuntSnapshot');
  a.av(1000);
  a.op('setProbe', { inGame: false, alert: null });
  a.q('problem', 'place', 'autoHuntSnapshot');
  a.av(1000);
  a.op('setProbe', null);
  a.op('setProbe', 5);
  a.op('setProbe', true);
  a.q('problem', 'probeAge');
  a.av(1000);
  a.op('setProbe', {});
  a.q('problem', 'place', 'vote', 'nick');
  a.av(1000);
  a.op('setProbe', { inGame: true, vote: true, nick: '  Bia  ' });
  a.q('problem', 'vote', 'nick', 'probeAge', 'summary');
  a.av(1000);
  a.op('setProbe', { inGame: true, vote: 0, nick: 42 });
  a.q('vote', 'nick');
}));
roteiros.push(criar('problema offline e silencio', a => {
  a.connect();
  a.av(1000);
  a.op('setProbe', { inGame: true });
  a.av(59000);
  a.q('problem'); // 60000 desde o fechamento? ainda aberto
  a.av(1000);
  a.op('socketClosed');
  a.q('problem', 'safeToHibernate', 'liveSignals', 'appLives', 'entradaEstoque', 'choiceClockIssue');
  a.av(60000);
  a.q('problem'); // agora - fechado == 60000: ainda não
  a.av(1);
  a.q('problem');
  a.av(60000);
  a.op('onFrame', P({ t: 'pong' })); // socket fechado; lastFrameAt muda
  a.q('problem');
}));
roteiros.push(criar('problema silencio hunt', a => {
  a.connect();
  a.op('setProbe', { inGame: true });
  a.av(120000);
  a.q('problem');
  a.av(1);
  a.q('problem');
}));
roteiros.push(criar('problema parado no centro', a => {
  a.connect();
  a.av(1000);
  a.pulso({ cheio: true, noCentro: true, nick: 'Ana', pokemons: [pkm(1, 1)] });
  a.op('setProbe', { inGame: true });
  a.q('place', 'problem');
  a.av(60000);
  a.op('onFrame', P({ t: 'pong' }));
  a.q('problem'); // 60000 desde placeSince: ainda não
  a.op('problem', { stuckMs: 60000 });
  a.av(1);
  a.op('onFrame', P({ t: 'pong' }));
  a.q('problem'); // default 180000
  a.op('problem', { stuckMs: 60000 });
  a.av(120000);
  a.op('onFrame', P({ t: 'pong' }));
  a.q('problem'); // 180001 desde placeSince: parado
  a.op('problem', { stuckMs: 1000, silentMs: 999999, idleMs: 1 });
  a.q('autoHuntSnapshot');
  a.av(1000);
  a.op('onFrame', P({ t: 'pong' }));
  a.q('problem', 'problem');
}));
roteiros.push(criar('problema sem abates e ritmo', a => {
  a.connect(estadoHunt());
  a.op('setProbe', { inGame: true, session: { abates: 100, ms: 1000, xpTreinador: 500, gold: 200, capturas: 3, shinies: 1, shiniesVistos: 9, bossTokens: 2, fragChave: '1', tmPeca: 0, ticketMistico: 4 } });
  a.q('summary', 'mobileReading', 'pace', 'idleFor', 'autoHuntSnapshot');
  a.av(30 * 60000);
  a.op('onFrame', P({ t: 'pong' }));
  a.op('setProbe', { inGame: true, session: { abates: 130, ms: 1800000 } });
  a.q('summary', 'pace', 'idleFor', 'autoHuntSnapshot');
  a.av(31 * 60000);
  a.op('onFrame', P({ t: 'pong' }));
  a.op('setProbe', { inGame: true, session: { abates: 160, ms: 3600000 } });
  a.q('pace', 'idleFor', 'summary', 'problem');
  a.av(13 * 60000);
  a.op('onFrame', P({ t: 'pong' }));
  a.op('setProbe', { inGame: true, session: { abates: 160, ms: 4000000 } });
  a.q('pace', 'idleFor', 'problem'); // 61 min desde o primeiro aumento
  a.av(20 * 60000);
  a.op('onFrame', P({ t: 'pong' }));
  a.op('setProbe', { inGame: true, session: { abates: 160, ms: 5000000 } });
  a.q('pace', 'idleFor', 'problem'); // agora - primeira >= 74min
  a.av(1000);
  a.op('setProbe', { inGame: true, session: { abates: 150, ms: 5100000 } }); // caiu: zera amostras
  a.q('pace', 'idleFor', 'summary');
  a.av(1000);
  a.op('setProbe', { inGame: true, session: { abates: 155, ms: 5200000 } });
  a.av(1000);
  a.op('setProbe', { inGame: true, session: { abates: 160, ms: 5300000 } });
  a.q('pace');
  a.av(1000);
  a.op('setProbe', { inGame: true, session: { abates: 170, ms: 5100000 } }); // ms caiu: zera
  a.q('pace', 'idleFor');
}));
roteiros.push(criar('problema sem abates parado', a => {
  a.connect(estadoHunt());
  a.q('place');
  a.op('setProbe', { inGame: true, session: { abates: 10, ms: 1000 } });
  a.av(60000);
  a.op('onFrame', P({ t: 'pong' }));
  a.op('setProbe', { inGame: true, session: { abates: 10, ms: 2000 } });
  a.q('idleFor', 'problem', 'pace');
  a.av(540000);
  a.op('onFrame', P({ t: 'pong' }));
  a.q('problem'); // idleFor 600000 > 480000
  a.op('problem', { idleMs: 600000 });
  a.op('setProbe', { inGame: true, session: { abates: 10, ms: 3000 } });
  a.q('problem', 'idleFor', 'autoHuntSnapshot');
  a.av(1);
  a.op('setProbe', { inGame: true, session: { abates: 11, ms: 4000 } });
  a.q('idleFor', 'problem');
}));
roteiros.push(criar('estoque leitura fresca', a => {
  a.connect();
  a.q('entradaEstoque');
  a.av(120000);
  a.q('entradaEstoque', 'mobileReading');
  a.av(1);
  a.q('entradaEstoque');
  a.av(1000);
  a.pulso({ automation: false });
  a.q('entradaEstoque', 'mobileReading');
  a.av(120000);
  a.q('entradaEstoque');
  a.av(1);
  a.q('entradaEstoque');
  // null não renova
  a.op('reset');
  a.connect();
  a.av(100000);
  a.pulso({ balls: null });
  a.q('entradaEstoque');
  a.av(20001);
  a.q('entradaEstoque');
  a.av(1000);
  a.pulso({ balls: 7 });
  a.q('entradaEstoque');
}));
roteiros.push(criar('estoque sem welcome', a => {
  a.op('socketOpened');
  a.op('onFrame', delta(a.agora, { balls: 5, items: 2, automation: true }));
  a.q('entradaEstoque', 'mobileReading', 'appLives', 'liveSignals', 'choiceWindow');
  a.op('setProbe', { inGame: true, session: { abates: 5, ms: 1000 } });
  a.q('summary', 'mobileReading');
}));
roteiros.push(criar('vidas e kick', a => {
  a.connect();
  a.q('lives', 'appLives', 'liveSignals', 'kick');
  a.av(120000);
  a.q('appLives', 'liveSignals', 'entradaEstoque');
  a.av(1);
  a.q('appLives', 'liveSignals', 'entradaEstoque');
  a.av(1000);
  a.pulso({ twitch: { oficiais: [
    { login: 'AbC', aoVivo: true, ativo: true, espectadores: 0 },
    { login: 'abc', aoVivo: true, ativo: true, espectadores: 1 },
    { login: 'ab', aoVivo: true, ativo: true, espectadores: 1 },
    { login: 'a_b-c', aoVivo: true, ativo: true, espectadores: 1 },
    { login: 'ab.c', aoVivo: true, ativo: true, espectadores: 1 },
  ] }, kick: { oficiais: [
    { slug: 'XYZ', aoVivo: true, ativo: true, espectadores: 2.5 },
    { slug: 'xy', aoVivo: true, ativo: true, espectadores: -1 },
    { slug: 'x_y-z', aoVivo: true, ativo: false, espectadores: 4 },
    { slug: 'x.y', aoVivo: true, ativo: true, espectadores: 4 },
    { slug: 'a'.repeat(26), aoVivo: true, ativo: true, espectadores: 4 },
  ] }, noCentro: false });
  a.q('lives', 'appLives', 'liveSignals');
  for (const kick of [
    { login: 'Canal.Teste_1', vinculado: true, pct: '12', bonus: { xp: '100', captura: 200, shiny: null } },
    { login: 'ab', vinculado: null, pct: 0, bonus: { xp: false, captura: 'x', shiny: 3.5 } },
    { login: 'INVALIDO!', vinculado: false, bonus: null },
    { login: 'x'.repeat(41), vinculado: 0 },
    { login: 'ok_name', vinculado: 'sim', bonus: { xp: 1, captura: 2, shiny: 3 } },
    null, 'texto', 5, [], {}, { login: null, vinculado: null },
    { login: 'abc', vinculado: 'false', pct: -3, bonus: { xp: null, captura: 'Infinity', shiny: '' } },
  ]) {
    a.av(1000);
    a.pulso({ kick });
    a.q('kick');
  }
  a.av(1000);
  a.pulso({ twitch: null, kick: null });
  a.q('lives', 'appLives', 'liveSignals', 'kick');
}));
roteiros.push(criar('socket e reset', a => {
  a.op('socketOpened');
  a.q('connectionId', 'choiceWindow', 'safeToHibernate', 'autoHuntSnapshot');
  a.op('choiceHandshake', T0 - 1000);
  a.op('onFrame', welcome());
  a.op('setProbe', { inGame: true, nick: 'Ana', session: { abates: 1, ms: 500 } });
  a.q('probeAge', 'nick', 'mobileReading', 'entradaEstoque');
  a.av(1000);
  a.op('socketClosed');
  a.q('connectionId', 'place', 'hunt', 'choiceWindow', 'safeToHibernate', 'safeToReload', 'autoHuntSnapshot',
    'entradaEstoque', 'mobileReading', 'liveSignals', 'appLives', 'choiceClockIssue', 'probeAge');
  a.op('choicePolicyIssue', 1);
  a.av(1000);
  a.op('socketOpened');
  a.q('connectionId', 'choiceWindow', 'autoHuntSnapshot', 'choiceClockIssue');
  a.op('choiceHandshake', a.agora - 500);
  a.op('onFrame', welcome(estadoCompleto({ servidorAgora: a.agora + 100 })));
  a.q('connectionId', 'entradaEstoque', 'mobileReading', 'choiceClock');
  a.av(2000);
  a.op('reset');
  a.q('connectionId', 'place', 'hunt', 'nick', 'choiceWindow', 'choiceClockIssue', 'safeToHibernate',
    'safeToReload', 'autoHuntSnapshot', 'entradaEstoque', 'mobileReading', 'liveSignals', 'appLives',
    'probeAge', 'stats', 'team', 'tower', 'inCenter', 'activeId', 'typeChart', 'amplification');
  a.op('setProbe', { inGame: true, nick: 'Nova' });
  a.q('nick', 'placeFor', 'problem', 'probeAge');
}));
roteiros.push(criar('batalha detalhada', a => {
  a.connect();
  a.av(1000);
  a.op('onFrame', P({ t: 'batalha', ev: [
    { k: 'capturado', pokemon: { nome: '  Shiny Um ', level: '7', shiny: true, potencia: '5' } },
    { k: 'capturado', pokemon: { nome: 'Um', level: 7, shiny: 1, potencia: 4 } },
    { k: 'capturado', pokemon: { nome: 'Texto', level: 1, shiny: '1', potencia: 0 } },
    { k: 'capturado', pokemon: { nome: 'Zero', level: 1, shiny: 0 } },
    { k: 'capturado', pokemon: {} },
    { k: 'capturado', pokemon: 'primitivo' },
    { k: 'capturado' },
    null,
    7,
    { k: 'morte', quem: 'selvagem', drops: [
      { itemId: 70000, nome: 'Boss Token', qtd: 1 },
      { itemId: 70011, nome: 'x', qtd: '3' },
      { itemId: '70012', nome: 'y', qtd: 0 },
      { itemId: 59194, qtd: 2 },
      { itemId: 40530, nome: 'z', qtd: 1 },
      { itemId: 123, nome: 'Ticket de Evento', qtd: 2 },
      { itemId: 124, nome: 'OSSO', qtd: 1 },
      { itemId: 125, nome: 'TM Disk Azul', qtd: 1 },
      { itemId: 126, nome: 'fragmento', qtd: 1 },
      { itemId: 127, nome: 'Egg', qtd: 1 },
      { itemId: 128, nome: 'Ovo', qtd: 1 },
      { itemId: 129, nome: 'Pedra', qtd: 1 },
      { itemId: 130, nome: null, qtd: 1 },
      null, 5, { nome: 'Bone' },
    ] },
    { k: 'morte', quem: 'jogador', drops: [{ itemId: 70000 }] },
    { k: 'morte' },
  ] }));
  a.q('stats');
  a.av(1000);
  a.op('onFrame', P({ t: 'drop.raro', nick: 'ANA', tipo: 'casa', raridade: '  Lendário\u0001  ' }));
  a.op('onFrame', P({ t: 'drop.raro', nick: 'ana', tipo: 'bicicleta', raridade: 'comum' }));
  a.op('onFrame', P({ t: 'drop.raro', nick: 'bia', tipo: 'casa' }));
  a.op('onFrame', P({ t: 'drop.raro', nick: 42, tipo: 'casa' }));
  a.op('onFrame', P({ t: 'drop.raro', tipo: 'casa' }));
  a.op('onFrame', P({ t: 'lendario.captura', nick: 'Ana', pokemon: { nome: 'Mewdois' } }));
  a.op('onFrame', P({ t: 'lendario.captura', nick: 'bia', pokemon: { nome: 'Outro' } }));
  a.op('onFrame', P({ t: 'lendario.captura', nick: 'ana' }));
  a.op('onFrame', P({ t: 'lendario.captura', nick: 'ana', pokemon: 5 }));
  a.av(1000);
  a.pulso({ nick: 42 });
  a.op('onFrame', P({ t: 'drop.raro', nick: 42, tipo: 'casa' }));
  a.op('onFrame', P({ t: 'lendario.captura', nick: '42', pokemon: {} }));
  a.av(1000);
  a.pulso({ nick: null });
  a.op('onFrame', P({ t: 'drop.raro', nick: 42 }));
  a.op('onFrame', P({ t: 'lendario.captura', nick: '' }));
  a.q('nick', 'stats', 'gravacoes' === 'x' ? 'stats' : 'stats');
}));
roteiros.push(criar('resumo e sessoes', a => {
  a.connect();
  for (const session of [
    { ms: 0, abates: 0, xpTreinador: 0, gold: 0, capturas: 0, shinies: 0, shiniesVistos: 0 },
    { ms: 'x', abates: -1, xpTreinador: '100', gold: 50, capturas: 2.9, shinies: 1, shiniesVistos: 3 },
    { ms: 60000, xpTreinador: 120, gold: 60 },
    { ms: 3600000, xpTreinador: 3600, gold: 1800, bossTokens: '2', fragChave: null, tmPeca: 3 },
    { ms: 1800000, xpTreinador: null, gold: 100.5 },
    [], 'x', 5, true, null,
  ]) {
    a.av(1000);
    a.op('setProbe', { inGame: true, session });
    a.q('summary', 'mobileReading');
  }
  a.op('setProbe', { inGame: true });
  a.q('summary', 'mobileReading');
}));
roteiros.push(criar('time grande', a => {
  const many = [];
  for (let i = 1; i <= 7; i++) many.push(pkm(i, i));
  a.connect(estadoCompleto({ pokemons: many }));
  a.op('setProbe', { inGame: true });
  a.q('mobileReading', 'team');
  a.av(1000);
  a.pulso({ pokemons: many.slice(0, 6) });
  a.q('mobileReading');
  a.av(1000);
  a.pulso({ cheio: true, noCentro: false, torre: { andar: 2, alvo: 9, escolha: { ate: T0 + 900000, tipo: 'normal' } }, pokemons: many.slice(0, 6).map((p, i) => ({ ...p, slot: i % 2 ? 1 : 1 })) });
  a.q('team', 'mobileReading', 'choicePolicyInput');
  a.op('choicePolicyInput', 1);
}));
roteiros.push(criar('headless welcome sem estado', a => {
  a.op('socketOpened');
  a.op('choiceHandshake', T0 - 1000);
  a.op('onFrame', P({ t: 'welcome' }));
  a.q('choiceClock', 'choiceClockIssue', 'entradaEstoque', 'place', 'mobileReading', 'choiceWindow', 'stats');
  a.op('onFrame', P({ t: 'welcome', estado: [] }));
  a.q('stats', 'place', 'choiceWindow', 'entradaEstoque');
  a.op('onFrame', P({ t: 'welcome', estado: null }));
  a.q('stats', 'place');
  a.op('onFrame', P({ t: 'welcome', estado: { noCentro: false, huntSlug: 5, torre: { andar: 3, alvo: 10, escolha: { ate: T0 + 900000, tipo: 'normal' } }, pokemons: [] } }));
  a.q('place', 'hunt', 'entradaEstoque', 'mobileReading', 'choicePolicyIssue', 'stats');
  a.op('choicePolicyIssue', 1);
}));


// --- 7. roteiros aleatórios determinísticos (mesma semente = mesma fixture) ---
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
for (let seed = 1; seed <= 20; seed++) {
  roteiros.push(criar('fuzz ' + seed, a => {
    const rnd = mulberry32(seed * 7919 + 17);
    const chance = p => rnd() < p;
    const pick = arr => arr[Math.floor(rnd() * arr.length)];
    const inteiro = (min, max) => min + Math.floor(rnd() * (max - min + 1));

    const membro = () => {
      const id = pick([1, 2, 3, 4, 5, 1.5, '2', 0, -1, null, 2 ** 53, 7]);
      const p = { id, nome: pick(['A', '  Bia  ', 'Ç', 5, null, 'x'.repeat(35)]) };
      if (chance(0.85)) p.slot = pick([1, 2, 3, 4, 0, -1, '2', null, 1.5]);
      if (chance(0.8)) p.speciesId = pick([10, 20, '30', null, 0]);
      if (chance(0.8)) p.level = pick([5, 10, '12', -1, 1.5, null]);
      if (chance(0.8)) p.hp = pick([0, 10, 50, '0', null, -3, 1.5]);
      if (chance(0.8)) p.maxHp = pick([50, 80, '50', null]);
      if (chance(0.8)) p.poder = pick([10, '20', null, 0, 2.5]);
      if (chance(0.6)) p.tipos = pick([['Fogo', 'Agua', 'Grama'], ['Fogo'], [], 'x', null, [1, null]]);
      if (chance(0.4)) p.tmElemental = pick(['fogo', 'ÁGUA', '', null, 0, 'x'.repeat(20)]);
      return p;
    };
    const listaEquipe = () => {
      const n = inteiro(0, 5);
      const lista = [];
      for (let i = 0; i < n; i++) lista.push(chance(0.85) ? membro() : pick([null, 7, [1]]));
      return lista;
    };
    const torre = () => pick([
      null,
      { andar: pick([0, 1, 2, 3, 12, 1.5, '3', null]), alvo: pick([0, 3, 10, 12, '10', null]), escolha: pick([null, { ate: pick([0, 1, 5000, 1.5, null]), tipo: pick(['normal', 'chefe', null]) }, {}]), aoe: pick([[1, 2], [], [1, '-2'], null, 'x']) },
      { andar: 3, alvo: 10, escolha: { ate: 99999999, tipo: 'normal' } },
      { andar: 1, alvo: 2, escolha: { ate: 5000 } },
      7,
    ]);
    const oficialTwitch = () => ({
      login: pick(['PokeTV', 'abc', 'ab', 'a_b', 'a-b', 'a.b', 'x'.repeat(26), 5, null]),
      aoVivo: pick([true, false, 1, 'sim']), ativo: pick([true, false, null, 0]),
      espectadores: pick([0, 1, 10, '20', -1, 1.5, null]),
    });
    const oficialKick = () => ({
      slug: pick(['Canal', 'xy', 'x', 'a_b-c', 'a.b', 'x'.repeat(26), 5, null]),
      aoVivo: pick([true, false, 1, 'sim']), ativo: pick([true, false, null, 0]),
      espectadores: pick([0, 2, '30', -1, 2.5, null]),
    });
    const estado = (paraWelcome) => {
      const e = {};
      if (chance(0.9)) e.servidorAgora = pick([a.agora + 1000, a.agora + 500, a.agora - 3000, a.agora + 1000.5, 0, null, 'x', 2 ** 53]);
      if (chance(0.5)) e.torre = torre();
      if (chance(0.4)) e.noCentro = pick([true, false, 0, null, 'x']);
      if (chance(0.35)) e.pokemons = chance(0.85) ? listaEquipe() : pick(['x', null, {}, { id: 1 }]);
      if (chance(0.25)) e.pkMud = pick([listaEquipe(), null, 'x']);
      if (chance(0.2)) e.pkParcial = pick([listaEquipe(), null, 'x', {}]);
      if (chance(0.15)) e.pkFora = pick([[1, 2, '3', null], [], 'x', null]);
      if (chance(0.3)) e.huntSlug = pick(['cave', 'mata', ' Cave ', 'x'.repeat(50), 'a-b', 5, null, 'bad slug']);
      if (chance(0.3)) e.nick = pick(['Ana', 'ANA', 42, null, '', { a: 1 }, '  Bia  ']);
      if (chance(0.25)) e.balls = pick([0, 5, '7', null, true]);
      if (chance(0.25)) e.items = pick([{ a: 1 }, 0, null, [2]]);
      if (chance(0.25)) e.automation = pick([true, false, 0, null]);
      if (chance(0.2)) e.kick = pick([{ login: 'abc', vinculado: true, pct: 3, bonus: { xp: 5, captura: '6', shiny: null } }, null, 'x', [], { login: 'AB', vinculado: null }, { login: 'ok_name', vinculado: false, budget: 1 }]);
      if (chance(0.15)) e.twitch = { oficiais: [oficialTwitch(), oficialTwitch()] };
      if (chance(0.15)) e.kick = e.kick || { oficiais: [oficialKick(), oficialKick()] };
      if (chance(0.15)) e.kick = e.kick && e.kick.oficiais ? e.kick : { oficiais: [oficialKick(), oficialKick()] };
      if (chance(0.1)) e.boss = pick([{ arena: true }, { arena: false }, null, 7]);
      if (chance(0.1)) e.mistico = pick([true, false, 1, null]);
      if (chance(0.1)) e.safari = pick([{ dentro: true }, { dentro: false }, null]);
      if (chance(0.1)) e.casa = pick([{ dentro: true }, { dentro: false }, null]);
      if (chance(0.1)) e.level = pick([5, '9', null, -1]);
      if (chance(0.1)) e.activeId = pick([1, 2, '1', null]);
      if (paraWelcome && chance(0.1)) e.cheio = pick([true, false, 1]);
      return e;
    };
    const evBatalha = () => {
      const k = pick(['capturado', 'morte', 'torreLimpo', 'outro', null]);
      if (k === 'capturado') return { k, pokemon: pick([
        { nome: 'P', level: pick([5, '7', null]), shiny: pick([true, 1, 1.5, '1', 0, false, null]), potencia: pick([5, 6, 4, '5', null]) },
        {}, 'x', null, 5, { nome: 'Q', shiny: true },
      ]) };
      if (k === 'morte') return { k, quem: pick(['selvagem', 'jogador', null]), drops: pick([
        [{ itemId: pick([70000, 70011, 123, '70012', 40530, null]), nome: pick(['Boss Token', 'Ticket', 'OSSO', 'Pedra', null, 5]), qtd: pick([1, 2, '3', 0, null]) }],
        [{ nome: 'fragmento' }], null, 'x', [], [null, 7],
      ]) };
      if (k === 'torreLimpo') return { k, andar: pick([3, 4, 2, 3.5, '3', null]), escolha: pick([{}, null, 0, []]), ultimo: pick([false, true, 0, undefined]) };
      return pick([null, 7, { k: null }]);
    };
    const quadratico = () => pick([
      'not json', '[]', 'null', '123', '"x"', '{"t":""}', '{"t":5}', '{"t":"pong"}',
      '{"t":"campo.init"}', '{"t":"chat.x"}', '{"t":"ranking"}', '{"t":"mercado.x"}',
      '{"t":"desconhecido"}', '{"t":"estado","estado":[]}', '{"t":"estado","estado":5}',
      null, 1, true, [], {}, { t: 'welcome' },
    ]);
    a.connect(estadoHunt());
    for (let passo = 0; passo < 110; passo++) {
      const r = rnd();
      const dt = chance(0.04) ? -inteiro(1, 5000) : chance(0.04) ? 1800000 + inteiro(0, 600000) : inteiro(0, 7000);
      let dm = dt;
      if (chance(0.08)) dm += inteiro(-1200, 1200);
      a.av(dt, dm);
      if (r < 0.36) {
        const s = rnd();
        if (s < 0.62) a.op('onFrame', P({ t: 'estado', estado: estado(false) }));
        else if (s < 0.78) a.op('onFrame', P({ t: 'welcome', estado: estado(true), ...(chance(0.3) ? { tabelaTipos: pick([{ a: 1 }, [1], 'x', null]) } : {}), ...(chance(0.3) ? { ampliacaoHunt: pick([2, '3', 0, -1, null, [2]]) } : {}) }));
        else if (s < 0.88) {
          const ev = []; const n = inteiro(0, 3);
          for (let i = 0; i < n; i++) ev.push(evBatalha());
          a.op('onFrame', P({ t: 'batalha', ev: pick([ev, ev, null, 'x', 5]) }));
        } else if (s < 0.92) a.op('onFrame', P({ t: 'drop.raro', nick: pick(['ana', 'ANA', 'bia', 42, null]), tipo: pick(['casa', 'x']), raridade: pick(['Lendário', '  x  ', 5, null]) }));
        else if (s < 0.96) a.op('onFrame', P({ t: 'lendario.captura', nick: pick(['ana', 'ANA', 'bia', '', null]), pokemon: pick([{ nome: 'Mew' }, null, 5, {}]) }));
        else if (s < 0.98) a.op('onFrame', P({ t: 'torre', info: pick([{ rotacao: pick([3, '4', 0, null, 2.5, 2 ** 53]) }, null, [], 5]) }));
        else a.op('onFrame', quadratico());
      } else if (r < 0.5) {
        const probe = pick([
          { inGame: true }, { inGame: false }, { inGame: true, taken: true }, { inGame: true, alert: 'Aviso!' },
          { inGame: true, vote: pick([true, false, 0, 'x']), nick: pick(['Bia', '  Ana ', 42, null]) },
          { inGame: true, session: pick([
            { abates: pick([0, 10, 50, '20', -1, 1.5, null]), ms: pick([0, 1000, 60000, 'x', null]), xpTreinador: pick([100, '200', null]), gold: pick([50, 'x']), bossTokens: pick([1, '2', null]) },
            null, [], 'x', 5,
          ]) },
          null, 5, true, [],
        ]);
        a.op('setProbe', probe);
      } else if (r < 0.57) a.op('choiceHandshake', pick([null, a.agora - 500, a.agora - 2500, a.agora + 1, 0, -5, 'x', a.agora - 2000]));
      else if (r < 0.6) a.op('socketOpened');
      else if (r < 0.63) a.op('socketClosed');
      else if (r < 0.645) a.op('reset');
      else if (r < 0.645 + 0.28) {
        const q = pick(['place', 'hunt', 'nick', 'tower', 'inCenter', 'activeId', 'trainerLevel', 'team', 'typeChart', 'amplification', 'choiceWindow', 'choiceClock', 'choiceClockIssue', 'choiceFields', 'choiceBlocksSwap', 'safeToHibernate', 'safeToReload', 'autoHuntSnapshot', 'connectionId', 'stats', 'lives', 'appLives', 'liveSignals', 'entradaEstoque', 'mobileReading', 'summary', 'vote', 'idleFor', 'pace', 'placeFor', 'probeAge', 'kick']);
        a.op(q);
      } else if (r < 0.645 + 0.32) a.op('choicePolicyIssue', pick([1, 2, 3, '1', null, 99]));
      else if (r < 0.645 + 0.36) a.op('choicePolicyInput', pick([1, 2, '1', null, 99]));
      else a.op('problem', pick([{}, { stuckMs: 1000 }, { silentMs: 500, idleMs: 10 }, { stuckMs: 60000, silentMs: 999999, idleMs: 1 }]));
    }
  }));
}

function executar(roteiro) {
  ids = new Map();
  proximo = 0;
  let agora = 0, mono = 0;
  const descartes = [], gravacoes = [];
  let descartesVistos = 0, gravacoesVistas = 0;
  const g = comSimbolos(() => createGameState({
    now: () => agora,
    discarded: (stats, expected) => descartes.push({ ignored: stats.ignored, expected: expected === true }),
    record: k => gravacoes.push(k),
  }));
  const performanceAntigo = performance.now;
  performance.now = () => mono;
  const passos = [];
  try {
    for (const passo of roteiro.passos) {
      if (typeof passo.agora === 'number') agora = passo.agora;
      if (typeof passo.mono === 'number') mono = passo.mono;
      let valor;
      const arg = Object.prototype.hasOwnProperty.call(passo, 'arg') ? passo.arg : undefined;
      const chamar = () => {
        switch (passo.op) {
          case 'choiceHandshake': return g.choiceHandshake(arg);
          case 'socketOpened': return g.socketOpened();
          case 'socketClosed': return g.socketClosed();
          case 'reset': return g.reset();
          case 'onFrame': return g.onFrame(arg);
          case 'setProbe': return g.setProbe(arg);
          case 'choiceClock': return g.choiceClock();
          case 'choiceClockIssue': return g.choiceClockIssue();
          case 'choicePolicyIssue': return g.choicePolicyIssue(arg);
          case 'choiceBlocksSwap': return g.choiceBlocksSwap();
          case 'choiceWindow': return g.choiceWindow();
          case 'safeToHibernate': return g.safeToHibernate();
          case 'pace': return g.pace();
          case 'idleFor': return g.idleFor();
          case 'place': return g.place();
          case 'placeFor': return g.placeFor();
          case 'hunt': return g.hunt();
          case 'connectionId': return g.connectionId();
          case 'autoHuntSnapshot': return g.autoHuntSnapshot();
          case 'nick': return g.nick();
          case 'entradaEstoque': return g.entradaEstoque();
          case 'appLives': return g.appLives();
          case 'liveSignals': return g.liveSignals();
          case 'lives': return g.lives();
          case 'kick': return g.kick();
          case 'safeToReload': return g.safeToReload();
          case 'problem': return arg === undefined ? g.problem() : g.problem(arg);
          case 'mobileReading': return g.mobileReading();
          case 'summary': return g.summary();
          case 'vote': return g.vote();
          case 'stats': return g.stats();
          case 'choicePolicyInput': return g.choicePolicyInput(arg);
          case 'choiceFields': return g.choiceFields();
          case 'tower': return g.tower();
          case 'inCenter': return g.inCenter();
          case 'activeId': return g.activeId();
          case 'trainerLevel': return g.trainerLevel();
          case 'team': return g.team();
          case 'typeChart': return g.typeChart();
          case 'amplification': return g.amplification();
          case 'probeAge': return g.probeAge();
          default: throw new Error('op desconhecida: ' + passo.op);
        }
      };
      valor = comSimbolos(chamar);
      const novasGravacoes = gravacoes.slice(gravacoesVistas);
      gravacoesVistas = gravacoes.length;
      const novosDescartes = descartes.slice(descartesVistos);
      descartesVistos = descartes.length;
      passos.push({
        ...passo,
        saida: limpar({ valor: valor === undefined ? null : valor, stats: g.stats(), gravacoes: novasGravacoes, descartes: novosDescartes }),
      });
    }
  } finally {
    performance.now = performanceAntigo;
  }
  return { nome: roteiro.nome, passos };
}

// --- diferenças de parser: strings brutas comparadas com o JS original ---
// (1) 1.000000000000000110 precisa virar 1 no parse, como no JSON.parse;
// (2-4) o Node aceita o quadro mesmo com 1e400, surrogate solto ou 130 níveis
// de array; o Rust não pode manter a autorização antiga.
const opsProva = new Set(['choiceBlocksSwap', 'safeToHibernate', 'safeToReload', 'place']);
function diferencial(nome, fn) {
  const executado = executar(criar(nome, fn, { agora: 1000, mono: 1000 }));
  return {
    nome,
    passos: executado.passos.map(({ op, agora, mono, arg }) => {
      const passo = { op, agora, mono };
      if (arg !== undefined) passo.arg = arg;
      return passo;
    }),
    provas: executado.passos
      .filter(passo => opsProva.has(passo.op))
      .map(passo => ({ op: passo.op, valor: passo.saida.valor })),
  };
}

const diferenciais = [];
diferenciais.push(diferencial('diferencial float 1.000000000000000110', a => {
  a.op('socketOpened');
  a.op('onFrame', '{"t":"welcome","estado":{"noCentro":false,"torre":{"andar":1.000000000000000110,"escolha":{"ate":5000}}}}');
  a.op('choiceBlocksSwap');
}));
const xEstado = x => `{"t":"estado","estado":{"noCentro":false,"torre":{"andar":1}},"x":${x}}`;
for (const [nome, x, controle] of [
  ['diferencial x=1e400', '1e400', false],
  ['diferencial x=surrogate literal', '"\\ud800"', false],
  ['diferencial x=0 em 130 arrays', '['.repeat(130) + '0' + ']'.repeat(130), false],
  ['diferencial controle x=0', '0', true],
]) {
  diferenciais.push(diferencial(nome, a => {
    a.op('socketOpened');
    a.op('onFrame', '{"t":"welcome","estado":{"noCentro":true}}');
    a.op('onFrame', xEstado(x));
    a.op('safeToHibernate');
    a.op('safeToReload');
    if (controle) a.op('place');
  }));
}

const executados = roteiros.map(executar);
const fixture = { descricao: 'game-watch.js: roteiros com relógio e símbolos controlados', compras, roteiros: executados, diferenciais };
const destino = path.join(__dirname, 'fixtures', 'game_watch.json');
fs.mkdirSync(path.dirname(destino), { recursive: true });
fs.writeFileSync(destino, JSON.stringify(fixture, null, 1) + '\n');
console.log('roteiros:', executados.length, 'passos:', executados.reduce((s, r) => s + r.passos.length, 0), 'compras:', compras.length, 'diferenciais:', diferenciais.length);
