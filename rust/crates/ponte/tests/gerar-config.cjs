// Gera tests/fixtures/config.json: executa os trechos REAIS de src/main.js que montam as preferências (padrões, carga
// campo a campo e texto do arquivo) com entradas sintéticas. Se um marcador sumir do main.js, este script para.
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const src = path.join(__dirname, '../../../../src');
const main = fs.readFileSync(path.join(src, 'main.js'), 'utf8');
function trecho(inicio, fim) {
  const a = main.indexOf(inicio), b = main.indexOf(fim, a);
  if (a < 0 || b < 0 || main.indexOf(inicio, a + 1) >= 0) throw Error('trecho não encontrado: ' + inicio);
  return main.slice(a, b);
}
const AGORA = 1766600000000;
const padroes = trecho('let config = { estritoSites', '// Padrões de fábrica');
const constantes = trecho('const bools = ', '// Guarda das preferências');
const carga = trecho('const loaded = structuredClone(config);', '  config = loaded;');
const texto = trecho('function preferenceText(source)', '// Escreve `target`');
const require2 = createRequire(path.join(src, 'main.js'));
const corpo = `
const { appearanceOf } = require('./appearance'), profiles = require('./performance-profiles'), huntV2 = require('./hunt-v2');
const autoHunt = { ...require('./auto-hunt'), history: rows => require('./auto-hunt').history(rows, ${AGORA}) };
const schedule = require('./schedule'), shortcuts = require('./shortcuts'), setup = require('./setup'), hiddenEconomy = require('./hidden-economy');
const { normalizeRail, normalizeViewMode } = require('./ui-layout'), { normalizeConfig } = require('./twitch-farm');
const { normalizeLight, normalizePinned } = require('./light-mode'), { sanitizeTasks } = require('./objectives'), channels = require('./update-channel');
const mobilePolicy = require('./mobile-policy'), { choicePrefs } = require('./torre-escolha-pref'), alertRules = require('./alert-rules'), periods = require('./period-summary');
const { DEFAULTS: QUIET_DEFAULTS, quietOf, privacyOf } = require('./quiet-hours'), { validPriority } = require('./kick-priority'), { seenVersionOf } = require('./release-notes');
const { CHANNELS: REMOTE_CHANNELS, DEFAULT_TYPES: REMOTE_DEFAULT_TYPES } = require('./remote-alerts');
const { TARGETS: TORRE_TARGETS, validHour, ENTRY_HOUR, REMIND_HOUR: TORRE_REMIND_HOUR } = require('./torre-auto');
const browserIds = require('./browser-links').browserIds, fs = { existsSync: () => existe }, configPath = '', backup = { pin: v => v };
${padroes}
${constantes}
${texto}
if (saved !== undefined) { ${carga}
  config = loaded; }
if (config.accountCount === 3) config.enabled[3] = false;
return { config, texto: preferenceText(config) };`;
const rodar = new Function('require', 'existe', 'saved', corpo);

// Sorteio com semente fixa: a fixture sai igual em qualquer máquina.
let semente = 20261225;
const sorte = () => { semente = (semente * 1103515245 + 12345) & 0x7fffffff; return semente / 0x7fffffff; };
const um = lista => lista[Math.floor(sorte() * lista.length)];
const lixo = () => um([null, true, false, 0, 1, -1, 3, 4, 2.5, 1e20, '', 'x', 'Conta', [], {}, [1, 2, 3], [true, true, true, true], { enabled: true }, 'https://pokeidle.io/']);
const quatro = f => Array.from({ length: 4 }, () => (sorte() < 0.2 ? lixo() : f()));
const bool = () => um([true, false]);
const agenda = () => um([{ enabled: true, ranges: [{ days: [1, 2], start: '08:00', end: '18:00' }] }, { enabled: false, ranges: [] }, { enabled: true, ranges: [] }]);
const atalhos = require2('./shortcuts').defaults;
const campos = {
  estritoSites: bool, setupDone: bool, mobileActionsEnabled: bool, alerts: bool, autoRecover: bool, lightMode: bool, startWithWindows: bool, trayMode: bool, economy: bool,
  hiddenEconomy: bool, keepAwake: bool, miniReport: bool, privateAlerts: bool,
  shortcuts: () => um([{ ...atalhos }, { ...atalhos, enabled: true, grid: 'Ctrl+Alt+Y' }, { ...atalhos, grid: 'Ctrl+K' }, {}]),
  updateChannel: () => um(['stable', 'beta', 'nightly']), viewMode: () => um(['grid', 'colunas', 'foco']), accountCount: () => um([3, 4, '3', 5]),
  mobileAccess: () => um([{ origin: 'https://pc.rede.ts.net', enabled: true }, { origin: 'http://x' }, {}]),
  appearance: () => ({ palette: um(['gelo', 'brasa', 'x']), density: um(['compact', 1]), text: um(['large', null]), motion: um(['on', 'off', 'system']) }),
  rail: () => ({ collapsed: um([true, false, 1]) }), focusColumn: () => ({ collapsed: um([true, 'true']) }),
  twitch: () => ({ enabled: bool(), acceptedRisk: bool(), autoClaim: bool(), channel: um(['Canal_1', 'a', 'com espaço', 3]) }),
  objectives: () => ({ tasks: [{ id: 'a1', text: '  Ação <b>já</b> ', period: um(['diaria', 'semanal', 'x']), doneAt: um([0, 5, -1]) }, lixo(), { id: 'a1', text: 'repetida', period: 'diaria', doneAt: 0 }] }),
  huntV2: () => quatro(() => ({ pref: { sugerirHunt: true, modo: 'trocar', plano: 'xp', limiarXpEvento: um([100, 1e6]), restanteMinimoEvento: 60, carencia: 600 }, intervalo: {}, cotas: {} })),
  huntAttempts: () => quatro(() => um([[], [AGORA - 1000], [AGORA - 7200000, AGORA - 5], [-1], ['x']])),
  schedules: () => quatro(agenda), names: () => quatro(() => um(['  Ana ', 'João Çã 👑', 'n'.repeat(40), '   '])), colors: () => quatro(() => um(['#ABCDEF', '#abc', '#12345g', 'vermelho'])),
  lightPinned: () => quatro(bool), sniper: () => ({ enabled: quatro(bool), autoUpdate: um([true, false, 1]) }), hunt: () => ({ enabled: quatro(bool), autoUpdate: um([false, null]) }),
  notify: () => ({ quedas: bool(), lives: bool(), shiny: lixo(), novoTipo: um([true, 1]), toString: true }), memory: () => ({ enabled: bool(), limitMb: um([400, 1000, 450, '500']), hours: um([0.5, 24, 3]) }),
  performanceProfile: () => um(['Economia', 'Equilibrado', 'x', null, 3]), reportBounds: () => um([null, { x: 1 }, 'x']),
  window: () => ({ bounds: { x: um([10, -1800, 1.5]), y: 20, width: um([1360, 619, 620]), height: um([900, 480, 479]) }, maximized: um([true, false, 1]) }),
  torreEscolha: () => quatro(bool), torreSwap: () => ({ enabled: quatro(bool) }), passeAuto: () => quatro(bool), passeRemind: () => quatro(bool),
  remote: () => ({ channel: um(['off', 'discord', 'fax']), secret: um(['enc:QUJD', 's'.repeat(4001), 1]), chat: um(['123', 'c'.repeat(65)]), types: { quedas: bool(), novo: true, sniper: lixo() } }),
  torreAuto: () => ({ enabled: quatro(bool), alvo: quatro(() => um([10, 20, 100, 15])), done: quatro(() => um(['2026-12-24', '2026-1-1', ''])), hour: quatro(() => um([0, 18, 23, 24, 1.5])), remind: quatro(bool), remindHour: quatro(() => um([0, 23, -1])) }),
  accountAlerts: () => ({ windows: quatro(bool), remote: um([quatro(bool), [true]]) }),
  alertRules: () => um([[{ type: 'xpH', enabled: true, account: -1, limit: 1000, minutes: 5 }], [{ type: 'x' }], []]), periodSummary: () => um([{ daily: true, weekly: false, hour: 8 }, { daily: true }, { daily: true, weekly: true, hour: 24 }]),
  quietHours: () => ({ enabled: true, start: um(['22:00', '7:00', '07:00']), end: '07:00' }), order: () => um([[3, 2, 1, 0], [0, 0, 1, 2], [1, 0, 3, 2], [0, 1, 2]]),
  kick: () => ({ enabled: bool(), autoSwitch: lixo(), priorityEnabled: bool(), priority: um([['canal_um', 'dois'], ['A'], []]), account: um([0, 3, 4]), token: um(['0123456789abcdef0123456789abcdef', '0123abcd', '0123456789ABCDEF0123456789ABCDEF']) }),
  votedAt: () => quatro(() => um([AGORA, 1.5, -3])), estoqueResumoAt: () => quatro(() => um([AGORA, 1.5, -3])), estoqueResumoTentativaEm: () => quatro(() => um([AGORA, 0])),
  enabled: () => quatro(bool), muted: () => quatro(bool), browsers: () => quatro(() => um(['chrome', 'internal', 'opera'])), zoom: () => quatro(() => um([0.5, 0.1, 1.3, 9, 2])), zoomFull: () => quatro(() => um([1, 1.1, 0])),
  url: () => um(['https://beta.pokeidle.io/x', 'http://pokeidle.io', 'https://outro.com/', 'nada', ' https://pokeidle.io/ ']), seenVersion: () => um(['1.3.0', 'v1', 3]),
  opcaoDoFuturo: () => um([{ a: [1, 'é'] }, 7]), toString: () => 'x'
};
const casos = [undefined, {}, { estritoSites: true }];
for (const [k, f] of Object.entries(campos)) { for (let i = 0; i < 8; i++) casos.push({ [k]: f() }); for (let i = 0; i < 4; i++) casos.push({ [k]: lixo() }); }
for (let i = 0; i < 150; i++) casos.push(Object.fromEntries(Object.entries(campos).filter(() => sorte() < 0.5).map(([k, f]) => [k, sorte() < 0.1 ? lixo() : f()])));

// Só as diferenças: { muda: chaves novas ou diferentes, fora: chaves que sumiram }.
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const comparar = (base, novo) => ({ muda: Object.fromEntries(Object.entries(novo).filter(([k, v]) => !Object.hasOwn(base, k) || !igual(base[k], v))),
  fora: Object.keys(base).filter(k => !Object.hasOwn(novo, k)) });
const padrao = JSON.parse(JSON.stringify(rodar(require2, true, undefined).config));
const linhas = casos.map(c => {
  const r = rodar(require2, false, c === undefined ? undefined : JSON.parse(JSON.stringify(c)));
  const config = JSON.parse(JSON.stringify(r.config));
  return JSON.stringify({ salvo: c === undefined ? null : c, config: comparar(padrao, config), arquivo: comparar(config, JSON.parse(r.texto)) });
});
fs.writeFileSync(path.join(__dirname, 'fixtures/config.json'), `{"agora":${AGORA},"padraoExiste":${JSON.stringify(padrao)},"casos":[\n${linhas.join(',\n')}\n]}\n`);
console.log(linhas.length + ' casos');
