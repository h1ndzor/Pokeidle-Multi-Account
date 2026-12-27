'use strict';
// Diferencial aleatório do command-guard (clique/comandos), das políticas de endereço
// (navegação) e da decisão do guardAccount contra o Rust (crate regras).
// Semente fixa (20261225), PRNG mulberry32 — reproduzível. Sem host não-ASCII:
// IDNA/punycode é divergência documentada no README do crate (fica fora da fixture).
const fs = require('node:fs');
const path = require('node:path');
const { allowed } = require('../../../../src/command-guard');
const { gameURL } = require('../../../../src/backup');
const { webURL, isTwitchURL } = require('../../../../src/browser-links');
const { loginURL, accountURL, gameStart } = require('../../../../src/site-policy');
const SEED = 20261225;
function mulberry32(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const ale = mulberry32(SEED);
const inteiro = (min, max) => min + Math.floor(ale() * (max - min + 1));
const escolha = l => l[Math.floor(ale() * l.length)];
const UNDEF = { __undefined__: true };
const normalizar = v => v === UNDEF ? UNDEF : JSON.parse(JSON.stringify(v === undefined ? null : v));

const origens = ['ui', 'ui', 'ui', 'ui', 'rail', 'rail', 'status', 'status', 'recovery', 'focus-column', 'lock', 'outra', 'UI', 'ui ', 'Rail', 'x', '', 'uì', 'ui\u0000', 'recovery '];
const comandos = ['state', 'password-unlock', 'mobile-status', 'mobile-serve-check', 'mobile-start', 'mobile-stop', 'mobile-pair-open', 'mobile-revoke-all', 'mobile-set-origin', 'mobile-actions-opt-in', 'mobile-revoke', 'mobile-pair-approve', 'mobile-x', 'lives-app-config', 'lives-app-logout', 'lives-app-open', 'lives-app-login', 'lives-app-close', 'lives-app-reload', 'lives-app-x', 'setup-open', 'setup-finish', 'estrito-sites', 'hidden-economy', 'shortcut-capture', 'shortcuts-save', 'update-channel', 'alert-rules', 'period-options', 'period-test', 'history-read', 'history-export', 'rare-reset', 'password-now', 'password-save', 'password-remove', 'schedule-save', 'release-notes-dismiss', 'profile-apply', 'profile-undo', 'auto-hunt-v2-config', 'auto-hunt', 'torre-escolha', 'recovery-refresh', 'recovery-browser', 'recovery-x', 'focus-collapse', 'focus-switch', 'command-overlay', 'rail-collapse', 'report-focus', 'report-mini', 'set-palette', 'set-density', 'set-text', 'set-motion', 'set-x', 'log-read', 'log-clear', 'log-open-folder', 'backup-export', 'backup-preview', 'backup-apply', 'backup-restart', 'problem-report-copy', 'quiet-options', 'account-menu', 'refresh-active', 'report-toggle', 'open-section', 'close-panels',
  'SET-palette', 'Set-Palette', 'set-palette ', 'set-', 'set-palett', 'mobile-', 'MOBILE-STATUS', 'lives-app-', 'account-menux', 'open-section', 'report_toggle', 'mobile-status\u0000', 'lives-app-config\t'];
function textoAleatorio(n) { let s = ''; for (let i = 0; i < n; i++) s += escolha('abc--..setmobilelives railstatusUI0123\\\t\n'); return s; }
const PREF_OK = { enabled: true, ranges: [{ days: [0, 6], start: '22:00', end: '06:00' }] };
const QUIET_OK = { enabled: true, start: '23:00', end: '07:00', privacy: false };
const HUNT_OK = { sugerirHunt: true, plano: 'xp', modo: 'trocar', limiarXpEvento: 200, restanteMinimoEvento: 900, carencia: 600 };
const valores = [
  UNDEF, null, true, false, 0, 1, 2, 3, 4, -1, 1.5, 'stable', 'beta', 'canal-x', '', 'STABLE',
  'a'.repeat(256), 'a'.repeat(257), 'ç Lia', '💎', 'gelo', 'brasa', 'nevoa', 'comfortable', 'standard', 'large', 'system', 'on', 'off', 'auto',
  'Equilibrado', 'Economia', 'Máximo', 'Noite', 'Jogando', 'Outro', 'equilibrado',
  { id: 0, enabled: true }, { id: 3, enabled: false }, { id: 4, enabled: true }, { id: -1, enabled: true }, { id: 0.5, enabled: true }, { id: 2 }, { enabled: true }, { id: '2', enabled: true },
  { current: 'a', password: 'b', confirmation: 'b', minutes: 0 }, { current: 'a', password: 'b', confirmation: 'b', minutes: 60 },
  { current: 'a', password: 'b', confirmation: 'b', minutes: 7 }, { current: 'a', password: 'b', confirmation: 'b', minutes: '0' },
  { current: '', password: '', confirmation: '', minutes: 30 }, { current: 'a' }, { current: 'a', password: 'b', confirmation: 'b' },
  JSON.parse('{"current":"a","password":"b","confirmation":"b","minutes":0,"__proto__":1}'),
  { enabled: true, start: '23:00', end: '07:00', privacy: true }, QUIET_OK, { enabled: 1 }, { start: '7:00' }, { enabled: true, extra: 1 }, {},
  PREF_OK, { enabled: false, ranges: [] }, { enabled: true, ranges: [{ days: [7], start: '08:00', end: '18:00' }] },
  { id: 2, pref: PREF_OK }, { id: 4, pref: PREF_OK }, { id: 0.0, pref: PREF_OK }, { id: 2, pref: { enabled: true } },
  { daily: true, weekly: false, hour: 22 }, { daily: 1, weekly: false, hour: 22 }, { daily: true, weekly: false, hour: 24 }, { daily: true, weekly: false, hour: -1 }, { daily: true, weekly: false, hour: 23, extra: 0 },
  { lightMode: true, economy: true, keepAwake: false, memory: { enabled: true }, performanceProfile: 'Economia' }, { lightMode: false, economy: false, keepAwake: false, memory: {} },
  HUNT_OK, Object.assign({}, HUNT_OK, { carencia: 604800 }), Object.assign({}, HUNT_OK, { extra: 1 }), Object.assign({}, HUNT_OK, { plano: 'y' }),
  { quedas: 1, lenta: 2, shiny: 5, p5: 3, drop: 2, sniper: 1 }, { quedas: 'x' }, [],
  { capture: true }, { x: 1 }, [1, 2], {}, { a: { b: { c: { d: 1 } } } }, 'summary', 'settings', 'outra', null, 0, 3, 4, '1'
];
function valorHostil() {
  const x = ale();
  if (x < 0.3) return UNDEF;
  if (x < 0.5) return inteiro(-5, 9);
  if (x < 0.6) return escolha(['', 'x', textoAleatorio(inteiro(1, 30)), 'a'.repeat(inteiro(250, 300))]);
  if (x < 0.7) return { id: escolha([0, 3, 4, -1, 1.5, '2']), enabled: escolha([true, false, 1, 'x']) };
  if (x < 0.8) return { enabled: escolha([true, 1, 'x']), start: escolha(['23:00', '7:00', 'xx:00', 5]), end: escolha(['07:00', '24:00', '']), privacy: escolha([true, 1]) };
  if (x < 0.9) return escolha([[], [1], { aninhado: { fundo: [1, 2, { x: null }] } }, true]);
  return JSON.parse('{"a":1,"__proto__":{"y":2}}');
}
function valorHostil2() { return escolha([42, null, true, false, {}, [], 1.5, UNDEF]); }
const guarda = [];
let jsFalhasGuarda = 0;
function umCaso(origem, cmd, valor, travado) {
  let saida;
  try { saida = Boolean(allowed(origem, cmd, cmd === UNDEF ? undefined : (valor === UNDEF ? undefined : valor), travado)); }
  catch (e) { jsFalhasGuarda++; return; }
  guarda.push([normalizar(origem), normalizar(cmd === UNDEF ? UNDEF : cmd), valor === UNDEF ? UNDEF : normalizar(valor), travado, saida]);
}
// População 1: alinhada — comando real × valor que ele espera × origem × travado, com o
// valor corrompido ao lado, para os validadores fundos decidirem de verdade.
const alinhados = [
  ['setup-open', UNDEF], ['setup-finish', UNDEF], ['period-test', UNDEF], ['history-read', UNDEF],
  ['history-export', UNDEF], ['rare-reset', UNDEF], ['password-now', UNDEF], ['release-notes-dismiss', UNDEF], ['profile-undo', UNDEF],
  ['log-read', UNDEF], ['log-clear', UNDEF], ['log-open-folder', UNDEF], ['backup-export', UNDEF], ['backup-preview', UNDEF],
  ['backup-apply', UNDEF], ['backup-restart', UNDEF], ['problem-report-copy', UNDEF], ['recovery-refresh', UNDEF], ['recovery-browser', UNDEF],
  ['report-toggle', UNDEF], ['estrito-sites', true], ['estrito-sites', false], ['hidden-economy', true], ['hidden-economy', 1],
  ['shortcut-capture', false], ['shortcut-capture', 'x'], ['shortcuts-save', { capture: true }], ['shortcuts-save', { x: 1 }],
  ['update-channel', 'stable'], ['update-channel', 'beta'], ['update-channel', 'canal-x'], ['alert-rules', { quedas: 1, lenta: 2 }],
  ['period-options', { daily: true, weekly: false, hour: 22 }], ['period-options', { daily: true, weekly: false, hour: 24 }],
  ['password-save', { current: 'a', password: 'b', confirmation: 'b', minutes: 30 }],
  ['password-save', { current: 'a', password: 'b', confirmation: 'b', minutes: 7 }], ['password-remove', { current: 'a' }],
  ['schedule-save', { id: 2, pref: PREF_OK }], ['schedule-save', { id: 2, pref: { enabled: true } }],
  ['profile-apply', 'Equilibrado'], ['profile-apply', 'Economia'], ['profile-apply', 'Jogando'],
  ['auto-hunt-v2-config', HUNT_OK], ['auto-hunt-v2-config', Object.assign({}, HUNT_OK, { extra: 1 })],
  ['auto-hunt', { id: 1, enabled: false }], ['auto-hunt', { id: 4, enabled: true }], ['auto-hunt', { id: 1.5, enabled: true }],
  ['torre-escolha', { id: 0, enabled: true }], ['torre-escolha', { id: 4, enabled: true }], ['torre-escolha', { id: '0', enabled: true }],
  ['mobile-status', UNDEF], ['mobile-start', UNDEF], ['mobile-stop', UNDEF], ['mobile-pair-open', UNDEF], ['mobile-x', UNDEF],
  ['lives-app-config', UNDEF], ['lives-app-open', UNDEF], ['lives-app-x', UNDEF],
  ['set-palette', 'gelo'], ['set-palette', 'outra-cor'], ['set-density', 'compact'], ['set-density', 'wide'], ['set-density', 'x'],
  ['set-text', 'system'], ['set-motion', 'on'], ['set-motion', 'off'], ['set-motion', 'auto'], ['set-x', 'gelo'],
  ['quiet-options', QUIET_OK], ['quiet-options', { enabled: 1 }], ['quiet-options', { start: '7:00' }],
  ['account-menu', null], ['account-menu', 2], ['account-menu', 4], ['refresh-active', true], ['refresh-active', 1],
  ['focus-collapse', true], ['focus-switch', 3], ['focus-switch', 4], ['command-overlay', false], ['rail-collapse', true],
  ['report-focus', 1], ['report-focus', 4], ['report-mini', true], ['open-section', 'summary'], ['open-section', 'settings'], ['open-section', 'x'],
  ['close-panels', UNDEF], ['state', UNDEF], ['password-unlock', 'a'.repeat(256)], ['password-unlock', 'a'.repeat(257)]
];
for (const par of alinhados) {
  const cmd = par[0], val = par[1];
  for (const origem of ['ui', 'ui', 'rail', 'status', 'recovery', 'focus-column', 'lock']) {
    for (const travado of [false, true]) {
      umCaso(origem, cmd, val, travado);
      umCaso(origem, cmd, UNDEF, travado);
    }
  }
}
// População 2: aleatória hostil (comando/valor/origem fora das listas).
for (let i = 0; i < 1620; i++) {
  const origem = escolha(origens);
  const cmd = ale() < 0.25 ? valorHostil2() : (ale() < 0.1 ? textoAleatorio(inteiro(1, 24)) : escolha(comandos));
  const valor = ale() < 0.3 ? valorHostil() : escolha(valores);
  const travado = ale() < 0.25;
  umCaso(origem, cmd, valor, travado);
}

const HOSTS = ['pokeidle.io', 'POKEIDLE.IO', 'sub.pokeidle.io', '.pokeidle.io', 'pokeidle.io.', 'pok.eidle.io', 'pokeidle..io',
  'twitch.tv', 'www.twitch.tv', '.twitch.tv', 'x.twitch.tv', 'twitch.tv.', 'id.twitch.tv', 'passport.twitch.tv',
  'accounts.google.com', 'discord.com', 'kick.com', 'evil.com', 'localhost', '127.0.0.1', '0x7f.1', '999.1.1.1',
  '%70okeidle.io', 'pokeidle%2Eio', '', 'a', '_', 'x.y.z.pokeidle.io', 'pokeidle.io:'];
const PORTAS = ['', ':443', ':80', ':8443', ':0', ':65535', ':65536', ':443abc', ':', ':0443'];
const RESTOS = ['', '/', '/x', '?a=1', '#f', '/a?b#c', '//x'];
const USERS = ['', '', 'a@', 'a:b@', ':@', '@', '%40@'];
const ESQ = ['https://', 'http://', 'https:', 'http:', 'ftp://', '//', 'https:/', ''];
function urlHostil() {
  let u = escolha(ESQ) + escolha(USERS) + escolha(HOSTS) + escolha(PORTAS) + escolha(RESTOS);
  const inj = escolha(['', '', '', '\t', '\n', '\r', ' ', '\\']);
  const p = inteiro(0, u.length);
  return u.slice(0, p) + inj + u.slice(p);
}
const urls = [];
for (let i = 0; i < 1500; i++) {
  const naoTexto = ale() < 0.05;
  const u = naoTexto ? escolha([42, null, true, {}, [], 1.5]) : urlHostil();
  const estrito = escolha([true, false, 1, 0, 'x', null]);
  const caso = {
    u: normalizar(u), estrito: normalizar(estrito),
    game: gameURL(u),
    login: loginURL(u), twitch: isTwitchURL(u), account: accountURL(u),
    start: normalizar(gameStart({ estritoSites: estrito, url: u })), web: null
  };
  if (typeof u === 'string') { try { const w = webURL(u); caso.web = { protocol: w.protocol, username: w.username, password: w.password, hostname: w.hostname, port: w.port }; } catch (e) { caso.web = null; } }
  urls.push(caso);
}
const VOTOS = ['https://vote.exemplo.com/v', 'http://voto.site', 'https://pokeidle.io/vote'];
// O guardAccount de verdade (src/site-policy.js), com wc falso gravando as ações —
// mesma técnica da paridade antiga (gerar-site-policy.cjs). Nada de cópia do check.
const { guardAccount } = require('../../../../src/site-policy');
function rodarGuardAccount({ urlEvento, alvo, redirect, mainFrame, locked, strict, external }) {
  const registro = { openVote: null, openLink: null, votoResposta: false };
  const wc = { handlers: {}, on(ev, fn) { this.handlers[ev] = fn; }, setWindowOpenHandler(fn) { this.openHandler = fn; } };
  guardAccount(wc, {
    locked: () => locked, strict: () => strict, external: () => external,
    vote: u => VOTOS.includes(u),
    openVote: u => { registro.openVote = u; },
    openLink: u => { registro.openLink = u; },
    voteResponse: () => { registro.votoResposta = true; return { action: 'allow' }; }
  });
  const evento = () => ({ url: urlEvento, isMainFrame: mainFrame, prevented: false, preventDefault() { this.prevented = true; } });
  const decidir = ev => ev.prevented ? (registro.openVote ? 'voto:' + registro.openVote : registro.openLink ? 'link:' + registro.openLink : 'bloqueia') : 'segue';
  const e1 = evento();
  wc.handlers['will-navigate'](e1, alvo);
  const nav = decidir(e1);
  registro.openVote = null; registro.openLink = null;
  const e2 = evento();
  wc.handlers['will-redirect'](e2, alvo);
  const red = decidir(e2);
  registro.openVote = null; registro.openLink = null;
  const resp = wc.openHandler({ url: alvo });
  const jan = registro.votoResposta ? 'voto' : registro.openLink ? 'link:' + registro.openLink : (resp && resp.action !== 'deny' ? 'voto' : 'nega');
  return { nav, red, jan };
}
const navegacao = [];
for (let i = 0; i < 700; i++) {
  const u = ale() < 0.3 ? escolha(VOTOS) : urlHostil();
  const ev = ale() < 0.3 ? null : (ale() < 0.5 ? u : urlHostil());
  const caso = { u, ev, mf: escolha([true, false, null]), locked: ale() < 0.3, strict: ale() < 0.5, external: ale() < 0.5 };
  caso.nav = rodarGuardAccount({ urlEvento: ev === null ? undefined : ev, alvo: u, redirect: false, mainFrame: caso.mf === null ? undefined : caso.mf, locked: caso.locked, strict: caso.strict, external: caso.external });
  caso.nav = caso.nav.nav;
  caso.red = rodarGuardAccount({ urlEvento: ev === null ? undefined : ev, alvo: u, redirect: true, mainFrame: caso.mf === null ? undefined : caso.mf, locked: caso.locked, strict: caso.strict, external: caso.external }).red;
  caso.jan = rodarGuardAccount({ urlEvento: ev === null ? undefined : ev, alvo: u, redirect: true, mainFrame: caso.mf === null ? undefined : caso.mf, locked: caso.locked, strict: caso.strict, external: caso.external }).jan;
  navegacao.push(caso);
}
const janelas = []; // só a janela nova (sem navegação): openHandler direto
for (let i = 0; i < 300; i++) {
  const u = ale() < 0.3 ? escolha(VOTOS) : urlHostil();
  const caso = { u, ev: null, mf: true, locked: ale() < 0.3, strict: ale() < 0.5, external: ale() < 0.5 };
  caso.jan = rodarGuardAccount({ urlEvento: undefined, alvo: u, redirect: true, mainFrame: true, locked: caso.locked, strict: caso.strict, external: caso.external }).jan;
  janelas.push(caso);
}
const pasta = path.join(__dirname, 'fixtures');
fs.mkdirSync(pasta, { recursive: true });
const dados = { seed: SEED, jsFalhasGuarda, votos: VOTOS, guarda, urls, navegacao, janelas };
const texto = '{\n' + Object.entries(dados).map(function (kv) { return JSON.stringify(kv[0]) + ':' + (Array.isArray(kv[1]) ? '[\n' + kv[1].map(function (v) { return JSON.stringify(v); }).join(',\n') + '\n]' : JSON.stringify(kv[1])); }).join(',\n') + '\n}\n';
fs.writeFileSync(path.join(pasta, 'diferencial2_guarda.json'), texto);
console.log('guarda=' + guarda.length + ' urls=' + urls.length + ' navegacao=' + navegacao.length + ' janelas=' + janelas.length + ' jsFalhas=' + jsFalhasGuarda + ' (' + Buffer.byteLength(texto) + ' bytes)');