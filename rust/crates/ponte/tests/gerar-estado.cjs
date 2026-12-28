// Gera tests/fixtures/estado.json: executa a função state() REAL de src/main.js com o app recém-aberto (contas ligadas,
// jogo ainda sem leitura) e congela o resultado. O teste usa isto como contrato: mesmas chaves, mesmos tipos.
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const src = path.join(__dirname, '../../../../src');
const main = fs.readFileSync(path.join(src, 'main.js'), 'utf8');
const a = main.indexOf('function state() {'), b = main.indexOf('// Relatório de problema (Ajustes', a);
if (a < 0 || b < 0) throw Error('state() não encontrada no main.js');
const require2 = createRequire(path.join(src, 'main.js'));
const { padraoExiste: padrao } = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/config.json'), 'utf8'));
const config = require2('./automacao-retirada').semAutomacao(padrao);
const AGORA = 1766600000000;
const quatro = v => Array.from({ length: 4 }, () => v);
const extensao = opcoes => ({ loaded: () => false, state: () => ({ installed: false, version: '', cockpit: false, busy: false, message: '', autoUpdate: opcoes.autoUpdate, enabled: [...opcoes.enabled], loaded: quatro(false) }) });
const { createKickWatch } = require2('./kick-watch'), { createTwitchFarm } = require2('./twitch-farm'), { createLivesRunner } = require2('./lives-runner');
const mundo = {
  config, Date: class extends Date { static now() { return AGORA; } }, gate: { locked: false, state: () => ({ enabled: false, minutes: 0 }) }, kickInfo: () => null,
  kickBridge: { status: () => ({ listening: false, error: '', port: 38617 }) },
  kickWatch: createKickWatch({ settings: () => config.kick, officialLives: () => null, linkedLogin: () => null, alert() {}, changed() {}, scriptVersion: '1', now: () => AGORA }),
  browsers: [], mobile: { summary: () => ({ available: false, enabled: false }) }, setupOpen: false, shortcutWarning: '', profiles: require2('./performance-profiles'), profileUndo: null,
  accountMenu: null, selected: null, lastActiveAccount: 0, sectionRequest: null, about: require2('./settings-tools').about, app: { getVersion: () => '1.4.0' },
  process: { versions: { electron: '44.0.0', chrome: '150.0.0.0', node: '24.0.0' } }, releaseNotes: { view: () => null }, twitchFarm: createTwitchFarm({ onChange() {} }),
  livesApp: createLivesRunner({ openWindow() {}, official: () => [], changed() {}, memory: { metrics: () => [], os: {}, privateSet: null, warn() {} } }), reportWindow: null,
  visibleOrder: () => [0, 1, 2, 3], autostart: { supported: false }, sniper: extensao(config.sniper), hunt: extensao(config.hunt),
  ultra: { summary: () => ({ total: 0, on: 0, saved: 0, busy: false }), stateOf: () => 'unknown' }, passe: { summary: () => ({ total: 0, ready: 0, busy: false }), stateOf: () => 'unknown' },
  isQuiet: () => false, ...(({ viewOf, autosOf }) => ({ viewOf, autosOf }))(require2('./objectives')),
  accounts: quatro(0).map(() => ({ view: {}, status: 'Pronta', linkStatus: '', health: { state: () => ({ problem: false, message: 'Página carregada', attempts: 0, nextRetry: null }) } })),
  dailyOf: () => ({ vote: 'desconhecido', votedAt: 0, passe: 'desconhecido', torre: 'desconhecida' }),
  remote: { status: () => ({ ok: null, text: '', at: 0 }) }, rareWriteFailed: false, rare: { lines: () => [] },
  monitor: { state: () => ({ lives: [], livesKnown: false, recent: [], recentKick: [], nextDaily: require2('./monitor').nextDaily(18, AGORA) }), accountState: () => null },
  usage: null, updates: { getState: () => ({ phase: 'disabled', version: '1.4.0', channel: 'stable', nextVersion: '', percent: 0, message: '' }) }, restartTimer: null,
  page: 'contas', headerHidden: false, recovery: quatro(null), currentZoom: () => config.zoom, autoHuntStatus: quatro(0).map(() => ({ enabled: false })), huntMotor: { estado: () => null },
  torreAuto: { status: () => '' }, choiceRunner: { status: () => '' }, torreSwap: { status: () => '' }
};
const estado = new Function(...Object.keys(mundo), main.slice(a, b) + '\nreturn state();')(...Object.values(mundo));
fs.writeFileSync(path.join(__dirname, 'fixtures/estado.json'), JSON.stringify({ agora: AGORA, estado }, null, 1) + '\n');
console.log(Object.keys(estado).length + ' chaves');
