// Processo principal: cria as janelas e mantém as quatro sessões vivas.
const { app, globalShortcut, BrowserWindow, WebContentsView, ipcMain, Menu, Tray, nativeImage, shell, dialog: nativeDialog, Notification, net, session, powerSaveBlocker, screen, safeStorage, clipboard } = require('electron');
const { createAutostart } = require('./autostart');
const { createTrayControl } = require('./tray');
const { reportOf, normalizeBounds } = require('./report');
const { normalizeLight, normalizePinned, planGrid, cardOf } = require('./light-mode');
const { createObjectiveAlerts } = require('./objective-alerts');
const { sanitizeTasks, addTask, toggleTask, removeTask, viewOf, autosOf } = require('./objectives');
const crypto = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { browserIds, detectBrowsers, webURL, openBrowserLink } = require('./browser-links');
const { installAccountPermissions, blockAccountDownloads } = require('./permissions');
const { gameURL } = require('./backup');
const { accountURL, gameStart, guardAccount } = require('./site-policy');
const { isVoteURL, createVotePopups } = require('./vote-popups');
const { recoveryOf } = require('./recovery-card');
const { createHealth } = require('./account-health');
const { createRotomSniper, isHunt } = require('./rotom-sniper');
const alertRules = require('./alert-rules');
const ruleEngine = alertRules.create();
const { createMonitor } = require('./monitor');
const { createResumoEstoque } = require('./estoque-resumo');
const { choicePrefs, saveChoice } = require('./torre-escolha-pref');
const { createChoiceRunner } = require('./torre-escolha-run');
const { probePanels } = require('./torre-escolha-sonda');
const { createTorreSwap } = require('./torre-swap');
const { createUltra } = require('./ultra');
const periods = require('./period-summary');
const { createRemoteAlerts, validSecret, validChat, CHANNELS: REMOTE_CHANNELS, DEFAULT_TYPES: REMOTE_DEFAULT_TYPES } = require('./remote-alerts');
const { createPasse } = require('./passe');
const { createTorreAuto, TARGETS: TORRE_TARGETS, validHour, ENTRY_HOUR, REMIND_HOUR: TORRE_REMIND_HOUR } = require('./torre-auto');
const hiddenEconomy = require('./hidden-economy');
const { allowed, LOG_COMMANDS, BACKUP_COMMANDS, PROBLEM_COMMANDS } = require('./command-guard');
const { createGoogleLoginLog } = require('./google-login-log');
const { createAppLog, createBurstGuard, describe, gone, localStamp } = require('./app-log');
const { createBackupSession, backupFileName } = require('./backup-session');
const { createReleaseNotes, seenVersionOf } = require('./release-notes');
const { createDiagnostics, supportLines } = require('./diagnostics');
const { buildProblemReport, MAX_EVENTS: REPORT_EVENTS } = require('./problem-report');
const { DEFAULTS: QUIET_DEFAULTS, quietOf, privacyOf, isQuiet, silences, outing, withOptions } = require('./quiet-hours');
const { focusRects, frame, COMPACT_WIDTH, normalizeRail, normalizeViewMode, slotRect } = require('./ui-layout');
const { validPriority } = require('./kick-priority');
const { createKickWatch } = require('./kick-watch');
const { createKickBridge } = require('./kick-bridge');
const { buildUserscript, KICK_SCRIPT_VERSION } = require('./kick-userscript');
const { PARTITION, validCommandConfig, normalizeConfig, isAllowedUrl, createTwitchFarm } = require('./twitch-farm');
const { createTwitchRunner } = require('./twitch-runner');
const { createLivesRunner } = require('./lives-runner');
const { createLivesView, clearLives } = require('./lives-view');
const KICK_PORT = 38617;
const VIOLENTMONKEY_URL = 'https://addons.mozilla.org/firefox/addon/violentmonkey/';
const browsers = detectBrowsers();
app.setName('PokeIdle Multi');
if (process.platform === 'win32') app.setAppUserModelId('local.pokeidle.multi');
const { autoUpdater: applicationUpdater } = require('electron-updater');
const channels = require('./update-channel');
const mobilePolicy = require('./mobile-policy');
const { createUpdates } = require('./app-updates');
const { startRead, createPreferencesGuard } = require('./preferences-guard');
const { flushWithLimit } = require('./session-flush');
const { createUpdateMarker } = require('./update-marker');
let updates;

// Nome estável: desenvolvimento e aplicativo instalado usam os mesmos dados.
// Em desenvolvimento, `--dev-profile` (npm run start:dev) usa uma pasta separada,
// permitindo rodar o código com o aplicativo instalado aberto.
const devProfile = !app.isPackaged && process.argv.includes('--dev-profile');
app.setPath('userData', path.join(app.getPath('appData'), devProfile ? 'PokeIdleMulti-Dev' : 'PokeIdleMulti'));
const configPath = path.join(app.getPath('userData'), 'preferences.json');
// Marca da versão esperada de uma atualização (robustez): gravada quando o instalador assume o fechamento e
// conferida na abertura seguinte, para o registro dizer se a atualização chegou ou não.
const updateMarker = createUpdateMarker({ file: path.join(app.getPath('userData'), 'atualizacao-em-andamento.json'), fs });
// Registro de erros e eventos (Ajustes → Registro de erros): fica em <dados do app>\logs e nunca guarda senhas.
const appLog = createAppLog({ dir: path.join(app.getPath('userData'), 'logs'), fs, now: Date.now, stamp: localStamp, home: () => app.getPath('home') });
const watchGoogleLogin = createGoogleLoginLog(appLog);
appLog.info('app', 'Início do PokeIdle Multi ' + app.getVersion() + ' (Electron ' + process.versions.electron + ', Node ' + process.versions.node + ', ' + process.platform + ' ' + process.arch + (app.isPackaged ? ')' : ', desenvolvimento)'));
// Falhas do processo principal: só registram, e o app segue rodando (nada aqui o encerra). Com este ouvinte próprio em
// uncaughtException, o Electron deixa de mostrar o diálogo padrão de erro no processo principal; e uma promessa rejeitada
// sem tratamento só é anotada, sem virar exceção. Exceções repetidas (3 em 60 segundos) geram o aviso de instabilidade,
// no máximo uma vez por minuto.
const repeatedFailures = createBurstGuard({ now: Date.now });
process.on('uncaughtException', error => {
  appLog.error('processo', 'Exceção não capturada: ' + describe(error));
  if (repeatedFailures()) appLog.error('processo', 'Falhas repetidas: o app pode estar instável. Reinicie o app.');
});
process.on('unhandledRejection', reason => appLog.error('processo', 'Promessa rejeitada sem tratamento: ' + describe(reason)));
process.on('exit', () => appLog.info('app', 'Fim'));
// Backup das configurações (Ajustes): lê e grava o preferences.json do disco; a memória do app só muda quando ele reinicia.
// O registro do backup leva só nome de arquivo, contagens e código de erro.
const backup = createBackupSession({ file: configPath, fs, version: app.getVersion(), log: { info: text => appLog.info('backup', text), error: text => appLog.error('backup', text) } });
const uiPath = path.join(__dirname, 'index.html');
const togglePath = path.join(__dirname, 'toggle.html');
const gridShortcutPath = path.join(__dirname, 'grid-shortcut.html');
const { appearanceOf, setAppearance } = require('./appearance');
const profiles = require('./performance-profiles');
const { summarize, memoryMb } = require('./process-usage');
const windowsMemory = require('./windows-memory');
const privateSet = windowsMemory.sampler(() => app.getAppMetrics(),
  () => appLog.warn('memoria', 'Não foi possível ler o working set privado.'));
let profileUndo = null;
const autoHunt = require('./auto-hunt');
const huntV2 = require('./hunt-v2');
const { createExecutor } = require('./hunt-executor');
const schedule = require("./schedule");
const shortcuts = require("./shortcuts");
let shortcutWarning = '', capturingShortcut = false;
const setup = require('./setup');
let config = { estritoSites: false, setupDone: setup.completed(fs.existsSync(configPath)), shortcuts: {...shortcuts.defaults}, appearance: appearanceOf(), performanceProfile: 'Equilibrado', schedules: schedule.normalize(null), rail: normalizeRail(), focusColumn: normalizeRail(), twitch: normalizeConfig(), objectives: { tasks: [] }, accountCount: 4, viewMode: 'grid', alerts: true, autoRecover: false, names: ['Conta 1', 'Conta 2', 'Conta 3', 'Conta 4'], colors: ['#6ee7b7', '#60a5fa', '#fbbf24', '#c084fc'], economy: false, trayMode: false, startWithWindows: false, lightMode: false, lightPinned: [false, false, false, false], enabled: [true, true, true, true], url: 'https://pokeidle.io', zoom: [1, 1, 1, 1], zoomFull: [1, 1, 1, 1], muted: [false, false, false, false], browsers: ['default', 'default', 'default', 'default'], keepAwake: false, sniper: { enabled: [true, true, true, true], autoUpdate: true },
  hiddenEconomy: false,
  huntV2: huntV2.carregar(),
  autoHunt: [false, false, false, false], huntAttempts: [[], [], [], []],
  hunt: { enabled: [true, true, true, true], autoUpdate: true },
  notify: { quedas: true, lenta: true, shiny: true, p5: true, drop: true, sniper: true, reminders: true, lives: false, liveEnded: false, estoque: false, kick: true, objetivos: true },
  memory: { enabled: true, limitMb: 500, hours: 0 }, votedAt: [0, 0, 0, 0], window: null, reportBounds: null, miniReport: false,
  // Resumo do estoque a cada 6 h: horário (ms, inteiro) do último envio CONFIRMADO e da tentativa
  // que entrou na fila e ainda não teve resultado, por conta. A tentativa evita mandar de novo,
  // depois de um reinício, o resumo que pode já ter chegado. Nada disso vai para o backup.
  estoqueResumoAt: [0, 0, 0, 0],
  estoqueResumoTentativaEm: [0, 0, 0, 0],
  torreEscolha: [false, false, false, false],
  torreSwap: { enabled: [false, false, false, false] }, passeAuto: [false, false, false, false],
  torreAuto: { enabled: [false, false, false, false], alvo: [10, 10, 10, 10], done: ['', '', '', ''], hour: Array(4).fill(ENTRY_HOUR), remind: [true, true, true, true], remindHour: Array(4).fill(TORRE_REMIND_HOUR) },
  passeRemind: [true, true, true, true],
  // Avisos de cada conta: no Windows e no celular (os dois também têm as opções gerais em Alertas).
  accountAlerts: { windows: [true, true, true, true], remote: [true, true, true, true] },
  // "Não incomodar" (Ajustes → Alertas): janela do relógio do computador em que os avisos ficam só na Atividade, menos shiny e lendário.
  // O modo privacidade faz os avisos saírem sem detalhes da conta. Os dois começam desligados.
  alertRules: [],
  periodSummary: { ...periods.defaults },
  quietHours: { ...QUIET_DEFAULTS }, privateAlerts: false,
  // Posição de cada conta na grade e na barra: order[posição] = conta. Login e dados continuam presos à conta.
  order: [0, 1, 2, 3],
  // Última versão cujas novidades a pessoa já viu (Ajustes → Sobre). Vazia na primeira execução; fica de fora do backup.
  seenVersion: '',
  mobileAccess: mobilePolicy.preferences(),
  // Ações pelo celular: opt-in próprio, desligado por padrão e fora do backup.
  mobileActionsEnabled: false,
  // Vigia da live da Kick (script no Firefox): só para a conta que usa os bônus da Kick.
  kick: { priorityEnabled: false, priority: [], enabled: false, account: 3, autoSwitch: true, autoReload: true, dailyReward: false, token: '' },
  remote: { channel: 'off', secret: '', chat: '', types: { ...REMOTE_DEFAULT_TYPES } } };
// Padrões de fábrica congelados antes de qualquer atribuição do arquivo: a redefinição explícita ("começar com
// os padrões") volta para esta cópia de verdade, e não para a meia carga que a abertura pode ter aplicado antes
// de falhar.
const factoryConfig = structuredClone(config);
const bools = (value, fallback) => (Array.isArray(value) && value.length === 4 ? value.map(v => (typeof v === 'boolean' ? v : fallback)) : null);
const isOrder = value => Array.isArray(value) && value.length === 4 && [0, 1, 2, 3].every(id => value.includes(id));
const NOTIFY_KEYS = Object.keys(config.notify);
const MEMORY_LIMITS = [400, 500, 600, 800, 1000], MEMORY_HOURS = [0, 0.5, 1, 2, 4, 6, 8, 12, 24];
// Guarda das preferências (robustez): só ausência CONFIRMADA (ENOENT na leitura direta) é primeira execução.
// A consulta de existência não serve para decidir — devolve false tanto para ausência quanto para erro
// passageiro de consulta, e esse false viraria "primeira execução", autorizando a primeira gravação a
// substituir o original. Arquivo presente que não lê (permissão, pasta) ou que não é um JSON válido com raiz
// objeto (uma lista não é preferência) não vira "valores padrão": as gravações automáticas ficam suspensas, o
// original é preservado numa cópia local nova, exclusiva e restrita (0600) quando dá para lê-lo, e a abertura
// pergunta se a pessoa quer começar com os padrões. Sem a guarda, um JSON truncado do disco seria substituído
// em silêncio pela primeira gravação.
const prefsFolder = path.dirname(configPath);
const prefsGuard = createPreferencesGuard({ stamp: localStamp(Date.now()), exists: nome => fs.existsSync(path.join(prefsFolder, nome)) });
let prefsRefusalLogged = false;
let saved = {}, savedRaw = null, prefsErro = null;
// Preserva o original e suspende as gravações automáticas. A cópia é nova e exclusiva (criação com 'wx':
// consultar e depois escrever não reserva o nome) e nasce restrita (0600; no Windows vale a ACL equivalente do
// usuário). Sem nome livre ou com colisão, a cópia falha sozinha e nada é substituído; a suspensão não depende
// da cópia.
function suspendPreferences(reason, raw, warning) {
  prefsGuard.suspend(reason);
  saved = {};
  let extra = '';
  if (raw !== null) {
    let copy = '';
    try {
      // O nome é validado ANTES de juntar o caminho: copyName devolve null quando esgota.
      const copyName = prefsGuard.copyName();
      if (!copyName) throw Error('nenhum nome de cópia livre');
      copy = path.join(prefsFolder, copyName);
      // writeExclusive só apaga o que criou depois da abertura exclusiva dar certo: nome ocupado ou erro
      // antes de criar deixam o arquivo que já estava no caminho intacto.
      writeExclusive(copy, raw);
      extra = ' O original foi preservado em ' + path.basename(copy) + '.';
    } catch (copyError) { extra = ' A cópia de preservação falhou (' + describe(copyError) + ').'; }
  }
  appLog.error('preferencias', warning + extra + ' Gravações automáticas suspensas.');
}
// Leitura direta com motivo: o resultado inteiro vai para a decisão pura (startRead), que só trata como
// primeira execução o ENOENT confirmado.
const prefsRead = (() => { try { return { raw: fs.readFileSync(configPath, 'utf8') }; } catch (error) { return { error }; } })();
const prefsLoad = startRead(prefsRead);
if (prefsLoad.saved !== undefined) saved = prefsLoad.saved;
if ('raw' in prefsRead) savedRaw = prefsRead.raw;
else if (prefsLoad.exists) prefsErro = prefsRead.error; // presente e não leu: o motivo vai para o registro
if (prefsLoad.outcome === 'suspended') suspendPreferences(prefsLoad.reason, prefsLoad.preserve ? savedRaw : null,
  prefsLoad.reason === 'unreadable' ? 'O preferences.json não pôde ser lido' + (prefsErro ? ' (' + describe(prefsErro) + ')' : '') + '.' : 'O preferences.json não é um JSON válido.');
// Na primeira execução (arquivo ausente) as atribuições nem rodam: a memória já nasce com os padrões, como antes.
if (prefsLoad.outcome !== 'first-run') try {
  // Valida e aplica em conjunto: tudo é montado no rascunho `loaded` primeiro; a memória (config) só é
  // trocada no fim, se nenhuma atribuição falhar. Um erro tardio não deixa meia carga aplicada.
  const loaded = structuredClone(config);
  loaded.estritoSites = saved.estritoSites === true;
  loaded.setupDone = setup.completed(true, saved);
  if (shortcuts.valid(saved.shortcuts)) loaded.shortcuts = saved.shortcuts;
  if (channels.valid(saved.updateChannel)) loaded.updateChannel = saved.updateChannel;
  loaded.mobileAccess = mobilePolicy.preferences(saved.mobileAccess);
  loaded.mobileActionsEnabled = saved.mobileActionsEnabled === true;
  loaded.appearance = appearanceOf(saved.appearance);
  loaded.rail = normalizeRail(saved.rail);
  loaded.focusColumn = normalizeRail(saved.focusColumn);
  loaded.twitch = normalizeConfig(saved.twitch);
  loaded.objectives = { tasks: sanitizeTasks(saved.objectives?.tasks) };
  // A simulação antiga e backups nunca autorizam navegar. Consentimento só nesta sessão.
  loaded.huntV2 = huntV2.carregar(saved.huntV2);
  loaded.huntAttempts = autoHunt.history(saved.huntAttempts);
  loaded.schedules = schedule.normalize(saved.schedules);
  loaded.accountCount = saved.accountCount === 3 ? 3 : 4;
  loaded.viewMode = normalizeViewMode(saved.viewMode);
  loaded.alerts = saved.alerts !== false; loaded.autoRecover = saved.autoRecover === true;
  if (Array.isArray(saved.names) && saved.names.length === 4) loaded.names = saved.names.map((v,i) => typeof v === 'string' && v.trim() ? v.trim().slice(0,24) : loaded.names[i]);
  if (Array.isArray(saved.colors) && saved.colors.length === 4) loaded.colors = saved.colors.map((v,i) => /^#[0-9a-f]{6}$/i.test(v) ? v : loaded.colors[i]);
  loaded.lightMode = normalizeLight(saved.lightMode);
  loaded.lightPinned = normalizePinned(saved.lightPinned);
  loaded.startWithWindows = saved.startWithWindows === true;
  loaded.trayMode = saved.trayMode === true;
  loaded.economy = saved.economy === true;
  loaded.hiddenEconomy = hiddenEconomy.normalize(saved.hiddenEconomy);
  loaded.keepAwake = saved.keepAwake === true;
  if (saved.sniper && typeof saved.sniper === 'object') {
    if (Array.isArray(saved.sniper.enabled) && saved.sniper.enabled.length === 4) loaded.sniper.enabled = saved.sniper.enabled.map(v => v !== false);
    loaded.sniper.autoUpdate = saved.sniper.autoUpdate !== false;
  }
  if (saved.hunt && typeof saved.hunt === 'object') {
    if (Array.isArray(saved.hunt.enabled) && saved.hunt.enabled.length === 4) loaded.hunt.enabled = saved.hunt.enabled.map(v => v !== false);
    loaded.hunt.autoUpdate = saved.hunt.autoUpdate !== false;
  }
  if (saved.notify && typeof saved.notify === 'object') for (const key of NOTIFY_KEYS) if (typeof saved.notify[key] === 'boolean') loaded.notify[key] = saved.notify[key];
  if (saved.memory && typeof saved.memory === 'object') {
    loaded.memory.enabled = saved.memory.enabled !== false;
    if (MEMORY_LIMITS.includes(saved.memory.limitMb)) loaded.memory.limitMb = saved.memory.limitMb;
    if (MEMORY_HOURS.includes(saved.memory.hours)) loaded.memory.hours = saved.memory.hours;
  }
  loaded.performanceProfile = Object.hasOwn(saved, 'performanceProfile') ? saved.performanceProfile :
    profiles.describe(loaded).find(p => !p.changes.length)?.id;
  loaded.performanceProfile = profiles.active(loaded);
  // Tamanho, posição e maximizada: o app reabre como estava (inclusive depois de atualizar).
  loaded.reportBounds = saved.reportBounds ?? null;
  loaded.miniReport = saved.miniReport === true;
  const bounds = saved.window?.bounds;
  if (bounds && ['x', 'y', 'width', 'height'].every(k => Number.isInteger(bounds[k])) && bounds.width >= 620 && bounds.height >= 480) {
    loaded.window = { bounds: { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }, maximized: saved.window.maximized === true };
  }
  loaded.torreEscolha = choicePrefs(saved.torreEscolha);
  if (Array.isArray(saved.torreSwap?.enabled) && saved.torreSwap.enabled.length === 4) loaded.torreSwap.enabled = saved.torreSwap.enabled.map(v => v === true);
  if (Array.isArray(saved.passeAuto) && saved.passeAuto.length === 4) loaded.passeAuto = saved.passeAuto.map(v => v === true);
  if (saved.remote && typeof saved.remote === 'object') {
    if (REMOTE_CHANNELS.includes(saved.remote.channel)) loaded.remote.channel = saved.remote.channel;
    if (typeof saved.remote.secret === 'string' && saved.remote.secret.length <= 4000) loaded.remote.secret = saved.remote.secret;
    if (typeof saved.remote.chat === 'string' && saved.remote.chat.length <= 64) loaded.remote.chat = saved.remote.chat;
    if (saved.remote.types && typeof saved.remote.types === 'object') for (const key of Object.keys(REMOTE_DEFAULT_TYPES)) if (typeof saved.remote.types[key] === 'boolean') loaded.remote.types[key] = saved.remote.types[key];
  }
  if (Array.isArray(saved.torreAuto?.enabled) && saved.torreAuto.enabled.length === 4) loaded.torreAuto.enabled = saved.torreAuto.enabled.map(v => v === true);
  if (Array.isArray(saved.torreAuto?.alvo) && saved.torreAuto.alvo.length === 4) loaded.torreAuto.alvo = saved.torreAuto.alvo.map(v => (TORRE_TARGETS.includes(v) ? v : 10));
  if (Array.isArray(saved.torreAuto?.done) && saved.torreAuto.done.length === 4) loaded.torreAuto.done = saved.torreAuto.done.map(v => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ''));
  if (Array.isArray(saved.torreAuto?.hour) && saved.torreAuto.hour.length === 4) loaded.torreAuto.hour = saved.torreAuto.hour.map(v => (validHour(v) ? v : ENTRY_HOUR));
  if (Array.isArray(saved.torreAuto?.remindHour) && saved.torreAuto.remindHour.length === 4) loaded.torreAuto.remindHour = saved.torreAuto.remindHour.map(v => (validHour(v) ? v : TORRE_REMIND_HOUR));
  loaded.torreAuto.remind = bools(saved.torreAuto?.remind, true) ?? loaded.torreAuto.remind;
  loaded.passeRemind = bools(saved.passeRemind, true) ?? loaded.passeRemind;
  loaded.accountAlerts.windows = bools(saved.accountAlerts?.windows, true) ?? loaded.accountAlerts.windows;
  loaded.accountAlerts.remote = bools(saved.accountAlerts?.remote, true) ?? loaded.accountAlerts.remote;
  // Os horários são conferidos aqui: janela inválida no arquivo volta desligada, com o padrão (quiet-hours.js).
  loaded.alertRules = alertRules.valid(saved.alertRules) ? saved.alertRules : [];
  loaded.periodSummary = periods.validPref(saved.periodSummary) ? saved.periodSummary : { ...periods.defaults };
  loaded.quietHours = quietOf(saved.quietHours); loaded.privateAlerts = privacyOf(saved.privateAlerts);
  if (isOrder(saved.order)) loaded.order = [...saved.order];
  if (saved.kick && typeof saved.kick === 'object') {
    for (const key of ['enabled', 'autoSwitch', 'autoReload', 'priorityEnabled']) if (typeof saved.kick[key] === 'boolean') loaded.kick[key] = saved.kick[key];
    // O app não clica mais no Daily Reward; uma preferência antiga salva como ligada vale como desligada.
    loaded.kick.dailyReward = false;
    if (validPriority(saved.kick.priority)) loaded.kick.priority = [...saved.kick.priority];
    if (Number.isInteger(saved.kick.account) && saved.kick.account >= 0 && saved.kick.account <= 3) loaded.kick.account = saved.kick.account;
    if (typeof saved.kick.token === 'string' && /^[a-f0-9]{32}$/.test(saved.kick.token)) loaded.kick.token = saved.kick.token;
  }
  if (Array.isArray(saved.votedAt) && saved.votedAt.length === 4) loaded.votedAt = saved.votedAt.map(v => Number.isFinite(v) && v > 0 ? v : 0);
  // Horários do resumo do estoque: só inteiros positivos em ms; lixo no arquivo vira zero (recomeça).
  if (Array.isArray(saved.estoqueResumoAt) && saved.estoqueResumoAt.length === 4) loaded.estoqueResumoAt = saved.estoqueResumoAt.map(v => Number.isSafeInteger(v) && v > 0 ? v : 0);
  if (Array.isArray(saved.estoqueResumoTentativaEm) && saved.estoqueResumoTentativaEm.length === 4) loaded.estoqueResumoTentativaEm = saved.estoqueResumoTentativaEm.map(v => Number.isSafeInteger(v) && v > 0 ? v : 0);
  if (Array.isArray(saved.enabled) && saved.enabled.length === 4) loaded.enabled = saved.enabled.map(v => v !== false);
  if (Array.isArray(saved.muted) && saved.muted.length === 4) loaded.muted = saved.muted.map(value => value === true);
  if (Array.isArray(saved.browsers) && saved.browsers.length === 4) {
    loaded.browsers = saved.browsers.map(b => browserIds.includes(b) ? b : 'default');
  }
  if (Array.isArray(saved.zoomFull) && saved.zoomFull.length === 4) {
    loaded.zoomFull = saved.zoomFull.map(z => Number.isFinite(z) ? Math.min(2, Math.max(0.5, z)) : 1);
  }
  try { if (new URL(saved.url).protocol === 'https:') loaded.url = saved.url; } catch { /* Endereço inválido: fica o padrão. */ }
  if (Array.isArray(saved.zoom) && saved.zoom.length === 4) {
    loaded.zoom = saved.zoom.map(z => Number.isFinite(z) ? Math.min(2, Math.max(0.5, z)) : 1);
  }
  loaded.seenVersion = seenVersionOf(saved.seenVersion);
  // Opções de versões mais novas do app: ficam guardadas como estão, para uma versão antiga não apagá-las ao salvar.
  for (const [key, value] of Object.entries(saved)) if (!(key in loaded)) loaded[key] = value;
  if (saved.notify && typeof saved.notify === 'object') for (const [key, value] of Object.entries(saved.notify)) if (!(key in loaded.notify) && typeof value === 'boolean') loaded.notify[key] = value;
  config = loaded;
} catch (error) {
  // Meia carga (chave inesperada no meio das atribuições) também não pode virar "padrões": suspende como nas
  // outras leituras ruins e preserva o original; a memória fica com os valores padrão até a pessoa decidir.
  suspendPreferences('invalid', savedRaw, 'Uma chave das preferências não pôde ser aplicada (' + describe(error) + ').');
}
if (config.accountCount === 3) config.enabled[3] = false;
// Novidades da versão (Ajustes → Sobre): a seção da versão atual do ATUALIZACOES.md, que acompanha o código, mostrada uma vez
// depois de cada atualização. Nas preferências vai só a versão já vista (chave `seenVersion`); o texto das novidades nunca é gravado.
const releaseNotes = createReleaseNotes({ version: app.getVersion(), seen: config.seenVersion,
  read: () => fs.readFileSync(path.join(__dirname, '..', 'ATUALIZACOES.md'), 'utf8'),
  persist: version => { const previous = config.seenVersion; config.seenVersion = version; try { save(); } catch (error) { config.seenVersion = previous; throw error; } } });
const gate = require('./password-lock').passwordLock(path.join(app.getPath('userData'), 'password-lock.json'), {
  log: event => appLog.info('bloqueio', event)
});
let win, reportWindow, lockView;
let lockEpoch = 0;
// O Windows associa diálogos de arquivo à janela dona. Use uma dona descartável
// para encerrá-los no bloqueio sem destruir a janela que contém as sessões.
const dialogOwners = new Set();
let activeMenu, trayPopup;
async function ownedDialog(method, parent, options) {
  if (gate.locked) throw Error('Aplicativo bloqueado.');
  const owner = new BrowserWindow({ parent, show:false, skipTaskbar:true, title:'PokeIdle Multi',
    webPreferences:{ sandbox:true, nodeIntegration:false, contextIsolation:true } });
  const epoch = lockEpoch;
  dialogOwners.add(owner);
  try {
    const result = await nativeDialog[method](owner,options);
    if (epoch !== lockEpoch) throw Error('Aplicativo bloqueado.');
    return result;
  } finally { dialogOwners.delete(owner); if (!owner.isDestroyed()) owner.destroy(); }
}
const dialog = {
  showSaveDialog: (...args) => ownedDialog('showSaveDialog',...args),
  showOpenDialog: (...args) => ownedDialog('showOpenDialog',...args),
  showMessageBox: (...args) => ownedDialog('showMessageBox',...args),
  showMessageBoxSync: (...args) => nativeDialog.showMessageBoxSync(...args)
};
function enterLock() {
  livesApp.stop();
  mobile.stop();
  capturingShortcut = false;
  try { visibilityShortcut.suspend(); }
  catch { appLog.warn('atalhos', 'O sistema não liberou o atalho; ação suspensa.'); }
  updates?.setLocked(true);
  lockEpoch++; ruleEngine.interrupt();
  accounts.forEach((_, i) => observeAutoHunt(i));
  trayPopup?.closePopup();
  activeMenu?.closePopup(win);
  for (const owner of dialogOwners) if (!owner.isDestroyed()) owner.destroy();
  stopWaitingRestart();
  layout();
  // Sem bandeja nem tecla global, mantenha o desbloqueio acessível na barra de tarefas.
  if (config.shortcuts.enabled && !config.trayMode && win && !win.isDestroyed() && !win.isVisible()) win.showInactive();
  lockView?.webContents.focus();
  uiView?.webContents.send('clear-passwords');
  lockView?.webContents.send("clear-passwords");
  reportWindow?.destroy(); loginWindow?.destroy();
  sniper.closeAll(); hunt.closeAll();
  accounts.forEach(a => { a.votePopups?.close(); a.view?.webContents.setAudioMuted(true); });
  for (const n of notifications) n.close();
  remote.pause();
  void applyKick();
}
const reportPath = path.join(__dirname, 'report.html');
let cardsViews = [];
const cardsPath = path.join(__dirname, 'cards.html');
let accounts = [];
let recovery = [];
let selected = null; // null significa grid; 0 a 3 significa uma conta ampliada.
const pages = require('./pages');
let page = 'contas';
let accountMenu = null;
let headerHidden = false;
let uiView; // Barra de cima e Configurações (index.html), acima das contas.
let uiTransparent = null;
let railView, statusView;
let activityBadge = 0;
let setupOpen = !config.setupDone;
let commandOverlay = false, shortcutOrigin = null;
let sectionRequest = null, sectionSerial = 0;
let toggleView;
let gridShortcutView;
let closing = false;
// Saída assumida pelo instalador (before-quit-for-update): é a única exceção em que o fechamento comum em
// andamento deixa um close passar, porque o instalador já tomou conta da saída.
let quittingForInstall = false;
const autostart = createAutostart({ app, platform: process.platform, isPackaged: app.isPackaged, execPath: process.execPath });
const trayControl = createTrayControl({
  enabled: () => config.trayMode,
  createTray: ({ onOpen, onQuit }) => {
    const tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray.png')));
    tray.setToolTip('PokeIdle Multi');
    if (process.platform === 'win32') {
      tray.on('right-click', () => {
        if (closing) return;
        try {
          const epoch = lockEpoch;
          const visible = win.isVisible() && !win.isMinimized();
          const entries = require('./tray-menu').trayMenu(gate.locked ? { locked: true } : {
            visible, count: config.accountCount, accounts: accounts.slice(0, config.accountCount).map((a, i) => ({
              on: Boolean(a.view), hibernated: config.enabled[i] && !a.view,
              pageProblem: a.health?.state().problem, game: a.view && monitor.accountState(i)
            }))
          });
          const actions = {
            quit: onQuit, unlock: onOpen, show: onOpen, hide: () => win.hide(), ultra: toggleUltra,
            passe: () => { headerHidden = false; openSection('passe'); layout(); updateMetrics(); onOpen(); uiView.webContents.focus(); },
            copy: () => { try { copyProblemReport(); } catch { nativeDialog.showErrorBox('Relatório', 'Não foi possível copiar o relatório.'); } }
          };
          trayPopup?.closePopup();
          const menu = Menu.buildFromTemplate(entries.map(({ id, ...item }) => id ? {
            ...item, click: () => {
              if (!closing && epoch === lockEpoch && (!gate.locked || id === 'unlock' || id === 'quit')) actions[id]();
            }
          } : item));
          trayPopup = menu;
          menu.popup({ window: win, callback: () => { if (trayPopup === menu) trayPopup = null; } });
        } catch { appLog.warn('bandeja', 'Não foi possível montar o menu.'); }
      });
    } else tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Abrir', click: onOpen }, { label: 'Relatório flutuante', click: toggleReport }, { type: 'separator' }, { label: 'Sair', click: onQuit }
    ]));
    tray.on('click', onOpen);
    return tray;
  },
  showWindow: () => focusAccount(null), hideWindow: () => win.hide(), quitApp: () => app.quit()
});
let lastActiveAccount = 0;
let keepAwakeId = null;
const partitionOf = i => `persist:pokeidle-account-${i + 1}`;
const sniper = createRotomSniper({
  folder: path.join(app.getPath('userData'), 'extensions', 'rotom-sniper'),
  options: () => config.sniper, save: () => save(),
  sessionOf: i => session.fromPartition(partitionOf(i)),
  isActive: i => Boolean(accounts[i]?.view) && !closing,
  label: i => config.names[i],
  reload: i => { if (accounts[i]?.view && !closing) refreshAccount(i); },
  changed: () => publish(),
  BrowserWindow,
  openExternal: async url => { await shell.openExternal(webURL(url).href); }
});
// "/hunt for PokeIdle": mesma importação e carga por conta do Rotom Sniper, sem cockpit.
const hunt = createRotomSniper({
  folder: path.join(app.getPath('userData'), 'extensions', 'hunt-for-pokeidle'),
  options: () => config.hunt, save: () => save(),
  sessionOf: i => session.fromPartition(partitionOf(i)),
  isActive: i => Boolean(accounts[i]?.view) && !closing,
  label: i => config.names[i],
  reload: i => { if (accounts[i]?.view && !closing) refreshAccount(i); },
  changed: () => publish(),
  BrowserWindow,
  openExternal: async url => { await shell.openExternal(webURL(url).href); },
  title: '/hunt for PokeIdle', article: 'a', storeId: '', match: isHunt, accepts: manifest => isHunt(manifest)
});
const extensions = { sniper, hunt };
// Notificações do Windows. Guardadas até fechar: sem referência, o clique pode se perder.
const notifications = new Set();
// Nome curto da página interna interrompida, para o registro. As contas entram pelo número, em createAccount.
function viewName(webContents) {
  const same = view => view?.webContents === webContents;
  if (same(uiView)) return 'interface';
  if (same(railView)) return 'trilho';
  if (same(statusView)) return 'barra de status';
  if (same(reportWindow)) return 'relatório flutuante';
  if (same(toggleView)) return 'botão de mostrar a barra';
  if (same(gridShortcutView)) return 'atalho de voltar ao grid';
  if (cardsViews.some(same)) return 'cartões do modo leve';
  return 'janela auxiliar';
}
// Página de uma janela interna interrompida (as contas registram a própria linha, com o motivo) e processo auxiliar que terminou.
// Chega só o motivo e o código: nenhum caminho, endereço ou conteúdo de página.
const CRASHED = new Set(['crashed', 'oom', 'launch-failed', 'integrity-failure']);
app.on('render-process-gone', (_event, webContents, details) => {
  if (closing || accounts.some(a => a.view?.webContents === webContents)) return;
  appLog.error('janela', 'Página interrompida (' + viewName(webContents) + '; ' + gone(details) + ')');
});
app.on('child-process-gone', (_event, details) => {
  if (details?.reason === 'clean-exit') return; // Saída normal (canais de áudio, por exemplo) não é evento.
  appLog[CRASHED.has(details?.reason) ? 'error' : 'warn']('processo', 'Processo auxiliar encerrado (' + gone(details) + ')');
});
// Mostrar uma conta (ou o grid) fecha as Configurações, que ficariam por cima dela.
function openSection(section) {
  accountMenu = null;
  page = pages.pageOf(pages.panelOf(section));
  sectionRequest = { section, serial: ++sectionSerial };
}
function closeSettingsPanel() { accountMenu = null; if (page === 'contas') return; page = 'contas'; updateMetrics(); }
const visibilityShortcut = require('./global-shortcut').createGlobalShortcut(
  globalShortcut, () => gate.locked || closing, () => {
    if (!win || win.isDestroyed() || (capturingShortcut && page === 'ajustes' && win.isFocused())) return;
    if (!win.isVisible() || win.isMinimized()) focusAccount(null);
    else win.hide();
  }
);
function resumeShortcut() {
  try { visibilityShortcut.apply(config.shortcuts); }
  catch (error) {
    config.shortcuts.enabled = false;
    shortcutWarning = error.message;
  }
}
function focusAccount(i) {
  if (closing || !win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
  if (gate.locked) { lockView?.webContents.focus(); return; }
  if (Number.isInteger(i) && accounts[i]?.view) { selected = i; closeSettingsPanel(); layout(); accounts[i].view.webContents.focus(); }
  publish();
}
// Com `alert`, é um aviso de conta: no modo privacidade sai sem detalhes (o título e o texto viram os genéricos de quiet-hours.js).
// O "Não incomodar" é decidido por quem chama: o vigia, aviso por aviso, e a saúde da página em createAccount. Os testes pedidos
// pela pessoa e os avisos do próprio app não levam a marca e saem como vieram.
function showNotification(title, body, account = null, alert = false) {
  if (closing || !Notification.isSupported()) return;
  if (Number.isInteger(account) && config.accountAlerts.windows[account] === false) return;
  if (gate.locked) { title = 'PokeIdle Multi'; body = 'Há uma atualização de atividade no aplicativo.'; account = null; }
  const out = alert && !gate.locked ? outing(config.privateAlerts, title, body) : { title, text: body };
  const notification = new Notification({ title: out.title, body: out.text });
  notifications.add(notification);
  const done = () => notifications.delete(notification);
  notification.on('click', () => { done(); focusAccount(account); });
  notification.on('close', done);
  setTimeout(() => { if (notifications.has(notification)) notification.close(); done(); }, 10 * 60000).unref();
  notification.show();
}
// Memória de cada conta (processo da página), em MB.
function accountMemory() {
  const byPid = new Map(app.getAppMetrics().map(m => [m.pid, m]));
  const result = new Map();
  accounts.forEach((a, i) => {
    if (!a.view || a.view.webContents.isDestroyed()) return;
    const metric = byPid.get(a.view.webContents.getOSProcessId());
    const mb = metric && memoryMb(metric, process.platform, privateSet);
    if (mb != null) result.set(i, mb);
  });
  return result;
}
// Troca automática na Torre: a conta roda dentro da página do jogo e o clique é o da lista "Equipe" do jogo.
function runTower(i, code) {
  const wc = accounts[i]?.view?.webContents;
  if (!wc || wc.isDestroyed()) return Promise.reject(new Error('conta fechada'));
  return wc.executeJavaScript(code, false);
}
const choiceRunner = createChoiceRunner({
  enabled: i => !huntExecutor.busy(i) && !closing && config.torreEscolha?.[i] === true && !!accounts[i]?.view,
  warn: (i, reason) => appLog.warn('torre-escolha', 'Conta ' + (i + 1) + ': ' + reason),
  run: runTower, remember: (i, text) => monitor.note(i, 'torre', text), changed: () => publish()
});
const torreSwap = createTorreSwap({
  enabled: i => config.torreSwap.enabled[i] === true && Boolean(accounts[i]?.view) && !closing,
  blocked: i => huntExecutor.busy(i) || choiceRunner.blocked(i) || !!gameStates.get(i)?.choiceBlocksSwap(), run: runTower,
  remember: (i, text) => monitor.note(i, 'torre', text),
  changed: () => publish()
});
// Recusa o novo segredo antes de trocar config.remote. A leitura de versões antigas continua em openSecret.
function sealSecret(value) {
  if (!value) return '';
  try {
    if (safeStorage.isEncryptionAvailable()) return 'enc:' + safeStorage.encryptString(value).toString('base64');
  } catch { /* Não exponha detalhes do serviço de criptografia na tela. */ }
  throw new Error('O Windows não conseguiu cifrar o link ou token dos avisos. O novo valor não foi salvo. Tente novamente mais tarde.');
}
function openSecret(value) {
  if (typeof value !== 'string' || !value) return '';
  if (!value.startsWith('enc:')) return value;
  try { return safeStorage.decryptString(Buffer.from(value.slice(4), 'base64')); } catch { return ''; }
}
// "Não incomodar" (quiet-hours.js): na janela, o aviso que não é shiny nem lendário fica só na Atividade, marcado como silenciado.
// Só conta o que avisaria em algum canal (Windows ou celular) com as opções da pessoa: sem canal ligado não há o que segurar, e a
// Atividade não ganha a marca.
function alertChannels(account, type) {
  const on = channel => !Number.isInteger(account) || config.accountAlerts[channel][account] !== false;
  return [on('windows') && config.alerts !== false && config.notify[type] === true,
    !gate.locked && on('remote') && config.remote.channel !== 'off' && Boolean(config.remote.secret) && config.remote.types[type] === true];
}
function quietHolds(account, type, windows, remote) { return silences(config.quietHours, [type], new Date()) && (windows || remote); }
// Identificador sem segredo do destino atual dos avisos: muda de valor quando canal, link/token ou chat mudam.
// A fila de avisos guarda esse número, nunca o segredo, e revalida no despacho.
const remoteDestino = { valor: 0 };
const remote = createRemoteAlerts({
  settings: () => ({ channel: gate.locked ? 'off' : config.remote.channel, secret: openSecret(config.remote.secret), chat: config.remote.chat, types: config.remote.types, destination: String(remoteDestino.valor) }),
  permitido: ({ account }) => !gate.locked && (account === null || account === undefined || config.accountAlerts.remote[account] !== false),
  fetch: (url, init) => net.fetch(url, init),
  changed: () => publish()
});
// Travas temporárias das ações do celular: só memória, não mudam preferências.
const mobileHolds = require('./mobile-actions').createMobileHolds();
const periodStats = periods.open(path.join(app.getPath('userData'),'period-stats.json'),fs);
const summaries = periods.dispatcher({
  store: periodStats, config: () => config,
  paused: () => gate.locked || closing || !remote.configured(),
  send: message => remote.summary(message)
});
const gameStates = new Map(); // conta -> estado do jogo (game-watch.js)
const rare = require('./rare-tracker').open(path.join(app.getPath('userData'), 'rare-tracker.json'), fs);
let rareWriteFailed = false;
function flushRare() {
  try { periodStats.flush(); } catch { appLog.warn('resumo','Falha ao salvar acumulado.'); }
  try { rare.flush(); rareWriteFailed = false; } catch { rareWriteFailed = true; }
}
setInterval(flushRare, 5000).unref();
app.on('before-quit', flushRare);
const diagnostics = createDiagnostics(appLog);
// Resumo do estoque a cada 6 h: o controle da tentativa fica fora do estado descartável do jogo
// (hibernação, desligamento e reabertura não perdem a confirmação em trânsito).
const resumoEstoque = createResumoEstoque({
  prefs: config,
  gravar: () => save(),
  log: aviso => appLog.warn('estoque', 'Resumo do estoque: não foi possível gravar ' + aviso + '.')
});
const monitor = createMonitor({
  discarded: diagnostics.frames,
  // Resumo do estoque a cada 6 h (opt-in em Avisos no celular). O "último envio" só é gravado
  // quando o serviço de avisos aceita o pedido (HTTP 2xx), não quando o aparelho recebe; a tentativa entra em estoqueResumoTentativaEm antes da
  // mensagem sair, então reiniciar antes da confirmação não manda o mesmo resumo de novo na hora.
  // O acompanhamento fica em estoque-resumo.js; falha de gravação segue em memória e vira aviso
  // no log, sem dados sensíveis.
  estoqueResumo: id => ({
    ligado: config.remote?.types?.estoqueResumo === true,
    destinoOk: () => !gate.locked && !closing && config.accountAlerts.remote[id] !== false && remote.configured(),
    ...resumoEstoque.contrato(id)
  }),
  ruleSample: (id,wc,data) => !closing && !gate.locked && accounts[id]?.view?.webContents === wc ? ruleEngine.sample(config.alertRules,id,data,performance.now()) : [],
  ruleForget: id => ruleEngine.interrupt(id),
  recordRare: (id,key)=>{ rare.record(id,key); periodStats.record(id,key,Date.now()); },
  periodSample: (id,result,wc)=>periodStats.sample(id,result,!!(accounts[id]?.view?.getVisible() && win?.isVisible() && !win.isMinimized() && !gate.locked),Date.now(),wc),
  diagnose: (id, status) => {
    const view = accounts[id]?.view;
    if (!view || closing) return;
    const { width, height } = view.getBounds();
    appLog.info('vigia', `Conta ${id + 1}: ${status}; visível=${view.getVisible()} área=${width}x${height} leve=${config.lightMode} economia=${config.economy} vigia=${monitor.watching(id)}`);
  },
  focused: () => selected,
  accounts: () => closing ? [] : accounts.map((a, i) => ({ id: i, wc: a.view?.webContents, document: a.huntDocument })).filter(p => p.wc && !p.wc.isDestroyed()),
  label: i => config.names[i],
  options: () => config,
  saveVotes: () => { try { save(); } catch { /* Tenta de novo no próximo voto. */ } },
  notify: ({ title, body, account }) => showNotification(title, body, account, true),
  reload: (id, reason) => {
    const account = accounts[id];
    if (!account?.view || closing) return;
    refreshAccount(id, false, true);
    account.linkStatus = reason; publish();
  },
  memory: accountMemory,
  changed: () => publish(),
  observe: (i, game) => { gameStates.set(i, game); choiceRunner.observe(i, game); torreSwap.observe(i, game); torreAuto.observe(i, game); observeAutoHunt(i); },
  disconnect: i => choiceRunner.forget(i),
  forward: ({ account, type, text, fixedTitle, confirmar }, at) => {
    if (gate.locked || (Number.isInteger(account) && config.accountAlerts.remote[account] === false)) {
      if (typeof confirmar === 'function') confirmar(false);
      return;
    }
    const out = outing(config.privateAlerts, fixedTitle ? "PokeIdle Multi" : account === null || account === undefined ? 'PokeIdle Multi' : `PokeIdle · ${config.names[account]}`, text);
    mobile.forward({ account, type, at });
    remote.forward({ type, account, text: out.text, title: out.title, confirmar });
  },
  muted: (account, type) => quietHolds(account, type, ...alertChannels(account, type)) ||
    (type !== 'shiny' && mobileHolds.muted(account))
});
const objectiveAlerts = createObjectiveAlerts({ tasks: () => config.objectives.tasks, now: Date.now, notify: text => monitor.alert(null, 'objetivos', text) });
// Não persistir autorização nem incluir no backup. Consultar só as contas em uso.
const livesApp = createLivesRunner({
  rewardError: message => appLog.error('lives', message),
  memory: { metrics: () => app.getAppMetrics(), os, privateSet, warn: message => {
    appLog.warn('lives', message);
    monitor.liveMemory(message);
  } },
  openWindow: createLivesView({ BrowserWindow, session, parent: () => win }),
  official: () => accounts.slice(0, config.accountCount).flatMap((account, i) =>
    account.view && !account.view.webContents.isDestroyed() ? gameStates.get(i)?.appLives() ?? [] : []),
  changed: () => { if (!closing && !gate.locked) publish(); }
});

// Vigia da Kick: o script no Firefox manda o estado da aba (kick-bridge.js) e o app decide (kick-watch.js).
const kickInfo = id => gameStates.get(id)?.kick?.() ?? null;
const kickWatch = createKickWatch({
  settings: () => config.kick,
  officialLives: () => { const g = monitor.state(); return g.livesKnown ? g.lives.filter(l => l.platform === 'kick') : null; },
  linkedLogin: () => kickInfo(config.kick.account)?.login ?? null,
  alert: (text, notify) => (notify ? monitor.alert(config.kick.account, 'kick', text) : monitor.note(config.kick.account, 'kick', text)),
  changed: () => publish(), scriptVersion: KICK_SCRIPT_VERSION
});
const kickBridge = createKickBridge({
  port: KICK_PORT, token: () => config.kick.token,
  script: port => buildUserscript({ port, token: config.kick.token }),
  onReport: body => { if (gate.locked) throw Error('Pausado'); return kickWatch.report(body); }
});
let kickPending = Promise.resolve();
async function applyKick() {
  kickPending = kickPending.then(() => config.kick.enabled && !gate.locked && !closing ? kickBridge.start() : kickBridge.stop());
  await kickPending;
  publish();
}
// Impede a suspensão do Windows (a tela ainda pode apagar) enquanto a opção estiver ligada.
function applyKeepAwake() {
  const on = config.keepAwake && !closing;
  if (on && keepAwakeId === null) keepAwakeId = powerSaveBlocker.start('prevent-app-suspension');
  else if (!on && keepAwakeId !== null) { powerSaveBlocker.stop(keepAwakeId); keepAwakeId = null; }
}
const ultra = createUltra({
  pages: () => accounts.map((a, i) => ({ id: i, wc: a.view?.webContents })).filter(p => p.wc && !p.wc.isDestroyed()),
  changed: () => publish()
});
let ultraTimer, dailyTimer;
function toggleUltra() {
  if (huntExecutor.busy()) return;
  ultra.toggle().catch(error => { const account = accounts[selected ?? lastActiveAccount]; if (account) account.linkStatus = error.message; publish(); });
}
// Passe de Batalha: o resultado de cada conta aparece na linha de status dela por um minuto.
const passe = createPasse({
  // Fechando o app, a fila esvazia: o clique automático não pode sair depois de o fechamento começar.
  pages: () => closing ? [] : accounts.map((a, i) => ({ id: i, wc: a.view?.webContents })).filter(p => p.wc && !p.wc.isDestroyed()),
  changed: () => publish(),
  report: (id, text) => showAccountNote(id, text),
  history: (id, text) => monitor.note(id, 'reminders', text),
  auto: id => config.passeAuto[id] === true && config.enabled[id] !== false,
  skip: id => huntExecutor.busy(id) || id === selected || torreAuto.busy(id),
  remind: all => {
    const ids = all.filter(i => config.passeRemind[i] !== false);
    if (ids.length) monitor.remind(`🎟 Passe de hoje ainda não pego (o dia vira à meia-noite e a trilha volta ao Dia 1): ${ids.map(i => config.names[i]).join(', ')}`, ids);
  }
});
// Ações do celular: condição confiável e efeito síncrono. A pausa/silêncio vale só
// até retomar/reativar ou fechar o app; não mexe em preferências nem no jogo.
// A ponte isola falhas de atualização visual depois do ponto de efetivação.
const mobileHost = require('./mobile-action-host').createMobileActionHost({
  getConfig: () => config, getAccounts: () => accounts, getGate: () => gate,
  isClosing: () => closing, isChanging: id => changingAccounts.has(id), holds: mobileHolds,
  getExecutor: () => huntExecutor, getMotor: () => huntMotor,
  observe: id => observeAutoHunt(id), publish: () => publish(),
  report: () => appLog.warn('celular', 'Falha ao atualizar a tela depois de uma ação do celular.')
});
const mobile = require('./mobile-controller').createMobileController({
  version: app.getVersion(), packaged: app.isPackaged, gate, epoch: () => lockEpoch,
  closing: () => closing || restartingForBackup, config, save, appLog,
  actionCheck: (action, account) => mobileHost.check(action, account),
  actionApply: (action, account) => mobileHost.apply(action, account),
  confirm: async (message, detail) => (await dialog.showMessageBox(win, {
    type: 'question', title: 'Acesso pelo celular', message, detail,
    buttons: ['Cancelar', 'Confirmar'], defaultId: 0, cancelId: 0, noLink: true
  })).response === 1,
  sources: {
    monitor, gameStates, dailyOf, estoque: i => monitor.accountState(i)?.estoque,
    viewState(i, game) {
      const a = accounts[i], wc = a?.view?.webContents;
      if (changingAccounts.has(i)) return 'unknown';
      if (!wc || wc.isDestroyed()) return 'absent';
      if (a.mobileNavigating || !a.huntDocument || a.loadFailed || wc.isLoadingMainFrame() ||
          wc.isCrashed() || !game || game.connectionId() === a.previousConnection ||
          !monitor.currentReading(i, wc, a.huntDocument, game)) return 'unknown';
      return 'current';
    }
  }
});
app.on('before-quit', mobile.stop);

// Diárias de uma conta: voto (24 h desde o último), prêmio do Passe e entrada da Torre.
function dailyOf(i) {
  const game = monitor.accountState(i);
  const votedAt = Number(config.votedAt?.[i]) || 0;
  const vote = game?.vote ? 'pendente' : votedAt && Date.now() - votedAt < 24 * 3600000 ? 'feito' : 'desconhecido';
  const pass = { pronto: 'pendente', nada: 'feito', fora: 'fora' }[passe.stateOf(i)] ?? 'desconhecido';
  return { vote, votedAt, passe: pass, torre: torreAuto.dayState(i) };
}
// Mensagem curta na linha de status da conta, por um minuto.
function showAccountNote(id, text) {
  const account = accounts[id];
  if (!account) return;
  account.linkStatus = text; publish();
  setTimeout(() => { if (account.linkStatus === text) { account.linkStatus = ''; publish(); } }, 60000).unref?.();
}
// Torre diária: lembrete e entrada automática por conta, cada uma no seu horário (ver torre-auto.js).
const torreAuto = createTorreAuto({
  accounts: () => closing ? [] : accounts.map((a, i) => ({ id: i, wc: a.view?.webContents })).filter(p => p.wc && !p.wc.isDestroyed() && p.id < config.accountCount),
  settings: id => ({ enabled: config.torreAuto.enabled[id] === true && config.enabled[id] !== false, alvo: config.torreAuto.alvo[id],
    hour: config.torreAuto.hour[id], remind: config.torreAuto.remind[id] !== false, remindHour: config.torreAuto.remindHour[id] }),
  done: {
    get: id => config.torreAuto.done[id],
    set: (id, day) => { if (config.torreAuto.done[id] === day) return; config.torreAuto.done[id] = day; try { save(); } catch { /* Tenta de novo na próxima vez. */ } }
  },
  zoomed: () => selected,
  run: (id, code) => {
    const wc = accounts[id]?.view?.webContents;
    if (!wc || wc.isDestroyed()) return Promise.reject(new Error('conta fechada'));
    return wc.executeJavaScript(code, true);
  },
  reloadToHunt: (id, slug) => {
    const account = accounts[id], wc = account?.view?.webContents;
    if (!wc || wc.isDestroyed() || closing) return;
    // ?hunt= é o atalho do próprio jogo: ao entrar, ele escolhe essa hunt.
    const url = new URL('/', gameStart(config)); url.searchParams.set('hunt', slug);
    account.reloadUntil = Date.now() + 10000;
    account.status = 'Voltando para a hunt…'; publish();
    wc.loadURL(url.href).catch(() => { account.status = 'Falha ao carregar. Use ↻ para tentar novamente.'; publish(); });
  },
  report: (id, text) => showAccountNote(id, text),
  history: (id, text) => monitor.note(id, 'torre-dia', text),
  remind: (ids, text) => monitor.remind(`${text}: ${ids.map(i => config.names[i]).join(', ')}`, ids),
  busyElsewhere: id => huntExecutor.busy(id) || passe.summary().busy,
  changed: () => publish()
});
function claimPasse() {
  if (huntExecutor.busy()) return;
  passe.claimAll().catch(error => { const account = accounts[selected ?? lastActiveAccount]; if (account) account.linkStatus = error.message; publish(); });
}
function openCockpit(id) {
  if (gate.locked) return;
  const account = accounts[id];
  try { sniper.openCockpit(id); if (account) account.linkStatus = ''; }
  catch (error) { if (account) account.linkStatus = error.message; else throw error; }
  publish();
}

function refreshAccount(id, ignoreCache = false, automatic = false) {
  const account = accounts[id];
  if (!account || closing || (!account.view || account.view.webContents.isDestroyed())) return;
  const wc = account.view.webContents;
  account.refreshing = true;
  try {
    const safeBase = huntExecutor.refresh(id,wc);
    if (!automatic) account.health?.manual();
    // Uma recarga solicitada pelo usuário pode prosseguir apesar de beforeunload.
    account.reloadUntil = Date.now() + 10000;
    account.linkStatus = '';
    account.status = ignoreCache ? 'Buscando versão nova…' : 'Recarregando…';
    publish();
    if (safeBase) void wc.loadURL(safeBase).catch(() => { account.status = 'Falha ao recarregar.'; publish(); });
    else if (!wc.getURL() || (config.estritoSites && !accountURL(wc.getURL()))) loadAccount(account);
    else if (ignoreCache) wc.reloadIgnoringCache();
    else wc.reload();
  } finally { account.refreshing = false; }
}
function collapseFocus(collapsed) {
  const previous = config.focusColumn;
  config.focusColumn = { collapsed };
  try { save(); } catch (error) { config.focusColumn = previous; throw error; }
  layout(); publish();
}
function installReloadKeys(wc, accountId) {
  wc.on('before-input-event', (event, input) => {
    if (gate.locked) {
      if (wc !== lockView?.webContents || (input.control && !['v','a','z'].includes(input.key.toLowerCase())) || input.alt || input.meta || /^F\d+$/.test(input.key)) event.preventDefault();
      return;
    }
    if (input.type !== 'keyDown' || input.isAutoRepeat) return;
    // Em captura, até as teclas fixas devem ser recusadas pelo campo, não executadas.
    const ui = wc === uiView?.webContents;
    if (setupOpen) return;
    if (ui && page === 'ajustes' && capturingShortcut) return;
    const combo = shortcuts.chord(input.key, input.control, input.alt, input.shift, input.meta);
    const action = shortcuts.localAction(config.shortcuts, combo);
    if (action && !ui && win?.isFocused()) {
      if (action === 'ultra') { event.preventDefault(); toggleUltra(); return; }
      if (headerHidden) return;
      if (action === 'collapse') {
        if (selected === null || page !== 'contas') return;
        event.preventDefault();
        try { collapseFocus(!config.focusColumn.collapsed); } catch (error) { console.warn('Coluna não salva:', error.message); }
        return;
      }
      event.preventDefault();
      if (action === 'palette') shortcutOrigin = wc;
      uiView?.webContents.focus();
      uiView?.webContents.send('command-shortcut', action);
      return;
    }
    if (input.control && input.alt && !input.shift && /^[1-5]$/.test(input.key)) {
      event.preventDefault(); const position = Number(input.key) - 1;
      const id = position === 4 ? 4 : visibleOrder()[position];
      if (id === 4) { selected = null; closeSettingsPanel(); layout(); publish(); }
      else if (accounts[id]?.view) { selected = id; closeSettingsPanel(); layout(); accounts[id].view.webContents.focus(); publish(); }
      return;
    }
    if (input.control && input.alt && !input.shift && input.key.toLowerCase() === 's') {
      event.preventDefault(); openCockpit(accountId ?? selected ?? lastActiveAccount); return;
    }
    if (input.control && input.alt && !input.shift && input.key.toLowerCase() === 'p') {
      event.preventDefault(); claimPasse(); return;
    }
    if (input.alt) return;
    const key = input.key.toLowerCase();
    if (key !== 'f5' && !(key === 'r' && (input.control || input.meta))) return;
    event.preventDefault();
    const id = accountId ?? selected ?? lastActiveAccount;
    refreshAccount(id, key === 'f5' ? Boolean(input.control || input.shift) : Boolean(input.shift));
  });
}

// Twitch: sessão exclusiva; nenhum dado de autenticação sai desta consulta.
const AUTH_COOKIE = 'auth-token'; // Nome ainda não verificado na Twitch real.
let twitchSession, loginWindow, clearingTwitch = false, twitchClosing = false;
function isolatedSession() {
  if (!twitchSession) {
    twitchSession = session.fromPartition(PARTITION);
    twitchSession.setPermissionRequestHandler((_wc, _name, cb) => cb(false));
    twitchSession.setPermissionCheckHandler(() => false);
    twitchSession.on('will-download', event => event.preventDefault());
  }
  return twitchSession;
}
async function hasAuthCookie() {
  return (await isolatedSession().cookies.get({ url: 'https://www.twitch.tv', name: AUTH_COOKIE })).length > 0;
}
function twitchWindow(purpose) {
  isolatedSession();
  const login = purpose === 'login';
  const popup = new BrowserWindow({ parent: win, show: false, skipTaskbar: !login, title: 'Twitch',
    autoHideMenuBar: true, webPreferences: { partition: PARTITION, nodeIntegration: false, contextIsolation: true,
      // Só na vigia: o vídeo precisa tocar escondido e mudo.
      ...(purpose === 'watch' ? { autoplayPolicy: 'no-user-gesture-required' } : {}),
      sandbox: true, devTools: false, navigateOnDragDrop: false, backgroundThrottling: login } });
  const wc = popup.webContents;
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  function guard(event, url, _inPlace, isMainFrame) {
    if ((event.isMainFrame ?? url?.isMainFrame ?? isMainFrame) === false) return;
    if (!isAllowedUrl(event.url ?? url?.url ?? url, { purpose })) event.preventDefault();
  }
  for (const name of ['will-navigate', 'will-redirect', 'will-frame-navigate']) wc.on(name, guard);
  popup.on('page-title-updated', event => event.preventDefault());
  if (login) wc.on('did-navigate', () => {
    const url = wc.getURL();
    popup.setTitle(isAllowedUrl(url, { purpose }) ? new URL(url).hostname : 'Twitch');
  });
  else wc.setAudioMuted(true);
  return popup;
}
const twitchFarm = createTwitchFarm({ onChange: () => { if (uiView && !twitchClosing) publish(); } });
twitchFarm.configure(config.twitch);
const twitchRunner = createTwitchRunner({ farm: twitchFarm, hasAuthCookie, openWindow(url, onClosed) {
  const popup = twitchWindow('watch'), wc = popup.webContents;
  popup.once('closed', onClosed);
  void popup.loadURL(url).catch(() => { if (!popup.isDestroyed()) popup.destroy(); });
  // Reconfere o destino no próprio documento: ele pode navegar depois da consulta do processo principal.
  const pathLiteral = JSON.stringify(new URL(url).pathname);
  return { url: () => wc.mainFrame.url, read: script => wc.executeJavaScriptInIsolatedWorld(1, [{
    code: `if (location.origin !== 'https://www.twitch.tv' || location.username || location.password || location.pathname.toLowerCase() !== ${pathLiteral}) throw Error(); ${script}`
  }]), destroy: () => { if (!popup.isDestroyed()) popup.destroy(); } };
} });
function closeTwitch() {
  twitchClosing = true;
  twitchRunner.stop();
  loginWindow?.destroy();
}
async function twitchCommand(command, value) {
  if (twitchClosing || clearingTwitch) throw new Error('Twitch indisponível');
  if (command === 'twitch-config') {
    if (!validCommandConfig(value)) throw new Error('Configuração inválida');
    const previous = config.twitch, next = normalizeConfig(value);
    if (!next.enabled || next.channel !== previous.channel) twitchRunner.stop();
    if (!next.enabled) loginWindow?.destroy();
    config.twitch = next;
    try { save(); } catch (error) { config.twitch = previous; throw error; }
    twitchFarm.configure(next);
  } else if (command === 'twitch-watch') {
    if (value === 'start') await twitchRunner.start();
    else if (value === 'stop') twitchRunner.stop();
    else throw new Error('Ação inválida');
  } else {
    if (value !== undefined) throw new Error('Valor inválido');
    if (command === 'twitch-login') {
      if (!config.twitch.enabled) throw new Error('Twitch desligada');
      if (loginWindow) { loginWindow.focus(); return; }
      const popup = loginWindow = twitchWindow('login');
      popup.once('closed', () => {
        loginWindow = null;
        if (!clearingTwitch && !twitchClosing) void twitchRunner.refreshAuth();
      });
      popup.show();
      void popup.loadURL('https://www.twitch.tv/login').catch(() => { if (!popup.isDestroyed()) popup.destroy(); });
    } else if (command === 'twitch-logout') {
      clearingTwitch = true;
      try {
        twitchRunner.stop();
        loginWindow?.destroy();
        twitchFarm.setConnected(false);
        const isolated = isolatedSession();
        const results = await Promise.allSettled([isolated.clearStorageData(), isolated.clearCache()]);
        if (results.some(r => r.status === 'rejected')) throw new Error('Falha ao limpar a sessão Twitch');
      } finally { clearingTwitch = false; }
    }
  }
}

// Depois de aplicar um backup, o preferences.json é o do backup e tem de continuar sendo: cada gravação põe de novo o backup
// por cima da memória (backup.pin). Sem isto, um salvar comum daqui até o reinício (voto, posição da janela, opção mudada)
// gravaria a memória, que ainda não tem o backup, e o desfaria.
function save() {
  if (!prefsGuard.canSave()) {
    // Com a leitura ruim na abertura, nada é gravado: nem por mudança na tela, nem pelo fechamento.
    if (!prefsRefusalLogged) { prefsRefusalLogged = true; appLog.error('preferencias', 'Gravação recusada porque a leitura das preferências falhou na abertura. Nada foi gravado; a mudança fica só nesta sessão.'); }
    throw Error('As preferências não puderam ser lidas na abertura; as gravações automáticas estão suspensas e nada foi gravado.');
  }
  // Mesmo fluxo da redefinição (writeAtomic): temporário novo, exclusivo e restrito (0600), escrito pelo próprio
  // descritor e trocado por rename no fim; falhando em qualquer passo, só o temporário criado aqui é apagado.
  try {
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    writeAtomic(configPath, preferenceText(config));
    config.performanceProfile = profiles.active(config);
  } catch (error) {
    appLog.error('preferencias', 'Não foi possível salvar as preferências: ' + describe(error));
    throw error;
  }
}
// Temporário novo, exclusivo e restrito (0600) desde a criação; a criação com wx recusa caminho ocupado.
// Devolve o nome e o descritor aberto: quem grava escreve pelo próprio descritor (o nome não é reaberto).
function exclusiveTemp(target) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const candidate = `${target}.tmp-${crypto.randomBytes(8).toString('hex')}`;
    try { return { temporary: candidate, descriptor: fs.openSync(candidate, 'wx', 0o600) }; }
    catch (error) { if (error?.code !== 'EEXIST') throw error; }
  }
  throw Error('nenhum nome de temporário livre');
}
// O conteúdo exatamente como o app grava as preferências (a mesma serialização do save, com o pin do backup).
function preferenceText(source) {
  return JSON.stringify(backup.pin({ ...source, mobileAccess: source.mobileAccess?.origin ? mobilePolicy.preferences(source.mobileAccess) : undefined, autoHunt: undefined, performanceProfile: profiles.active(source) }), null, 2);
}
// Escreve `target` de uma vez: temporário exclusivo ao lado, escrito pelo descritor e troca por rename no fim.
// Falhando (gravar, fechar ou trocar), o temporário criado aqui sai e o destino continua como estava.
function writeAtomic(target, text) {
  let temporary = '';
  try {
    const slot = exclusiveTemp(target);
    temporary = slot.temporary;
    try { fs.writeFileSync(slot.descriptor, text); }
    finally { fs.closeSync(slot.descriptor); }
    fs.renameSync(temporary, target);
    temporary = '';
  } catch (error) {
    if (temporary) { try { fs.rmSync(temporary, { force: true }); } catch { /* fica para a próxima limpeza */ } }
    throw error;
  }
}
// Copia os bytes para um arquivo NOVO, exclusivo e restrito (0600), escrevendo pelo próprio descritor. Só a
// abertura exclusiva bem-sucedida prova que o arquivo é desta tentativa: se a abertura falhar (nome ocupado,
// EIO), nada é apagado; falhando a gravação ou o fechamento depois de criar, só a cópia criada aqui sai (não
// fica cópia vazia nem parcial). A cópia nunca herda as permissões do original (nasce 0600). Quem chama confere
// os bytes depois.
function writeExclusive(target, data) {
  const descriptor = fs.openSync(target, 'wx', 0o600);
  try {
    try { fs.writeFileSync(descriptor, data); }
    finally { fs.closeSync(descriptor); }
  } catch (error) {
    try { fs.rmSync(target, { force: true }); } catch { /* fica para a próxima limpeza */ }
    throw error;
  }
  return target;
}
// Pasta de Downloads para o diálogo de salvar o backup; se o sistema não a informa, o diálogo recebe só o nome do arquivo.
function downloadsFolder() { try { return app.getPath('downloads'); } catch { return ''; } }
// "Reiniciar agora" depois de aplicar um backup: o app abre de novo e carrega as preferências do disco. Não passa pelo
// fechamento comum; como nele e na atualização, os cookies pendentes das contas vão para o disco antes de sair. Um segundo
// pedido enquanto isso acontece não relança o app de novo.
let restartingForBackup = false;
async function restartForBackup() {
  if (restartingForBackup) return;
  restartingForBackup = true;
  mobile.stop();
  appLog.info('backup', 'Reinício para valer o backup aplicado');
  const flushes = accounts.flatMap(account => { try { return account.view ? [account.view.webContents.session.cookies.flushStore()] : []; } catch { return []; } });
  await Promise.allSettled(flushes);
  app.relaunch();
  app.exit(0);
}
// Contas na ordem em que aparecem na grade (no modo de 3 contas, só as três primeiras contas).
function visibleOrder() { return config.order.filter(id => id < config.accountCount); }
// O zoom antigo passa a ser o zoom do grid; ampliada começa em 100%.
function currentZoom() { return selected === null ? config.zoom : config.zoomFull; }
let usage = null;
let metricsTimer;
let networkTimer;
function measureUsage() {
  const metrics = app.getAppMetrics();
  const sample = items => summarize(items, process.platform, privateSet);
  usage = { measuredAt: Date.now(), total: sample(metrics), accounts: accounts.map(a => {
    if (!a.view) return null;
    const pid = a.view.webContents.getOSProcessId();
    return metrics.find(p => p.pid === pid) ? sample(metrics.filter(p => p.pid === pid)) : null;
  }) };
}
function updateMetrics() {
  clearInterval(metricsTimer); metricsTimer = null; usage = null;
  if (closing || !win || (!reportWindow && (headerHidden || win.isMinimized() || !win.isVisible()))) return;
  measureUsage(); // Primeira amostra inicia o intervalo de CPU.
  metricsTimer = setInterval(() => {
    measureUsage();
    if (page !== 'contas') publish();
    else { publishStatus(); publishReport(); }
  }, 3000);
  metricsTimer.unref();
}
const { about } = require('./settings-tools');
function state() {
  if (gate.locked) return { locked: true };
  const kickAccount = config.kick.account, kickGame = kickInfo(kickAccount);
  const kick = { priorityEnabled: config.kick.priorityEnabled, priority: config.kick.priority, enabled: config.kick.enabled, account: kickAccount, autoSwitch: config.kick.autoSwitch, autoReload: config.kick.autoReload, dailyReward: false,
    bridge: kickBridge.status(), watch: kickWatch.state(), bonus: kickGame ? { ...kickGame.bonus, pct: kickGame.pct } : null,
    firefox: Boolean(browsers.find(b => b.id === 'firefox' && b.executable)) };
  return { mobileAccess: mobile.summary(), estritoSites: config.estritoSites, setupOpen, shortcuts: config.shortcuts, shortcutWarning, schedules: config.schedules, passwordLock: gate.state(), performanceProfiles: profiles.describe(config), profile: profiles.active(config), canUndoProfile: !!profileUndo, focusColumn: config.focusColumn, accountMenu, activeAccount: selected ?? lastActiveAccount, appearance: config.appearance, rail: config.rail, sectionRequest, about: about(app.getVersion(), process.versions), appVersion: app.getVersion(), releaseNotes: releaseNotes.view(), twitch: twitchFarm.state(), livesApp: livesApp.state(), kick, reportOpen: Boolean(reportWindow), miniReport: config.miniReport, order: visibleOrder(), viewMode: config.viewMode, accountCount: config.accountCount, alerts: config.alerts, autoRecover: config.autoRecover, economy: config.economy, trayMode: config.trayMode, startWithWindows: config.startWithWindows, startWithWindowsSupported: autostart.supported, lightMode: config.lightMode, lightPinned: [...config.lightPinned], keepAwake: config.keepAwake, sniper: sniper.state(), hunt: hunt.state(), ultra: ultra.summary(), passe: passe.summary(), notify: { ...config.notify }, quietHours: { ...config.quietHours, active: isQuiet(config.quietHours, new Date()) }, privateAlerts: config.privateAlerts,
    hiddenEconomy: config.hiddenEconomy,
    objectives: viewOf({ tasks: config.objectives.tasks, autos: autosOf(accounts.map((a, i) => ({ enabled: Boolean(a.view), inMode: i < config.accountCount, daily: dailyOf(i) }))), now: Date.now() }),
    alertRules: config.alertRules, periodSummary: { ...config.periodSummary }, remote: { channel: config.remote.channel, hasSecret: Boolean(config.remote.secret), chat: config.remote.chat, types: { ...config.remote.types }, status: remote.status() },
    rareLines: rareWriteFailed ? [...rare.lines(), 'Falha ao salvar; nova tentativa automática.'] : rare.lines(), memory: { ...config.memory }, game: monitor.state(), usage, update: updates && { ...updates.getState(), waiting: Boolean(restartTimer) }, url: config.url, selected, page, addressOpen: page !== 'contas', headerHidden, browsers: browsers.map(b => ({ id: b.id, name: b.name, available: Boolean(b.executable) })), accounts: accounts.map((a, i) => ({
    id: i, manualEnabled: config.enabled[i], hibernated: config.enabled[i] && !a.view, name: config.names[i], color: config.colors[i], recovery: recovery[i], health: a.health?.state(), enabled: Boolean(a.view), muted: config.muted[i], zoom: currentZoom()[i], zoomMode: selected === null ? 'grid' : 'ampliada', status: a.status, linkStatus: a.linkStatus, browser: config.browsers[i],
    sniper: { enabled: config.sniper.enabled[i], loaded: sniper.loaded(i) }, hunt: { enabled: config.hunt.enabled[i], loaded: hunt.loaded(i) },
    autoHunt: autoHuntStatus[i], autoHuntV2: huntMotor.estado(i),
    ultra: ultra.stateOf(i), passe: passe.stateOf(i), passeAuto: config.passeAuto[i], passeRemind: config.passeRemind[i] !== false, daily: dailyOf(i), game: a.view ? monitor.accountState(i) : null,
    torreAuto: { enabled: config.torreAuto.enabled[i], alvo: config.torreAuto.alvo[i], hour: config.torreAuto.hour[i], remind: config.torreAuto.remind[i] !== false, remindHour: config.torreAuto.remindHour[i], status: torreAuto.status(i) },
    alerts: { windows: config.accountAlerts.windows[i] !== false, remote: config.accountAlerts.remote[i] !== false }, position: config.order.indexOf(i),
    torreEscolha: { enabled: config.torreEscolha[i], status: choiceRunner.status(i) },
    torre: { enabled: config.torreSwap.enabled[i], status: torreSwap.status(i) }
  })) };
}
// Relatório de problema (Ajustes → Registro de erros): reúne versões, sistema, janela, opções de desempenho, o estado de cada conta pelo
// número e os últimos eventos do registro; o texto é montado e limpo em problem-report.js. De cada conta sai só o que o relatório usa:
// o nome escolhido e o nick entram apenas na lista do que apagar das linhas, e nenhuma preferência é passada.
function copyProblemReport() {
  try { clipboard.writeText(problemReport()); } catch { throw new Error('Não foi possível copiar o relatório para a área de transferência. Tente de novo.'); }
}
function problemReport() {
  const attempt = read => { try { return read(); } catch { return undefined; } }; // Janela ou página destruída não impede o relatório.
  const states = accounts.map((a, i) => a.view ? attempt(() => monitor.accountState(i)) : null), bounds = attempt(() => win.getBounds());
  return buildProblemReport({
    app: { version: app.getVersion(), electron: process.versions.electron },
    os: { platform: process.platform, release: os.release(), arch: process.arch },
    memory: { total: os.totalmem() },
    accountCount: config.accountCount,
    accounts: accounts.map((a, i) => ({ number: i + 1, inMode: i < config.accountCount, on: Boolean(a.view), pageProblem: a.health?.state().problem === true,
      game: states[i] ? { problem: states[i].problem, slow: states[i].slow, place: states[i].place } : null,
      readMs: attempt(() => gameStates.get(i)?.probeAge()), rates: states[i]?.summary ? [states[i].summary.xpH, states[i].summary.goldH] : null,
      visible: attempt(() => a.view.getVisible()) })),
    performance: { light: config.lightMode === true, economy: config.economy === true, view: config.viewMode },
    window: { width: bounds?.width, height: bounds?.height, maximized: Boolean(attempt(() => win.isMaximized())) },
    diagnostics: attempt(() => supportLines({
      strict: config.estritoSites, hidden: config.hiddenEconomy, windows: config.notify?.estoque,
      remote: config.remote?.types?.estoque, lives: attempt(() => livesApp.state()),
      rows: states.slice(0, config.accountCount).map((state, i) => ({
        choiceEnabled: config.torreEscolha?.[i], choiceSummary: attempt(() => choiceRunner.summary(i)),
        stats: state?.stats, groups: state?.estoque?.grupos,
        stock: state && attempt(() => gameStates.get(i)?.entradaEstoque()),
        hunt: attempt(() => huntMotor.estado(i)), pause: attempt(() => huntExecutor.pauseReason(i))
      }))
    })),
    log: appLog.read(REPORT_EVENTS),
    private: [...config.names, ...(config.kick?.priority ?? []), ...states.map(state => state?.nick ?? '')],
    home: attempt(() => app.getPath('home'))
  });
}
function lightPlan() {
  return planGrid({ light: config.lightMode, order: visibleOrder(), enabled: id => Boolean(accounts[id]?.view), focus: lastActiveAccount, pinned: config.lightPinned });
}
function publishCards() {
  if (gate.locked) return;
  const plan = lightPlan();
  cardsViews.forEach((view, id) => {
    if (closing || view.webContents.isDestroyed()) return;
    if (selected === null && recovery[id]) {
      view.webContents.send('state', { appearance: config.appearance, issue: { ...recovery[id], name: config.names[id], id } }); return;
    }
    if (id === selected && !headerHidden) {
      const rows = config.focusColumn.collapsed ? [] : visibleOrder().filter(i => i !== id && accounts[i]?.view).map(i => {
        const { name, pulse, xpH } = cardOf({ id: i, name: config.names[i], state: monitor.accountState(i) });
        return { id: i, name, pulse: accounts[i].health?.state().problem ? 'problem' : pulse, xpH };
      });
      view.webContents.send('state', { appearance: config.appearance, column: { ...config.focusColumn, rows, shortcut: config.shortcuts.collapse } }); return;
    }
    view.webContents.send('state', {
      appearance: config.appearance, cards: selected === null && plan.cards.includes(id) ? [{ ...cardOf({ id, name: config.names[id], color: config.colors[id], state: monitor.accountState(id) }), autoHuntV2: huntMotor.estado(id) }] : []
    });
  });
}
function reportBounds(saved) {
  const primary = screen.getPrimaryDisplay();
  return normalizeBounds(saved, [primary, ...screen.getAllDisplays().filter(d => d.id !== primary.id)],
    { mini: config.miniReport, accounts: visibleOrder().length });
}
function publishReport() {
  if (gate.locked) return;
  if (closing || !reportWindow?.isVisible()) return;
  const rows = visibleOrder().map(id => ({
    id, enabled: Boolean(accounts[id]?.view), inMode: true,
    name: config.names[id], color: config.colors[id], state: accounts[id]?.view ? monitor.accountState(id) : null
  }));
  reportWindow.webContents.send('state', { appearance: config.appearance, mini: config.miniReport, privateAlerts: config.privateAlerts,
    ...reportOf({ accounts: rows, usage }) });
}
function openReport() {
  if (gate.locked || closing) return;
  const mini = config.miniReport, bounds = reportBounds(config.reportBounds);
  const popup = new BrowserWindow({
    ...bounds, minWidth: mini ? bounds.width : 260, maxWidth: mini ? bounds.width : 520,
    minHeight: mini ? bounds.height : 160, maxHeight: mini ? bounds.height : 640,
    alwaysOnTop: true, frame: !mini, resizable: !mini, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, title: mini ? 'Relatório mini · PokeIdle Multi' : 'Relatório · PokeIdle Multi', backgroundColor: '#0f1626',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true }
  });
  reportWindow = popup;
  popup.setMenu(null);
  popup.webContents.on('will-navigate', event => event.preventDefault());
  popup.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  popup.webContents.on('did-finish-load', publishReport);
  let timer;
  const persist = () => {
    clearTimeout(timer);
    try { config.reportBounds = { ...reportBounds(popup.getBounds()), mini: config.miniReport }; save(); } catch { /* Não impede fechar. */ }
  };
  const schedule = () => { clearTimeout(timer); timer = setTimeout(persist, 1000); };
  popup.on('move', schedule);
  popup.on('resize', schedule);
  popup.on('close', persist);
  popup.on('closed', () => {
    clearTimeout(timer);
    if (reportWindow !== popup) return; // Uma troca de modo já criou a janela substituta.
    reportWindow = null;
    if (!closing) { updateMetrics(); publish(); }
  });
  popup.loadFile(reportPath);
  updateMetrics(); publish();
}
function changeMiniReport(value) {
  if (gate.locked || closing) return;
  if (config.miniReport === value) { if (!reportWindow) openReport(); return; }
  const previous = config.miniReport, previousBounds = config.reportBounds;
  if (reportWindow) config.reportBounds = { ...reportBounds(reportWindow.getBounds()), mini: previous };
  config.miniReport = value;
  try { save(); } catch (error) { config.miniReport = previous; config.reportBounds = previousBounds; throw error; }
  reportWindow?.destroy(); // A moldura nativa não muda em uma BrowserWindow viva: a substituta nasce no outro modo.
  openReport();
}
function toggleReport() {
  if (gate.locked || closing) return;
  if (reportWindow) reportWindow.close();
  else openReport();
}
const { dueToday } = require('./objectives');
const { railAccounts } = require('./rail-accounts');
function publishRail(data) {
  if (gate.locked) return;
  if (closing || !railView || railView.webContents.isDestroyed()) return;
  const due = dueToday(data.objectives);
  railView.webContents.send('state', { appearance: config.appearance, ...config.rail, active: pages.rail[page],
    activity: activityBadge, objectives: due,
    accounts: railAccounts(data), compact: win.getContentSize()[0] < COMPACT_WIDTH });
}
function publishStatus() {
  if (gate.locked) return;
  if (closing || !statusView || statusView.webContents.isDestroyed()) return;
  statusView.webContents.send('state', { appearance: config.appearance, total: usage?.total, count: accounts.filter(a => a.view).length,
    version: app.getVersion(), reportOpen: Boolean(reportWindow) });
}
const autoHuntStatus = [];
const huntExecutor = createExecutor({
  read: huntSample,
  paused: (id, reason) => diagnostics.pause(id, reason),
  persist(i, attempts) { config.huntAttempts[i] = attempts; save(); },
  // note encaminha lembretes ao celular; esta atividade é exclusivamente local.
  note: (i, text) => monitor.localNote(i, 'reminders', 'Auto-hunt: ' + text)
});
const huntMotor = huntV2.criar({
  diagnose: (...args) => diagnostics.hunt(...args),
  rows:config.huntV2, read:huntSample, executor:huntExecutor, save,
  alert:(id,text)=>monitor.alert(id,'reminders',text)
});
function huntSample(i) {
  const held = mobileHolds.paused(i);
  // `enabled` é a preferência local; a pausa do celular vai à parte em
  // `suspended` para não ser confundida com o desligamento que reconhece falha.
  const enabled = !!config.autoHunt[i], account = accounts[i], pref = config.schedules[i];
  const wc = account?.view?.webContents;
  const v2 = config.huntV2[i].pref;
  const active = (enabled || v2.sugerirHunt) && !held && !closing && config.enabled[i] && i < config.accountCount &&
    !!wc && !wc.isDestroyed() && !changingAccounts.has(i);
  const sample = active ? gameStates.get(i)?.autoHuntSnapshot() : null;
  return {
    ...sample, enabled, suspended: held, active, wc, base:config.url, attempts:config.huntAttempts[i],
    switchEnabled:enabled && !held && v2.sugerirHunt && v2.modo === 'trocar' && config.hunt.enabled[i] && hunt.loaded(i),
    document:account?.huntDocument, locked:gate.locked,
    expanded: selected === i, inSchedule: !pref.enabled || schedule.inside(pref, new Date()),
    towerPending: active && (torreSwap.busy(i) || torreAuto.busy(i) || choiceRunner.blocked(i) ||
      torreAuto.dayState(i) === 'andamento' ||
      (config.torreAuto.enabled[i] && ['livre','desconhecida'].includes(torreAuto.dayState(i)))),
    busy: active && (account.refreshing || recovery[i] || account.health.state().problem ||
      (!huntExecutor.busy(i) && (torreAuto.occupied() || wc.isLoadingMainFrame())) ||
      passe.summary().busy || ultra.summary().busy || sniper.state().busy || hunt.state().busy ||
      sniper.cockpitOpen(i) || account.votePopups.isOpen())
  };
}
function observeAutoHunt(i, manual = false) {
  if (manual || gate.locked) huntMotor.interromper(i);
  if (!config.autoHunt[i] && autoHuntStatus[i]?.enabled === false) return;
  autoHuntStatus[i] = huntExecutor.observe(i,manual);
}
function publish() {
  if (gate.locked) return;
  const next = accounts.map((a, id) => a.view && id < config.accountCount ? recoveryOf(a.health?.state(), monitor.problemOf(id), recovery[id], Date.now()) : null);
  const changed = next.some((r, i) => Boolean(r) !== Boolean(recovery[i])) || next.length !== recovery.length;
  recovery = next;
  accounts.forEach((_, i) => observeAutoHunt(i));
  if (changed && !closing) layout();
  publishReport();
  publishCards();
  if (uiView && !uiView.webContents.isDestroyed() && !closing) {
    const data = state();
    uiView.webContents.send('state', data);
    publishRail(data);
    publishStatus();
  }
  if (toggleView && !toggleView.webContents.isDestroyed() && !closing) toggleView.webContents.send('state', { appearance: config.appearance, headerHidden });
  if (!closing && gridShortcutView && !gridShortcutView.webContents.isDestroyed()) gridShortcutView.webContents.send('state', { appearance: config.appearance });
}
function ensureCards() {
  if (cardsViews.length) return;
  // Uma view por quadrante evita que uma superfície transparente bloqueie cliques no jogo em foco.
  cardsViews = Array.from({ length: 4 }, () => {
    const view = new WebContentsView({ webPreferences: {
      preload: path.join(__dirname, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true
    } });
    view.setVisible(false);
    win.contentView.addChildView(view);
    view.webContents.on('will-navigate', event => event.preventDefault());
    view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    view.webContents.on('did-finish-load', publishCards);
    installReloadKeys(view.webContents);
    view.webContents.loadFile(cardsPath);
    return view;
  });
  // Mantém as Configurações e os botões acima dos cartões recém-criados.
  for (const view of [railView, statusView, uiView, toggleView, gridShortcutView]) {
    if (!view) continue;
    win.contentView.removeChildView(view); win.contentView.addChildView(view);
  }
}
function destroyCards() {
  cardsViews.forEach(view => {
    if (win && !win.isDestroyed()) win.contentView.removeChildView(view);
    if (!view.webContents.isDestroyed()) view.webContents.close();
  });
  cardsViews = [];
}
function layout() {
  if (!win || win.isDestroyed()) return;
  if (lockView) lockView.setVisible(gate.locked);
  if (gate.locked) {
    for (const view of win.contentView.children) if (view !== lockView) view.setVisible(false);
    const [width,height] = win.getContentSize();
    lockView?.setBounds({ x:0, y:0, width, height });
    return;
  }
  toggleView?.setVisible(true);
  if (recovery.some(Boolean) || config.lightMode || (selected !== null && !headerHidden)) ensureCards();
  else if (cardsViews.length) destroyCards();
  const [width, height] = win.getContentSize();
  // As contas sempre começam abaixo da barra: as Configurações abrem por cima delas, sem redimensionar o jogo.
  const { rail, status, content, ui, overlay } = frame({ width, height, headerHidden, settingsOpen: setupOpen || commandOverlay || page !== 'contas' || accountMenu !== null, ...config.rail });
  for (const [view, bounds] of [[railView, rail], [statusView, status]]) {
    if (!view) continue;
    view.setVisible(Boolean(bounds));
    if (bounds) view.setBounds(bounds);
  }
  if (uiView) {
    uiView.setVisible(Boolean(ui));
    if (ui) uiView.setBounds(ui);
    // Aberta, a view fica transparente fora do painel e o jogo continua aparecendo em volta.
    if (uiTransparent !== overlay) { uiTransparent = overlay; uiView.setBackgroundColor(overlay ? '#00000000' : '#101722'); }
  }
  if (toggleView) toggleView.setBounds({ x: width - 36, y: 7, width: 30, height: 28 });
  if (gridShortcutView) {
    gridShortcutView.setBounds({ x: 0, y: 0, width: 36, height: 36 });
    gridShortcutView.setVisible(headerHidden && selected !== null);
  }
  const slot = { left: content.x, top: content.y, width: content.width, height: content.height };
  const order = visibleOrder();
  const plan = lightPlan();
  if (config.lightMode && selected === null) lastActiveAccount = plan.focus;
  const hideGames = hiddenEconomy.shouldHide(config.hiddenEconomy, win);
  cardsViews.forEach(view => view.setVisible(false));
  accounts.forEach(({ view }, id) => {
    const i = order.indexOf(id); // posição na grade
    if (!view) return;
    if (view.webContents.getBackgroundThrottling() !== config.economy) view.webContents.setBackgroundThrottling(config.economy);
    const zoom = currentZoom()[id];
    if (view.webContents.getZoomFactor() !== zoom) view.webContents.setZoomFactor(zoom);
    const card = selected === null && (recovery[id] || plan.cards.includes(id));
    const visible = (selected === null && !card && plan.draw.includes(id)) || selected === id;
    hiddenEconomy.apply(view, visible, hideGames);
    if (card) {
      const target = cardsViews[id];
      target.setBounds(slotRect({ mode: config.viewMode, count: config.accountCount === 3 ? 3 : 4, index: i, ...slot }));
      target.setVisible(true);
    }
    if (!visible) return; // Ocultar não fecha nem recria a página.
    if (selected !== null) {
      if (headerHidden) view.setBounds(content);
      else {
        const { game, column } = focusRects(content, config.focusColumn.collapsed);
        view.setBounds(game); cardsViews[id].setBounds(column); cardsViews[id].setVisible(true);
      }
      return;
    }
    view.setBounds(slotRect({ mode: config.viewMode, count: config.accountCount === 3 ? 3 : 4, index: i, ...slot }));
  });
}
function loadAccount(account) {
  if (!account.view) return;
  account.view.webContents.loadURL(gameStart(config)).catch(() => {
    account.status = 'Falha ao carregar. Use ↻ para tentar novamente.';
    publish();
  });
}
// As extensões precisam estar na sessão antes de o jogo carregar; uma falha não impede o jogo de abrir.
async function startAccount(account, i) {
  if (!account?.view) return;
  const results = await Promise.allSettled([sniper.attach(i), hunt.attach(i)]);
  const failed = results.map((r, n) => r.status === 'rejected' ? `${n ? '/hunt' : 'Rotom Sniper'}: ${r.reason?.message ?? r.reason}` : null).filter(Boolean);
  if (failed.length) account.linkStatus = failed.join(' · ');
  if (closing || accounts[i] !== account || !account.view || account.view.webContents.isDestroyed()) return;
  loadAccount(account);
}
function isWebURL(url) {
  try { webURL(url); return true; } catch { return false; }
}

async function openAccountLink(id, url) {
  if (gate.locked) return;
  const account = accounts[id];
  if (!account?.view || closing) return;
  try {
    webURL(url);
    if (id > 0 && isVoteURL(url, config.estritoSites)) { account.votePopups.open(url); return; }
    if (config.estritoSites && !accountURL(url) && config.browsers[id] === 'internal') {
      account.linkStatus = 'Link bloqueado pelo modo estrito de sites.';
      appLog.warn('sites', account.linkStatus);
      publish();
      return;
    }
    if (config.browsers[id] === 'internal') await account.view.webContents.loadURL(url);
    else await openBrowserLink(url, config.browsers[id], { browsers, openExternal: shell.openExternal });
    account.linkStatus = config.browsers[id] === 'internal' ? '' : 'Link enviado ao navegador';
  } catch (error) { account.linkStatus = error.message; }
  publish();
}

function createAccount(i) {
    const view = new WebContentsView({ webPreferences: {
      disableDialogs:true,
      partition: partitionOf(i),
      nodeIntegration: false, contextIsolation: true, sandbox: true, spellcheck: false,
      backgroundThrottling: config.economy
    } });
    const account = { view, status: 'Carregando…', linkStatus: '' };
    const number = 'Conta ' + String(i + 1).padStart(2, '0'); // No registro de erros a conta aparece pelo número, nunca pelo nome.
    const wc = view.webContents;
    account.health = createHealth({ options: () => config, online: () => net.isOnline(),
      reload: () => { if (!closing && accounts[i] === account) refreshAccount(i, false, true); },
      // "Não incomodar": em vez da notificação, o aviso fica na Atividade, marcado como silenciado (o alerta da saúde só sai no Windows).
      notify: message => {
        if (accounts[i] !== account) return;
        if (quietHolds(i, 'quedas', config.alerts !== false && config.accountAlerts.windows[i] !== false, false) || mobileHolds.muted(i)) monitor.held(i, 'quedas', '⚠️ ' + message);
        else showNotification(config.names[i] + ' precisa de atenção', message, i, true);
      },
      log: (kind, text, detail) => appLog[kind === 'falha' ? 'error' : 'info']('conta', number + (kind === 'falha' ? ': ' + text + (detail ? ' (' + detail + ')' : '') : ' voltou: ' + text)),
      changed: publish });
    // Vigia do jogo: ligado antes de a página carregar, para ler o "welcome" do servidor desde o início.
    gameStates.delete(i);
    monitor.attach(i, wc);
    const interruptHunt = (_, input) => {
      if (accounts[i] === account && ['mouseDown', 'keyDown', 'rawKeyDown'].includes(input.type)) observeAutoHunt(i, true);
    };
    wc.on('before-mouse-event', interruptHunt);
    wc.on('before-input-event', interruptHunt);
    wc.on('unresponsive', () => account.health.fail('Página sem responder'));
    wc.on('responsive', () => { if (account.health.state().message === 'Página sem responder') account.health.loaded(); });
    watchGoogleLogin(i, wc);
    account.votePopups = createVotePopups({ parent: win, session: wc.session, accountId: i, watchGoogleLogin,
      strict: () => config.estritoSites, blocked: () => appLog.warn('sites', 'Modo estrito: link bloqueado na votação.') });
    wc.on('did-create-window', account.votePopups.register);
    wc.setAudioMuted(gate.locked || config.muted[i]);
    installReloadKeys(wc, i);
    blockAccountDownloads(wc.session);
    wc.on('focus', () => { lastActiveAccount = i; if (config.lightMode) { layout(); publish(); } });
    wc.on('will-prevent-unload', event => {
      if (closing || account.reloadUntil > Date.now()) { event.preventDefault(); return; }
      // Um diálogo síncrono bloquearia o timer de inatividade: com proteção,
      // fique na página em vez de exibir uma pergunta nativa com a conta.
      if (gate.state().enabled) return;
      const answer = dialog.showMessageBoxSync(win, {
        type: 'question', title: `Conta ${i + 1}`,
        message: 'O jogo pediu confirmação para recarregar ou sair desta página.',
        detail: 'Continuar pode descartar alterações ainda não salvas pelo jogo.',
        buttons: ['Continuar', 'Ficar na página'], defaultId: 1, cancelId: 1
      });
      if (answer === 0) event.preventDefault();
    });
    installAccountPermissions(wc);
    guardAccount(wc, {
      locked: () => gate.locked, strict: () => config.estritoSites,
      external: () => config.browsers[i] !== 'internal',
      vote: url => i > 0 && isVoteURL(url, config.estritoSites),
      openVote: url => account.votePopups.open(url),
      voteResponse: () => account.votePopups.response(),
      openLink: url => void openAccountLink(i, url)
    });
    wc.on('context-menu', (_event, params) => {
      if (gate.locked) return;
      const items = [
        { label: 'Recarregar esta conta (F5)', click: () => refreshAccount(i) },
        { label: 'Buscar versão nova sem cache (Ctrl+F5)', click: () => refreshAccount(i, true) }
      ];
      if (isWebURL(params.linkURL)) items.push({ type: 'separator' }, {
        label: 'Abrir link conforme Configurações', click: () => void openAccountLink(i, params.linkURL)
      });
      const menu = activeMenu = Menu.buildFromTemplate(items);
      menu.popup({ window: win, callback: () => { if (activeMenu === menu) activeMenu = null; } });
    });
    wc.on('did-start-loading', () => { account.loadFailed = false; account.status = 'Carregando…'; publish(); });
    let probeGeneration = 0, probeStarted = false;
    wc.on('did-start-navigation', (_event, details, inPlace, mainFrame) => {
      if ((typeof details === 'object' ? details.isMainFrame : mainFrame) !== false) {
        choiceRunner.forget(i);
        if (!(typeof details === 'object' ? details.isInPlace ?? details.isSameDocument : inPlace)) {
          account.mobileNavigating = true;
          account.previousConnection = gameStates.get(i)?.connectionId();
        }
      }
    });
    wc.on('did-stop-loading', () => huntExecutor.stopped(wc));
    wc.on('did-navigate', () => { account.mobileNavigating = false; huntExecutor.committed(wc, account.huntDocument = Symbol()); });
    wc.on('did-navigate', () => { probeGeneration++; choiceRunner.forget(i); });
    account.choiceProbe = () => {
      // Diagnóstico opt-in: POKEIDLE_TORRE_SONDA=1..4 ativa somente a conta indicada.
      const generation = ++probeGeneration;
      if (probeStarted && !wc.isDestroyed()) void wc.executeJavaScriptInIsolatedWorld(1, [{ code: 'globalThis.stopTowerProbe?.()' }]).catch(() => {});
      probeStarted = false;
      if (config.torreEscolha[i] || process.env.POKEIDLE_TORRE_SONDA === String(i + 1)) {
        probeStarted = true;
        void probePanels({
          current: () => generation === probeGeneration && !closing && accounts[i] === account && !wc.isDestroyed(),
          read: code => wc.executeJavaScriptInIsolatedWorld(1, [{ code }]),
          fields: () => gameStates.get(i)?.choiceFields(),
          log: (origem, texto) => {
            if (config.torreEscolha[i]) choiceRunner.panel(i, gameStates.get(i), huntExecutor.busy(i));
            monitor.localNote(i, origem, texto);
          }
        }).catch(() => {});
      }
    };
    wc.on('did-finish-load', () => {
      account.choiceProbe();
      if (!wc.getURL() || account.loadFailed) return;
      account.reloadUntil = 0;
      account.health.loaded(); ultra.pageLoaded(i); monitor.pageLoaded(i, wc);
      wc.setZoomFactor(currentZoom()[i]); account.status = 'Pronta'; publish();
    });
    wc.on('did-navigate', (_event, _url, status) => { if (status >= 400) { account.loadFailed = true; account.health.fail('Servidor respondeu HTTP ' + status, status >= 500); } });
    wc.on('did-fail-load', (_event, code, description, _url, isMainFrame) => {
      if (isMainFrame && code !== -3) { account.loadFailed = true; account.status = `Erro: ${description}`; account.health.fail(account.status, code > -200, 'código ' + code); publish(); }
    });
    wc.on('render-process-gone', (_event, details) => { if (closing) return; account.health.fail('Página interrompida', true, gone(details)); account.status = 'Página interrompida. Use ↻.'; publish(); });
    if (hiddenEconomy.shouldHide(config.hiddenEconomy, win)) view.setVisible(false);
    win.contentView.addChildView(view);
    return account;
}
const changingAccounts = new Set();
const scheduleUntil = [0,0,0,0];
function scheduledDecision(id) {
  const acct = accounts[id], pref = config.schedules[id];
  if (!acct || !config.enabled[id] || id >= config.accountCount || closing || gate.locked ||
      (!pref.enabled && acct.view)) return null;
  const date = new Date(), mono = performance.now();
  const busy = acct.view && (!monitor.safeToHibernate(id) || inProtectedPlace(monitor.accountState(id)) ||
    torreAuto.busy(id) || choiceRunner.blocked(id) || passe.summary().busy || ultra.summary().busy ||
    sniper.state().busy || hunt.state().busy || sniper.cockpitOpen(id) || acct.votePopups.isOpen());
  return schedule.decision({pref,date,mono,until:scheduleUntil[id],locked:gate.locked,manual:config.enabled[id],awake:!!acct.view,busy});
}
// Uma página suspensa ou travada não deve prender a trava que protege a escolha manual.
async function boundedScheduleRead(task) {
  let timer;
  try { return await Promise.race([task, new Promise((_,reject) => {
    timer = setTimeout(() => reject(Error('Conta sem resposta.')),5000);
  })]); } finally { clearTimeout(timer); }
}
async function applySchedule(id) {
  if (changingAccounts.has(id)) return;
  try {
    const next = scheduledDecision(id);
    if (!next) return;
    if (next.action === 'defer') { scheduleUntil[id] = next.until; return; }
    await setAccountEnabled(id,next.action === 'wake',config.accountCount,true);
  } catch {
    scheduleUntil[id] = performance.now()+300000;
    appLog.error('agenda', `Conta ${id+1}: falha ao aplicar horário.`);
  }
}
async function setAccountEnabled(id, enabled, accountCount = config.accountCount, automatic = false) {
  if (changingAccounts.has(id)) throw new Error('Aguarde a alteração desta conta.');
  changingAccounts.add(id);
  try {
  const old = accounts[id];
  if (!automatic && config.enabled[id] === enabled && accountCount === config.accountCount) return;
  if (!enabled && old.view) {
    const flush = old.view.webContents.session.cookies.flushStore();
    await (automatic ? boundedScheduleRead(flush) : flush);
  }
  if (closing || !win || win.isDestroyed()) return;
  if (automatic) {
    // A gravação dos cookies pode demorar: conferir de novo antes de fechar a view.
    if (!enabled) {
      // Verificação fresca da interface do jogo; a leitura não abre nem fecha nada.
      const clear = await boundedScheduleRead(old.view.webContents.executeJavaScript(
        "Boolean(document.querySelector('#app:not(.hidden)')) && !document.querySelector('#modal:not(.hidden), #sessao-tomada:not(.hidden), #alerta-conta:not(.hidden), dialog[open]')", false));
      if (clear !== true) { scheduleUntil[id] = performance.now()+900000; return; }
    }
    const fresh = scheduledDecision(id);
    if (fresh?.action !== (enabled ? 'wake' : 'sleep')) {
      if (fresh?.action === 'defer') scheduleUntil[id] = fresh.until;
      return;
    }
    scheduleUntil[id] = fresh.until;
  } else {
    const previous = config.enabled[id], previousCount = config.accountCount;
    config.enabled[id] = enabled; config.accountCount = accountCount;
    try { save(); } catch (error) { config.enabled[id] = previous; config.accountCount = previousCount; throw error; }
    if (enabled && config.schedules[id].enabled && !schedule.inside(config.schedules[id],new Date())) enabled = false;
  }
  if (Boolean(old.view) === enabled) { layout(); updateMetrics(); return; }
  if (enabled) {
    accounts[id] = createAccount(id);
    // A barra (com as Configurações) e os botões flutuantes devem continuar acima das páginas recém-criadas.
    for (const view of [...cardsViews, railView, statusView, uiView, toggleView, gridShortcutView]) { win.contentView.removeChildView(view); win.contentView.addChildView(view); }
    void startAccount(accounts[id], id);
  } else {
    old.health.stop(); sniper.closeCockpit(id); ultra.forget(id); passe.forget(id); monitor.forget(id); torreSwap.forget(id); choiceRunner.forget(id); torreAuto.forget(id);
    old.votePopups.close(); win.contentView.removeChildView(old.view);
    old.view.webContents.close();
    accounts[id] = { view: null, status: 'Desativada', linkStatus: '' };
    if (selected === id) selected = null;
  }
  if (automatic) appLog.info('agenda', `Conta ${id+1}: ${enabled ? 'reativada' : 'hibernada'}.`);
  layout(); updateMetrics(); publish();
  } finally { changingAccounts.delete(id); }
}
// Posição salva só vale se ainda cair numa tela conectada (um monitor pode ter sido desligado).
function savedBounds() {
  const bounds = config.window?.bounds;
  if (!bounds) return {};
  const visible = screen.getAllDisplays().some(({ workArea: a }) =>
    bounds.x < a.x + a.width - 100 && bounds.x + bounds.width > a.x + 100 && bounds.y < a.y + a.height - 50 && bounds.y + bounds.height > a.y);
  return visible ? bounds : { width: bounds.width, height: bounds.height };
}
function saveWindowState() {
  if (!win || win.isDestroyed()) return;
  try {
    const bounds = win.getNormalBounds();
    config.window = { bounds: { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }, maximized: win.isMaximized() };
    save();
  } catch { /* Na próxima abertura a janela usa o tamanho padrão. */ }
}
// Prazo e rodadas para gravar as sessões ao sair: passado o prazo, o fechamento segue (nunca fica preso aqui).
const FLUSH_ATTEMPTS = 2, FLUSH_TIMEOUT_MS = 10000;
function sessionFlushes() { return accounts.filter(a => a.view).map(a => () => a.view.webContents.session.cookies.flushStore()); }
// Fechamento comum: grava as sessões com uma segunda rodada; se alguma conta continuar sem gravar, desarma a
// instalação automática desta saída — melhor não atualizar do que fechar e pedir login de novo sem avisar.
// O resultado individual é registrado sem dado de sessão (só contagens) e a janela fecha de todo jeito.
async function flushSessionsOnClose() {
  const result = await flushWithLimit({ stores: sessionFlushes(), attempts: FLUSH_ATTEMPTS, timeoutMs: FLUSH_TIMEOUT_MS });
  if (result.failed) {
    appLog.error('sessoes', 'Não foi possível gravar as sessões de ' + result.failed + ' conta(s) ao fechar, nem na segunda rodada.');
    updates?.disarmInstall('Versão pronta, mas não instala ao fechar nesta saída: as sessões não puderam ser gravadas antes. Verifique atualizações de novo quando abrir.');
  } else if (result.tried > 1) appLog.warn('sessoes', 'As sessões só gravaram na segunda rodada.');
  try { if (win && !win.isDestroyed()) win.destroy(); } catch { /* A janela já tinha sido destruída. */ }
}
// Fechamento comum da janela, numa sessão só: uma segunda chamada (clicar ✕ de novo, encerrar pelo Windows,
// sair pelo menu da bandeja) não pode fechar por cima da gravação das sessões — com a versão pronta e a
// instalação ainda armada, o app sairia na hora e o instalador rodaria sem esperar o resultado. A janela é
// destruída uma única vez, pelo fim da gravação (flushSessionsOnClose). A exceção é a saída assumida pelo
// instalador (quittingForInstall), que deixa o fechamento passar: o instalador já tomou conta dela.
function commonClose(event) {
  if (trayControl.onWindowClose(event) === 'hidden') return;
  if (closing) {
    if (!quittingForInstall) event.preventDefault();
    return;
  }
  event.preventDefault();
  saveWindowState();
  closing = true;
  livesApp.stop(); mobile.stop(); closeTwitch();
  reportWindow?.close();
  clearInterval(networkTimer); clearInterval(ultraTimer); clearInterval(dailyTimer); accounts.forEach(a => a.health?.stop());
  monitor.stopAll(); sniper.closeAll(); applyKeepAwake(); void kickBridge.stop();
  // Cookies pendentes vão para o disco com prazo e uma segunda rodada; se alguma sessão não gravar, a
  // instalação automática desta saída é desarmada (flushSessionsOnClose). O fechamento nunca fica preso aqui.
  void flushSessionsOnClose();
}
// Redefinição explícita das preferências: só aparece quando a leitura falhou na abertura, e nunca substitui nada
// sem confirmação. "Deixar como está" é o padrão (Enter não escolhe começar de novo). O objeto no lugar precisa
// ser um arquivo regular (lstat: link não conta); os bytes do original são copiados para uma cópia NOVA,
// exclusiva e 0600, conferida em seguida. O original NÃO sai do lugar antes da troca: os padrões são escritos
// num temporário exclusivo (pelo descritor) e só então o rename atômico substitui o destino. Se a cópia ou a
// troca falhar, o original continua onde estava, a cópia/temporário criados aqui saem e as gravações seguem
// suspensas — um início seguinte não pode virar "primeira execução" achando que deu certo.
// Os logins das contas ficam na pasta de dados do app e não são tocados.
async function offerPreferencesReset() {
  try {
    const answer = await dialog.showMessageBox(win, { type: 'warning', title: 'Preferências do PokeIdle Multi',
      message: 'As preferências não puderam ser lidas. O app está sem gravar mudanças, para não substituir o arquivo.',
      detail: 'Começar com os padrões guarda o arquivo atual numa cópia ao lado e recria as preferências do zero; os logins das contas não são tocados. Você também pode fechar o app e recuperar o arquivo por conta própria.',
      buttons: ['Começar com os padrões', 'Deixar como está'], defaultId: 1, cancelId: 1 });
    if (answer.response !== 0) { appLog.info('preferencias', 'Começar com os padrões não foi confirmado; as gravações continuam suspensas.'); return; }
    // lstat (não segue links): exige que o próprio caminho seja um arquivo regular; pasta, link ou outro objeto não passa.
    try { if (!fs.lstatSync(configPath).isFile()) throw Error('o objeto no lugar das preferências não é um arquivo regular'); }
    catch (error) { appLog.error('preferencias', 'Redefinição recusada: não dá para guardar o objeto do lugar como cópia (' + describe(error) + '). Nada mudou.'); return; }
    // Nome da cópia validado ANTES de juntar o caminho (copyName devolve null quando esgota); o motivo vai ao registro.
    const copyName = prefsGuard.copyName();
    if (!copyName) { appLog.error('preferencias', 'Redefinição recusada: nenhum nome de cópia livre para guardar o arquivo atual. Nada mudou.'); return; }
    const copy = path.join(prefsFolder, copyName);
    // Preserva os bytes numa cópia nova, exclusiva e 0600 (não herda o modo do original) e confirma que ela confere.
    // O original continua no lugar; se não der para preservar, não prossegue. Só a abertura exclusiva desta
    // tentativa prova que a cópia é nossa: erro antes dela (ler o original, nome ocupado, EIO) não apaga nada.
    let created = false;
    try {
      const raw = fs.readFileSync(configPath);
      writeExclusive(copy, raw);
      created = true;
      if (!fs.readFileSync(copy).equals(raw)) throw Error('a cópia não confere com o original');
    } catch (error) {
      if (created) { try { fs.rmSync(copy, { force: true }); } catch { /* fica para a próxima limpeza */ } }
      appLog.error('preferencias', 'Não foi possível preservar o arquivo atual antes de redefinir (' + describe(error) + '). Nada mudou.');
      return;
    }
    // Padrões preparados em temporário exclusivo e escritos pelo descritor; o rename final troca o destino de uma
    // vez. Falhando, o temporário e a cópia criados aqui saem (a cópia foi criada e conferida nesta tentativa); o
    // original anterior continua no lugar.
    try { writeAtomic(configPath, preferenceText(factoryConfig)); }
    catch (error) {
      if (created) { try { fs.rmSync(copy, { force: true }); } catch { /* idem */ } }
      prefsGuard.suspend(); // continua sem gravar; o original anterior segue no lugar
      appLog.error('preferencias', 'O arquivo novo com os padrões não pôde assumir o lugar (' + describe(error) + '). O original continua no lugar; as gravações seguem suspensas.');
      return;
    }
    resetConfigToFactory();
    prefsGuard.resume();
    appLog.info('preferencias', 'Preferências recriadas com os valores padrão; gravações liberadas.');
  } catch { /* A janela fechou antes da resposta: segue suspenso. */ }
}
// Volta a memória para os padrões de fábrica, de verdade: a meia carga aplicada antes da suspensão sai
// (mantendo a identidade do objeto, que a interface e o controlador do celular guardam por referência).
function resetConfigToFactory() {
  const fresh = structuredClone(factoryConfig);
  for (const key of Object.keys(config)) delete config[key];
  Object.assign(config, fresh);
}
function createWindow(startHidden) {
  closing = false;
  win = new BrowserWindow({ show: !startHidden, width: 1360, height: 900, ...savedBounds(), minWidth: 620, minHeight: 480,
    title: 'PokeIdle Multi', backgroundColor: '#101722',
    webPreferences: { preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false, contextIsolation: true, sandbox: true, spellcheck: false } });
  if (config.window?.maximized) {
    if (startHidden) win.once('show', () => win.maximize());
    else win.maximize();
  }
  Menu.setApplicationMenu(null);
  accounts = Array.from({ length: 4 }, (_, i) => config.enabled[i] && (!config.schedules[i].enabled || schedule.inside(config.schedules[i], new Date())) ? createAccount(i) : { view: null, status: 'Desativada', linkStatus: '' });
  win.webContents.on('will-navigate', event => event.preventDefault());
  installReloadKeys(win.webContents);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // A interface fica numa view acima das contas: assim o painel de Configurações desce por cima das telas.
  function chromeView(name) {
    const view = new WebContentsView({ webPreferences: {
      preload: path.join(__dirname, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true
    } });
    win.contentView.addChildView(view);
    view.webContents.on('will-navigate', event => event.preventDefault());
    view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    installReloadKeys(view.webContents);
    view.webContents.on('did-finish-load', publish);
    view.webContents.loadFile(path.join(__dirname, name + '.html'));
    return view;
  }
  railView = chromeView('rail');
  statusView = chromeView('status');
  uiView = new WebContentsView({ webPreferences: {
    preload: path.join(__dirname, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true, spellcheck: false
  } });
  uiTransparent = null;
  win.contentView.addChildView(uiView);
  uiView.webContents.on('will-navigate', event => event.preventDefault());
  installReloadKeys(uiView.webContents);
  uiView.webContents.on('did-start-loading', () => { capturingShortcut = false; });
  uiView.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  uiView.webContents.loadFile(uiPath);
  // Uma view pequena fica acima das páginas nativas, inclusive com o cabeçalho oculto.
  toggleView = new WebContentsView({ webPreferences: {
    preload: path.join(__dirname, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true
  } });
  win.contentView.addChildView(toggleView);
  toggleView.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  installReloadKeys(toggleView.webContents);
  toggleView.webContents.on('will-navigate', event => event.preventDefault());
  toggleView.webContents.loadFile(togglePath);
  gridShortcutView = new WebContentsView({ webPreferences: {
    preload: path.join(__dirname, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true
  } });
  gridShortcutView.setBackgroundColor('#00000000');
  win.contentView.addChildView(gridShortcutView);
  gridShortcutView.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  gridShortcutView.webContents.on('will-navigate', event => event.preventDefault());
  installReloadKeys(gridShortcutView.webContents);
  gridShortcutView.webContents.on('did-finish-load', publish);
  gridShortcutView.webContents.loadFile(gridShortcutPath);
  lockView = chromeView('unlock');
  layout();
  if (gate.locked) lockView.webContents.focus();
  accounts.forEach((account, i) => void startAccount(account, i));
  applyKeepAwake();
  networkTimer = setInterval(() => { accounts.forEach((_,i) => void applySchedule(i)); if (!closing && !net.isOnline()) accounts.forEach(a => a.health?.fail('Rede indisponível no Windows')); }, 15000);
  networkTimer.unref();
  // Estado do ULTRA de cada conta (a pessoa também pode ligar ou sair pelo próprio jogo) e prêmio do Passe disponível.
  ultraTimer = setInterval(() => { if (!closing && win && !win.isMinimized()) void ultra.refreshAll(); }, 20000);
  // Passe e Torre diária continuam com o app minimizado (pegar sozinho e lembretes).
  dailyTimer = setInterval(() => { if (!closing) { void summaries().catch(()=>appLog.warn('resumo','Falha no acumulado.')); void passe.refreshAll(); void torreAuto.tick(); if (!gate.locked) kickWatch.tick(); objectiveAlerts.tick(); } }, 20000);
  ultraTimer.unref();
  let compactRail = win.getContentSize()[0] < COMPACT_WIDTH;
  win.on('resize', () => {
    layout();
    const compact = win.getContentSize()[0] < COMPACT_WIDTH;
    if (compact !== compactRail) { compactRail = compact; publishRail(state()); }
  });
  updateMetrics();
  for (const name of ['minimize', 'restore', 'show', 'hide']) win.on(name, () => { layout(); updateMetrics(); publish(); });
  win.on('close', commonClose);
  win.on('closed', () => {
    trayControl.destroy();
    // WebContentsView exige limpeza explícita quando a janela termina.
    clearInterval(metricsTimer); clearInterval(networkTimer); clearInterval(ultraTimer); clearInterval(dailyTimer);
    accounts.forEach(a => a.health?.stop());
    monitor.stopAll(); sniper.closeAll(); applyKeepAwake();
    accounts.filter(a => a.view).forEach(({ view, votePopups }) => { votePopups.close(); if (!view.webContents.isDestroyed()) view.webContents.close(); });
    if (uiView && !uiView.webContents.isDestroyed()) uiView.webContents.close();
    if (toggleView && !toggleView.webContents.isDestroyed()) toggleView.webContents.close();
    if (gridShortcutView && !gridShortcutView.webContents.isDestroyed()) gridShortcutView.webContents.close();
    for (const view of [lockView, railView, statusView]) if (view && !view.webContents.isDestroyed()) view.webContents.close();
    railView = statusView = null;
    destroyCards();
    gridShortcutView = null;
    toggleView = null;
    uiView = null;
    accounts = []; win = null;
  });
}

// "Reiniciar agora" fecha as contas por uns 30 segundos. Conta na arena do Boss, na Torre, no Místico ou no Safari
// perderia a tentativa: o app pergunta e pode esperar todas saírem desses lugares.
const BUSY_PLACES = ['arena', 'torre', 'mistico', 'safari'];
let restartTimer = null;
const inProtectedPlace = game => game && BUSY_PLACES.includes(game.place);
function busyAccounts() {
  return accounts.map((a, i) => {
    const game = a.view ? monitor.accountState(i) : null;
    return inProtectedPlace(game) ? `${config.names[i]} (${game.placeName})` : null;
  }).filter(Boolean);
}
function stopWaitingRestart() { clearInterval(restartTimer); restartTimer = null; }
async function installUpdate() {
  if (updates.getState().phase !== 'ready') return;
  const epoch = lockEpoch, target = updates.getState().nextVersion;
  const stillReady = () => !gate.locked && epoch === lockEpoch && updates.getState().phase === 'ready' && updates.getState().nextVersion === target;
  const busy = busyAccounts();
  if (busy.length) {
    const answer = await dialog.showMessageBox(win, { type: 'question', title: 'Atualizar o PokeIdle Multi',
      message: `${busy.join(', ')} ${busy.length > 1 ? 'estão' : 'está'} num lugar que não deve ser interrompido.`,
      detail: 'Reiniciar fecha todas as contas por uns 30 segundos. O app pode esperar e reiniciar sozinho assim que nenhuma conta estiver na arena do Boss, na Torre, no Místico ou no Safari.',
      buttons: ['Reiniciar quando der', 'Reiniciar agora', 'Cancelar'], defaultId: 0, cancelId: 2 });
    if (!stillReady() || answer.response === 2) return;
    if (answer.response === 0) {
      stopWaitingRestart();
      restartTimer = setInterval(() => {
        if (closing || !stillReady()) { stopWaitingRestart(); return; }
        if (!busyAccounts().length) { stopWaitingRestart(); void updates.action('install'); }
      }, 20000);
      restartTimer.unref();
      return;
    }
  }
  stopWaitingRestart();
  await updates.action('install');
}

if (!app.requestSingleInstanceLock()) {
  if (!app.isPackaged) console.error('PokeIdle Multi já está aberto com estes dados (o app instalado, por exemplo). Feche-o ou use "npm run start:dev" para um perfil separado.');
  appLog.warn('app', 'Outra cópia do PokeIdle Multi já está aberta com estes dados; esta cópia fecha.');
  app.quit();
}
else {
  // Restaurar só se estiver minimizada: restore() tiraria a janela do modo maximizado.
  app.on('second-instance', () => focusAccount(null));
  app.whenReady().then(() => {
    resumeShortcut();
    app.once('will-quit', visibilityShortcut.suspend);
    for (const event of ['suspend', 'lock-screen']) {
      require('electron').powerMonitor.on(event, () => {
        if (closing) return;
        // Mesmo com diálogo ainda aberto, a confirmação anterior não vale mais.
        if (config.mobileAccess.enabled && gate.lock()) enterLock();
        else mobile.stop();
      });
    }
    const configured = fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'));
    updates = createUpdates({
      updater: applicationUpdater, preference: config.updateChannel, enabled: app.isPackaged && configured, version: app.getVersion(),
      disabledReason: !app.isPackaged ? 'Disponível no aplicativo instalado. Você está no modo de desenvolvimento.' : 'Canal de atualizações ainda não configurado nesta versão.',
      notify: publish,
      onError: error => appLog.error('atualizacao', 'Falha na atualização: ' + describe(error)),
      announce: next => { appLog.info('atualizacao', 'Versão ' + next + ' baixada e pronta para instalar'); if (config.alerts && !silences(config.quietHours, [], new Date())) showNotification('PokeIdle Multi', `Versão ${next} baixada. Clique em "⬆ Atualizar" para reiniciar agora (uns 30 segundos).`); },
      prepareInstall: async () => {
        saveWindowState();
        // "⬆ Atualizar": as sessões gravam com prazo e uma segunda rodada; se alguma continuar sem gravar, a
        // instalação é abortada com o app ainda aberto, para não fechar perdendo login sem avisar.
        const sessions = await flushWithLimit({ stores: sessionFlushes(), attempts: FLUSH_ATTEMPTS, timeoutMs: FLUSH_TIMEOUT_MS });
        if (sessions.failed) { appLog.error('sessoes', 'Sessões de ' + sessions.failed + ' conta(s) sem gravar antes de reiniciar; a atualização não começou.'); throw Error('Não foi possível gravar as sessões de ' + sessions.failed + ' conta(s). A atualização não começou.'); }
      }
    });
    if (gate.locked) updates.setLocked(true);
    // Conferência da atualização anterior: a marca diz a versão esperada; o registro diz se ela chegou ou não.
    const expected = updateMarker.consume();
    if (expected && expected !== app.getVersion()) appLog.error('atualizacao', 'A atualização para a versão ' + expected + ' não terminou: o app continua na ' + app.getVersion() + '. Verifique atualizações de novo em Ajustes.');
    else if (expected) appLog.info('atualizacao', 'Atualização para a versão ' + expected + ' concluída.');
    releaseNotes.start(); // Primeira execução, ou versão sem novidades no arquivo: grava a versão atual, sem mostrar nada.
    // Permite ao instalador encerrar o app sem o fluxo normal de fechamento interceptar.
    // A versão esperada fica marcada para a conferência na abertura seguinte; o prazo da tela de instalação para aqui.
    require('electron').autoUpdater.on('before-quit-for-update', () => { quittingForInstall = true; closing = true; livesApp.stop(); mobile.stop(); closeTwitch(); updates?.markQuitting(); trayControl.markQuitting(); markUpdateAttempt(); });
    // Apenas a interface local recebe acesso a estes comandos.
    ipcMain.handle('command', async (event, command, value) => {
      const epoch = lockEpoch;
      const ensureActive = () => { if (gate.locked || epoch !== lockEpoch) throw Error('Aplicativo bloqueado.'); };
      if (gate.locked) {
        const trusted = !closing && lockView && event.sender === lockView.webContents &&
          event.senderFrame === event.sender.mainFrame && event.senderFrame.url === pathToFileURL(path.join(__dirname,'unlock.html')).href;
        if (!trusted || !allowed('lock', command, value, true)) throw Error('Aplicativo bloqueado.');
        if (command === 'state') return { locked: true };
        gate.unlock(value);
        resumeShortcut();
        updates?.setLocked(gate.locked);
        accounts.forEach((a,i) => a.view?.webContents.setAudioMuted(config.muted[i]));
        layout(); publish(); uiView.webContents.focus(); void applyKick();
        return null;
      }
      for (const [origin, view] of [['rail', railView], ['status', statusView]]) {
        if (!view || event.sender !== view.webContents) continue;
        if (closing || !win || event.senderFrame !== view.webContents.mainFrame ||
            event.senderFrame.url !== pathToFileURL(path.join(__dirname, origin + '.html')).href ||
            !allowed(origin, command, value)) throw new Error('Comando inválido');
        if (command === 'report-focus') {
          if (!visibleOrder().includes(value) || !accounts[value]?.view) throw new Error('Conta indisponível');
          focusAccount(value); return null;
        }
        if (command === 'report-toggle') toggleReport();
        else if (command === 'rail-collapse') {
          const previous = config.rail;
          config.rail = { collapsed: value };
          try { save(); } catch (error) { config.rail = previous; throw error; }
        } else if (command === 'close-panels') closeSettingsPanel();
        else {
          openSection(value);
          void monitor.probeAll();
        }
        layout();
        if (command === 'open-section') uiView.webContents.focus();
        publish();
        return null;
      }
      const fromReport = reportWindow && event.sender === reportWindow.webContents &&
        event.senderFrame === reportWindow.webContents.mainFrame && event.senderFrame.url === pathToFileURL(reportPath).href;
      if (fromReport) {
        if (command === 'report-open' && value === undefined) { focusAccount(null); return null; }
        if (command === 'report-mini') {
          // A paleta usa a mesma regra da interface principal; aqui a origem já foi autenticada como o relatório local.
          if (!allowed('ui', command, value)) throw new Error('Comando inválido');
          changeMiniReport(value); return null;
        }
        if (command !== 'report-focus' || !Number.isInteger(value) ||
            !visibleOrder().includes(value) || !accounts[value]?.view) throw new Error('Comando inválido');
        focusAccount(value);
        return null;
      }
      const senderCard = cardsViews.findIndex(view => event.sender === view.webContents &&
        event.senderFrame === view.webContents.mainFrame && event.senderFrame.url === pathToFileURL(cardsPath).href);
      if (senderCard !== -1) {
        if (page !== 'contas' || accountMenu !== null) throw new Error('Cartão inativo');
        if (selected === null && recovery[senderCard] && visibleOrder().includes(senderCard) && accounts[senderCard]?.view && allowed('recovery', command, value)) {
          if (command === 'recovery-refresh') refreshAccount(senderCard);
          else {
            const choice = config.browsers[senderCard];
            await openBrowserLink(config.url, choice === 'internal' ? 'default' : choice, { browsers, openExternal: url => shell.openExternal(url) });
          }
          return null;
        }
        if (senderCard === selected && !headerHidden && allowed('focus-column', command, value)) {
          if (command === 'focus-collapse') collapseFocus(value);
          else if (value !== selected && !config.focusColumn.collapsed && visibleOrder().includes(value) && accounts[value]?.view) { focusAccount(value); publish(); }
          else throw new Error('Conta inválida');
          return null;
        }
        if (command !== 'light-focus' || recovery[senderCard] || !lightPlan().cards.includes(senderCard) || senderCard !== value || !Number.isInteger(value) || !config.lightMode || selected !== null ||
            !visibleOrder().includes(value) || !accounts[value]?.view) throw new Error('Comando inválido');
        lastActiveAccount = value;
        layout(); accounts[value].view.webContents.focus(); publish();
        return null;
      }
      const fromGridShortcut = gridShortcutView && event.sender === gridShortcutView.webContents &&
        event.senderFrame === gridShortcutView.webContents.mainFrame && event.senderFrame.url === pathToFileURL(gridShortcutPath).href;
      if (fromGridShortcut) {
        if (command !== 'back-grid') throw new Error('Comando inválido');
        if (headerHidden && selected !== null) { selected = null; layout(); publish(); }
        return { selected };
      }
      const fromToggle = toggleView && event.sender === toggleView.webContents &&
        event.senderFrame === toggleView.webContents.mainFrame && event.senderFrame.url === pathToFileURL(togglePath).href;
      if (fromToggle) {
        // Ocultar a barra também fecha as Configurações, que ficam nela.
        if (command === 'toggle-header') { headerHidden = !headerHidden; if (headerHidden) { page = 'contas'; accountMenu = null; } layout(); updateMetrics(); publish(); }
        else if (command !== 'state') throw new Error('Comando inválido');
        return { appearance: config.appearance, headerHidden };
      }
      if (!win || !uiView || event.sender !== uiView.webContents ||
          event.senderFrame !== uiView.webContents.mainFrame ||
          event.senderFrame.url !== pathToFileURL(uiPath).href) throw new Error('Origem inválida');
      if (typeof command === 'string' && command.startsWith('mobile-')) {
        if (closing || !allowed('ui', command, value, gate.locked)) throw Error('Comando inválido.');
        const frame = event.senderFrame;
        const trusted = () => !closing && !!win && uiView?.webContents === event.sender &&
          !event.sender.isDestroyed() && event.sender.mainFrame === frame && frame.url === pathToFileURL(uiPath).href;
        const result = await mobile.command(command, value, trusted);
        ensureActive();
        if (!trusted()) throw Error('Origem inválida');
        if (command !== 'mobile-status' && command !== 'mobile-serve-check') publish();
        return result;
      }
      if (command === 'setup-open' || command === 'setup-finish') {
        if (!allowed('ui', command, value, gate.locked)) throw Error('Comando inválido');
        if (command === 'setup-finish' && !config.setupDone) {
          config.setupDone = true;
          try { save(); } catch (error) { config.setupDone = false; throw error; }
        }
        setupOpen = command === 'setup-open';
        layout(); publish(); return state();
      }
      if (['password-save','password-remove','password-now'].includes(command)) {
        if (!allowed('ui',command,value)) throw Error('Valor inválido');
        if (command === 'password-now') { if (gate.lock()) enterLock(); }
        else { gate.update(command === 'password-save' ? 'save' : 'remove', value); mobile.stop(); appLog.info('bloqueio', command === 'password-save' ? 'Proteção configurada' : 'Proteção removida'); publish(); }
        return gate.state();
      }
      if (['command-overlay','rail-collapse','focus-collapse','report-focus'].includes(command)) {
        if (!allowed('ui', command, value)) throw Error('Valor inválido');
        if (command === 'command-overlay') {
          commandOverlay = value;
          if (!value && shortcutOrigin) {
            if (!shortcutOrigin.isDestroyed()) shortcutOrigin.focus();
            shortcutOrigin = null;
          }
        }
        if (command === 'report-focus') {
          if (!visibleOrder().includes(value) || !accounts[value]?.view) throw Error('Conta indisponível');
          focusAccount(value);
        }
        if (command === 'focus-collapse') collapseFocus(value);
        if (command === 'rail-collapse') {
          const previous = config.rail;
          config.rail = { collapsed: value };
          try { save(); } catch (error) { config.rail = previous; throw error; }
        }
        layout(); publish(); return state();
      }
      if (command === 'account-menu') {
        if (!allowed('ui', command, value) || (value !== null && !visibleOrder().includes(value))) throw new Error('Conta inválida');
        accountMenu = value; page = 'contas'; layout(); publish(); return state();
      }
      if (command === 'refresh-active') {
        if (!allowed('ui', command, value)) throw new Error('Comando inválido');
        const id = selected ?? (accounts[lastActiveAccount]?.view ? lastActiveAccount : visibleOrder().find(i => accounts[i]?.view));
        if (accounts[id]?.view) refreshAccount(id, value);
        return state();
      }
      if (['set-palette', 'set-density', 'set-text', 'set-motion'].includes(command)) {
        if (!allowed('ui', command, value)) throw Error('Aparência inválida');
        setAppearance(config, command.slice(4), value, save); publish(); return state(); }
      if (command === 'open-section') {
        if (!allowed('rail', command, value)) throw new Error('Seção inválida');
        openSection(value); layout(); updateMetrics(); void monitor.probeAll(); publish(); return state();
      }
      if (command === 'rail-indicators') {
        if (!Number.isSafeInteger(value?.activity) || value.activity < 0) throw new Error('Valor inválido');
        activityBadge = value.activity;
        publishRail(state()); return null;
      }
      if (command === 'alert-rules') {
        if (!allowed('ui', command, value, gate.locked)) throw Error('Regras inválidas.');
        const old = config.alertRules; config.alertRules = value;
        try { save(); } catch (error) { config.alertRules = old; throw error; }
        for (let i=0;i<5;i++) if (JSON.stringify(old[i]) !== JSON.stringify(value[i])) ruleEngine.interrupt(undefined,i);
        publish(); return state();
      }
      if (command === 'period-options' || command === 'period-test') {
        if (!allowed('ui',command,value,gate.locked)) throw Error('Opções inválidas');
        if(command==='period-test') await summaries(true);
        else {const old=config.periodSummary; config.periodSummary=value; try {save();}catch(e){config.periodSummary=old;throw e;}}
        publish();return state();
      }
      if (command === 'rare-reset') {
        if (!allowed('ui', command, value)) throw Error('Comando inválido');
        rare.reset(); rareWriteFailed = false; publish(); return state();
      }
      if (LOG_COMMANDS.includes(command)) {
        // Registro de erros: a tela pede as linhas quando abre (o estado público não as carrega). Não aceita valor.
        if (!allowed('ui', command, value)) throw new Error('Comando inválido');
        if (command === 'log-open-folder') {
          const problem = await shell.openPath(appLog.folder);
          if (problem) throw new Error('Não foi possível abrir a pasta do registro: ' + problem);
          return true;
        }
        if (command === 'log-clear' && !appLog.clear()) throw new Error('Não foi possível limpar o registro. Feche o arquivo de log aberto em outro programa e tente de novo.');
        return appLog.read(150).join('\n');
      }
      if (PROBLEM_COMMANDS.includes(command)) {
        // Relatório de problema: sem valor. O processo principal reúne o diagnóstico, problem-report.js monta e limpa o texto, e ele vai
        // direto para a área de transferência (nunca volta para a tela).
        if (!allowed('ui', command, value)) throw new Error('Comando inválido');
        copyProblemReport();
        return true;
      }
      if (command === 'history-read' || command === 'history-export') {
        return await require('./history-command')(command, value, {
          ensureActive, options: () => ({ privacy: config.privateAlerts, accountCount: config.accountCount }),
          snapshot: () => periodStats.snapshot(), choose: options => dialog.showSaveDialog(win, options),
          write: (file, csv) => fs.writeFileSync(file, csv, 'utf8')
        });
      }
      if (BACKUP_COMMANDS.includes(command)) {
        // Backup das configurações: sem valor. Exportar e conferir escolhem o arquivo nos diálogos do sistema; aplicar usa a
        // prévia validada que ficou na memória do processo principal; reiniciar fecha o app, que abre de novo com o backup.
        if (!allowed('ui', command, value)) throw new Error('Comando inválido');
        if (command === 'backup-export') {
          const choice = await dialog.showSaveDialog(win, { title: 'Salvar backup das configurações', defaultPath: path.join(downloadsFolder(), backupFileName()),
            filters: [{ name: 'Backup do PokeIdle Multi', extensions: ['json'] }] });
          ensureActive();
          if (choice.canceled || !choice.filePath) { appLog.info('backup', 'Exportação cancelada'); return 'cancelado'; }
          backup.exportTo(choice.filePath);
          return choice.filePath;
        }
        if (command === 'backup-preview') {
          const choice = await dialog.showOpenDialog(win, { title: 'Abrir backup das configurações', properties: ['openFile'],
            filters: [{ name: 'Backup do PokeIdle Multi', extensions: ['json'] }] });
          ensureActive();
          if (choice.canceled || !choice.filePaths[0]) { appLog.info('backup', 'Prévia cancelada'); return { ok: false, quantas: 0, descartadas: 0, erro: 'cancelado' }; }
          return backup.previewFrom(choice.filePaths[0]);
        }
        if (command === 'backup-apply') {
          mobile.stop();
          publish();
          return backup.apply(config);
        }
        await restartForBackup();
        return null;
      }
      if (command === 'release-notes-dismiss') {
        // Novidades da versão: dispensar grava a versão atual nas preferências. Só chega aqui pela interface principal, e sem valor.
        if (!allowed('ui', command, value)) throw new Error('Comando inválido');
        releaseNotes.dismiss(); publish(); return state();
      }
      if (command === 'state') return state();
      if (command === 'report-toggle') {
        if (value !== undefined) throw new Error('Comando inválido');
        toggleReport(); return state();
      }
      if (command === 'shortcut-capture') {
        if (!allowed('ui', command, value, gate.locked)) throw Error('Valor inválido.');
        capturingShortcut = value && page === 'ajustes';
        return null;
      }
      if (command === 'shortcuts-save') {
        ensureActive();
        if (!allowed('ui', command, value, gate.locked)) throw Error('Combinação inválida ou reservada.');
        const previous = config.shortcuts;
        try {
          visibilityShortcut.apply(value, () => {
            config.shortcuts = value;
            try { save(); } catch (error) { config.shortcuts = previous; throw error; }
          });
        } catch (error) {
          if (previous.enabled && !visibilityShortcut.registered()) {
            previous.enabled = false;
            shortcutWarning = error.message;
          }
          throw error;
        }
        shortcutWarning = '';
        publish(); return state();
      }
      if (command === 'report-mini') {
        if (!allowed('ui', command, value)) throw new Error('Comando inválido');
        changeMiniReport(value); return state();
      }
      if (command === 'update-channel') {
        if (!allowed('ui', command, value)) throw Error('Canal inválido.');
        updates.setChannel(value, channel => {
          const previous = config.updateChannel;
          config.updateChannel = channel;
          try { save(); } catch (error) { config.updateChannel = previous; throw error; }
        });
        stopWaitingRestart();
        publish(); return state();
      }
      if (command === 'update') {
        if (!['check', 'download', 'install', 'cancel-wait'].includes(value)) throw new Error('Ação inválida');
        if (value === 'install') await installUpdate();
        else if (value === 'cancel-wait') stopWaitingRestart();
        else void updates.action(value);
        publish(); return state();
      }
      if (command === 'identity') {
        if (!Number.isInteger(value?.id) || value.id < 0 || value.id > 3 || typeof value.name !== 'string' || !value.name.trim() || value.name.trim().length > 24 || !/^#[0-9a-f]{6}$/i.test(value.color)) throw new Error('Informe nome (até 24 caracteres) e cor válidos.');
        const id = value.id, previousName = config.names[id], previousColor = config.colors[id];
        config.names[id] = value.name.trim(); config.colors[id] = value.color;
        try { save(); } catch (error) { config.names[id] = previousName; config.colors[id] = previousColor; throw error; }
      }
      else if (command === 'health-options') {
        if (typeof value?.alerts !== 'boolean' || typeof value.autoRecover !== 'boolean') throw new Error('Opções inválidas');
        const previous = { alerts: config.alerts, autoRecover: config.autoRecover }; Object.assign(config, { alerts: value.alerts, autoRecover: value.autoRecover });
        try { save(); } catch (error) { Object.assign(config, previous); throw error; }
        accounts.forEach(a => a.health?.configure());
      }
      else if (command === 'view-mode') {
        if (typeof value !== 'string' || !['grid', 'colunas', 'foco'].includes(value)) throw new Error('Valor inválido');
        if (value === 'foco') {
          const order = visibleOrder();
          const chosen = order.includes(lastActiveAccount) && accounts[lastActiveAccount]?.view
            ? lastActiveAccount : order.find(id => accounts[id]?.view);
          if (chosen === undefined) throw new Error('Nenhuma conta ligada.');
          selected = chosen;
          closeSettingsPanel(); layout(); accounts[chosen].view.webContents.focus();
        } else {
          const previous = config.viewMode;
          config.viewMode = value;
          try { save(); } catch (error) { config.viewMode = previous; throw error; }
          selected = null;
          closeSettingsPanel(); layout();
        }
      }
      else if (command === 'grid') { selected = null; closeSettingsPanel(); layout(); }
      else if (command === 'address') {
        // true abre, false fecha (Esc, ✕ ou clique fora do painel); sem valor, alterna.
        if (value != null && typeof value !== 'boolean') throw new Error('Valor inválido');
        if (value ?? (page === 'contas')) openSection('settings'); else page = 'contas';
        layout(); updateMetrics(); if (page !== 'contas') void monitor.probeAll(); else railView?.webContents.focus();
      }
      else if (command === 'auto-hunt-v2-config') {
        if (!allowed('ui',command,value,gate.locked) || value.id >= config.accountCount)
          throw Error('Conta ou preferência inválida');
        const {id,...pref} = value;
        if (pref.modo === 'trocar') {
          if (!config.autoHunt[id] || !pref.sugerirHunt) throw Error('Ative o retorno e as sugestões nesta conta.');
          const atual = config.huntV2[id].pref, conta = accounts[id];
          const resposta = await dialog.showMessageBox(win,{
            type:'warning', title:'Auto-hunt · Conta '+(id+1),
            message:'Permitir trocas automáticas nesta conta até fechar o app?',
            detail:'O app pode interromper sua hunt e recarregar o jogo pelo destino indicado pela /hunt. Os sinais são experimentais e podem estar errados. Não verifica equipe, itens, janelas nem acesso à área. Até 3 tentativas por hora, incluindo retornos.',
            buttons:['Cancelar','Permitir trocas'], defaultId:0, cancelId:0
          });
          if (resposta.response !== 1) return state();
          if (gate.locked || closing || id >= config.accountCount || accounts[id] !== conta ||
              !config.autoHunt[id] || config.huntV2[id].pref !== atual) throw Error('Conta ou preferência alterada.');
        }
        huntMotor.configurar(id,pref);
      }
      else if (command === 'auto-hunt') {
        if (!allowed('ui', command, value, gate.locked) || value.id >= config.accountCount)
          throw Error('Conta ou preferência inválida');
        config.autoHunt[value.id] = value.enabled;
        if (!value.enabled) {
          const row = config.huntV2[value.id];
          row.pref = {...row.pref,modo:'sugerir'};
          huntMotor.interromper(value.id);
        }
        observeAutoHunt(value.id);
      }
      else if (command === 'torre-escolha') {
        if (!allowed('ui', command, value)) throw new Error('Conta ou preferência inválida');
        saveChoice(config, value, save);
        if (!value.enabled) choiceRunner.forget(value.id);
        accounts[value.id]?.choiceProbe?.();
      }
      else if (command === 'torre-swap') {
        if (!Number.isInteger(value?.id) || value.id < 0 || value.id > 3 || typeof value.enabled !== 'boolean') throw new Error('Conta inválida');
        const previous = config.torreSwap.enabled[value.id]; config.torreSwap.enabled[value.id] = value.enabled;
        try { save(); } catch (error) { config.torreSwap.enabled[value.id] = previous; throw error; }
        if (!value.enabled) torreSwap.forget(value.id);
      }
      else if (command === 'notify-options') {
        if (!value || typeof value !== 'object' || !Object.entries(value).every(([k, v]) => NOTIFY_KEYS.includes(k) && typeof v === 'boolean')) throw new Error('Opções inválidas');
        const previous = { ...config.notify }; Object.assign(config.notify, value);
        try { save(); } catch (error) { config.notify = previous; throw error; }
      }
      else if (command === 'quiet-options') {
        // "Não incomodar" e modo privacidade: só chega pela interface principal, com os valores que command-guard.js aceita. Só o que veio muda.
        if (!allowed('ui', command, value)) throw new Error('Opções inválidas.');
        const next = withOptions(config, value);
        if (!next) throw new Error('O início e o fim não podem ser iguais: a janela ficaria vazia.');
        const previous = { quietHours: config.quietHours, privateAlerts: config.privateAlerts };
        config.quietHours = next.quietHours; config.privateAlerts = next.privateAlerts;
        try { save(); } catch (error) { config.quietHours = previous.quietHours; config.privateAlerts = previous.privateAlerts; throw error; }
        if (next.privateAlerts !== previous.privateAlerts) remote.pause(); // o texto na fila foi montado com a privacidade antiga
      }
      else if (command === 'memory-options') {
        if (typeof value?.enabled !== 'boolean' || !MEMORY_LIMITS.includes(value.limitMb) || !MEMORY_HOURS.includes(value.hours)) throw new Error('Opções inválidas');
        const previous = config.memory; config.memory = { enabled: value.enabled, limitMb: value.limitMb, hours: value.hours };
        try { save(); } catch (error) { config.memory = previous; throw error; }
      }
      else if (command === 'open-live') {
        const { platform, name, id } = value ?? {};
        if (!['twitch', 'kick'].includes(platform) || typeof name !== 'string' || !/^[\w.-]{1,40}$/.test(name) || !Number.isInteger(id) || id < 0 || id > 3) throw new Error('Live inválida');
        const url = platform === 'kick' ? `https://kick.com/${name}` : `https://www.twitch.tv/${name}`;
        // "No aplicativo" trocaria o jogo da conta pela live: nesse caso abre no navegador padrão.
        const choice = config.browsers[id] === 'internal' ? 'default' : config.browsers[id];
        await openBrowserLink(url, choice, { browsers, openExternal: shell.openExternal });
      }
      else if (command === 'profile-apply' || command === 'profile-undo') {
        if (!allowed('ui', command, value)) throw Error('Perfil inválido');
        const before = profiles.snapshot(config);
        if (command === 'profile-apply') profiles.apply(config, value);
        else {
          if (!profileUndo) throw Error('Nenhum perfil para desfazer');
          profiles.restore(config, profileUndo);
        }
        try { save(); } catch (error) { profiles.restore(config, before); throw error; }
        profileUndo = command === 'profile-apply' ? before : null;
        applyKeepAwake(); layout();
      }
      else if (command === 'light-mode') {
        if (typeof value !== 'boolean') throw new Error('Valor inválido');
        const previous = config.lightMode; config.lightMode = value;
        try { save(); } catch (error) { config.lightMode = previous; throw error; }
        layout(); publish();
      }
      else if (command === 'light-pin') {
        const { id, pinned } = value ?? {};
        if (!Number.isInteger(id) || id < 0 || id > 3 || id >= config.accountCount || typeof pinned !== 'boolean') throw new Error('Opção inválida.');
        const previous = config.lightPinned[id]; config.lightPinned[id] = pinned;
        try { save(); } catch (error) { config.lightPinned[id] = previous; throw error; }
        layout(); publish();
      }
      else if (typeof command === 'string' && command.startsWith('lives-app-')) {
        if (closing || !allowed('ui', command, value, gate.locked)) throw Error('Comando inválido');
        if (command === 'lives-app-logout') {
          await livesApp.logout(() => dialog.showMessageBoxSync(win, {
            type: 'warning', buttons: ['Cancelar', 'Sair'], defaultId: 0, cancelId: 0,
            message: 'Sair da Twitch e da Kick nas Lives do app?',
            detail: 'As lives serão fechadas e os dados locais de login das duas plataformas serão apagados. As contas do jogo não serão alteradas.'
          }) === 1 && !gate.locked && !closing, () => clearLives(session));
          if (closing || gate.locked) return;
        } else livesApp.command(command, value);
      }
      else if (['twitch-config', 'twitch-watch', 'twitch-login', 'twitch-logout'].includes(command)) {
        await twitchCommand(command, value);
      }
      else if (command === 'start-with-windows') {
        if (typeof value !== 'boolean') throw new Error('Valor inválido');
        if (!autostart.supported) throw new Error('Disponível só no app instalado no Windows');
        const previous = config.startWithWindows;
        try {
          autostart.apply(value);
          config.startWithWindows = value;
          save();
        } catch (error) {
          config.startWithWindows = previous;
          try { autostart.apply(previous); } catch (rollbackError) { console.warn('Falha ao restaurar início com o Windows:', rollbackError); appLog.warn('windows', 'Falha ao restaurar início com o Windows: ' + describe(rollbackError)); }
          throw error;
        }
      }
      else if (command === 'tray-mode') {
        if (typeof value !== 'boolean') throw new Error('Valor inválido');
        const previous = config.trayMode; config.trayMode = value;
        try { save(); } catch (error) { config.trayMode = previous; throw error; }
        trayPopup?.closePopup();
        trayControl.sync();
      }
      else if (command === 'hidden-economy') {
        if (!allowed('ui', command, value, gate.locked)) throw Error('Valor inválido.');
        const previous = config.hiddenEconomy; config.hiddenEconomy = value;
        try { save(); } catch (error) { config.hiddenEconomy = previous; throw error; }
        layout();
      }
      else if (command === 'economy') {
        if (typeof value !== 'boolean') throw new Error('Valor inválido');
        const previous = config.economy; config.economy = value;
        try { save(); } catch (error) { config.economy = previous; throw error; }
        layout();
      }
      else if (command === 'close-popups') { accounts.forEach(a => a.votePopups?.close()); }
      else if (command === 'keep-awake') {
        if (typeof value !== 'boolean') throw new Error('Valor inválido');
        const previous = config.keepAwake; config.keepAwake = value;
        try { save(); } catch (error) { config.keepAwake = previous; throw error; }
        applyKeepAwake();
      }
      else if (['ultra','passe','daily'].includes(command) && huntExecutor.busy())
        throw Error('Aguarde a confirmação do auto-hunt.');
      else if (command === 'ultra') { await ultra.toggle(); }
      else if (command === 'passe') { await passe.claimAll(); }
      else if (command === 'daily') {
        if (!Number.isInteger(value?.id) || value.id < 0 || value.id >= config.accountCount || !['vote', 'passe', 'torre'].includes(value.item)) throw new Error('Opção inválida.');
        if (value.item === 'vote') focusAccount(value.id);
        else if (value.item === 'passe') await passe.claimOne(value.id);
        else {
          const text = torreAuto.dayState(value.id) === 'desconhecida' ? await torreAuto.checkNow(value.id) : await torreAuto.enterNow(value.id);
          if (text) showAccountNote(value.id, `🗼 ${text}`);
        }
      }
      else if (command === 'remote-options') {
        if (!value || typeof value !== 'object') throw new Error('Opções inválidas.');
        const next = { ...config.remote, types: { ...config.remote.types } };
        if (value.channel !== undefined) { if (!REMOTE_CHANNELS.includes(value.channel)) throw new Error('Canal inválido.'); if (value.channel !== next.channel) { next.channel = value.channel; next.secret = ''; next.chat = ''; } }
        if (value.secret !== undefined) {
          const secret = String(value.secret).trim();
          if (secret && !validSecret(next.channel, secret)) throw new Error({ discord: 'Cole o link do webhook do Discord (https://discord.com/api/webhooks/…).', telegram: 'Cole o token do bot do Telegram (números:letras).', ntfy: 'Cole o link do tópico do ntfy (https://ntfy.sh/seu-topico).' }[next.channel] ?? 'Escolha o canal primeiro.');
          next.secret = sealSecret(secret);
        }
        if (value.chat !== undefined) { const chat = String(value.chat).trim(); if (chat && !validChat(chat)) throw new Error('ID do chat inválido (só números, ou @canal).'); next.chat = chat; }
        if (value.types !== undefined) {
          if (!value.types || typeof value.types !== 'object' || !Object.entries(value.types).every(([k, v]) => k in REMOTE_DEFAULT_TYPES && typeof v === 'boolean')) throw new Error('Opções inválidas.');
          Object.assign(next.types, value.types);
        }
        const previous = config.remote; config.remote = next;
        try { save(); } catch (error) { config.remote = previous; throw error; }
        if (previous.channel !== config.remote.channel || previous.secret !== config.remote.secret || previous.chat !== config.remote.chat) {
          remoteDestino.valor++;
          remote.pause(); // pendências do destino antigo não saem no novo
        } else if (Object.keys(config.remote.types).some(key => previous.types?.[key] !== config.remote.types[key])) {
          remote.discardRevoked(); // tipo desligado não ressuscita na fila mesmo se religado depois
        }
      }
      // Teste pedido pela pessoa: funciona mesmo com os alertas desligados.
      else if (command === 'notify-test' && value === undefined) showNotification('PokeIdle Multi', 'Teste: as notificações do Windows estão funcionando.');
      else if (command === 'remote-test') { await remote.test(); }
      else if (['objective-add', 'objective-toggle', 'objective-remove'].includes(command)) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Opção inválida.');
        if (command === 'objective-add' && (typeof value.text !== 'string' || typeof value.period !== 'string')) throw new Error('Opção inválida.');
        if (command !== 'objective-add' && (typeof value.id !== 'string' || !/^[a-zA-Z0-9_-]{1,40}$/.test(value.id))) throw new Error('Opção inválida.');
        if (command === 'objective-toggle' && typeof value.done !== 'boolean') throw new Error('Opção inválida.');
        const previous = config.objectives.tasks;
        config.objectives.tasks = command === 'objective-add' ? addTask(previous, value, { makeId: () => crypto.randomUUID(), now: Date.now() })
          : command === 'objective-toggle' ? toggleTask(previous, value.id, value.done, { now: Date.now() }) : removeTask(previous, value.id);
        try { save(); } catch (error) { config.objectives.tasks = previous; throw error; }
      }
      else if (command === 'passe-auto') {
        if (!Number.isInteger(value?.id) || value.id < 0 || value.id > 3) throw new Error('Opção inválida.');
        if (value.enabled === undefined && value.remind === undefined) throw new Error('Opção inválida.');
        if ([value.enabled, value.remind].some(v => v !== undefined && typeof v !== 'boolean')) throw new Error('Opção inválida.');
        const previous = { auto: config.passeAuto[value.id], remind: config.passeRemind[value.id] };
        if (value.enabled !== undefined) config.passeAuto[value.id] = value.enabled;
        if (value.remind !== undefined) config.passeRemind[value.id] = value.remind;
        try { save(); } catch (error) { config.passeAuto[value.id] = previous.auto; config.passeRemind[value.id] = previous.remind; throw error; }
        if (value.enabled) void passe.refreshAll();
      }
      else if (command === 'torre-auto') {
        if (!Number.isInteger(value?.id) || value.id < 0 || value.id > 3) throw new Error('Opção inválida.');
        for (const key of ['enabled', 'remind']) if (value[key] !== undefined && typeof value[key] !== 'boolean') throw new Error('Opção inválida.');
        if (value.alvo !== undefined && !TORRE_TARGETS.includes(value.alvo)) throw new Error('Andar inválido.');
        for (const key of ['hour', 'remindHour']) if (value[key] !== undefined && !validHour(value[key])) throw new Error('Horário inválido.');
        const keys = ['enabled', 'alvo', 'hour', 'remind', 'remindHour'].filter(key => value[key] !== undefined);
        const previous = Object.fromEntries(keys.map(key => [key, config.torreAuto[key][value.id]]));
        for (const key of keys) config.torreAuto[key][value.id] = value[key];
        try { save(); } catch (error) { for (const key of keys) config.torreAuto[key][value.id] = previous[key]; throw error; }
        if (keys.some(key => ['enabled', 'hour'].includes(key))) void torreAuto.tick();
      }
      else if (command === 'kick-options') {
        if (!value || typeof value !== 'object') throw new Error('Opção inválida.');
        for (const key of ['enabled', 'autoSwitch', 'autoReload', 'dailyReward', 'priorityEnabled']) if (value[key] !== undefined && typeof value[key] !== 'boolean') throw new Error('Opção inválida.');
        if (value.account !== undefined && (!Number.isInteger(value.account) || value.account < 0 || value.account > 3)) throw new Error('Conta inválida.');
        if (value.priority !== undefined && !validPriority(value.priority)) throw new Error('Use até 10 canais diferentes com 2–25 letras minúsculas, números, _ ou -.');
        const previous = { ...config.kick };
        if (value.priority !== undefined) config.kick.priority = [...value.priority];
        for (const key of ['enabled', 'autoSwitch', 'autoReload', 'priorityEnabled', 'account']) if (value[key] !== undefined) config.kick[key] = value[key];
        // O resgate automático do Daily Reward foi retirado: mesmo um comando antigo não religa.
        config.kick.dailyReward = false;
        try { save(); } catch (error) { config.kick = previous; throw error; }
        await applyKick();
      }
      else if (command === 'kick-install' || command === 'kick-violentmonkey') {
        // Abre no Firefox (se estiver instalado) o script ou a página do Violentmonkey.
        if (command === 'kick-install' && !kickBridge.status().listening) throw new Error('Ligue o vigia da Kick primeiro.');
        const url = command === 'kick-install' ? kickBridge.scriptUrl() : VIOLENTMONKEY_URL;
        const firefox = browsers.find(b => b.id === 'firefox' && b.executable);
        await openBrowserLink(url, firefox ? 'firefox' : 'default', { openExternal: target => shell.openExternal(target), browsers });
      }
      else if (command === 'kick-copy') {
        if (!kickBridge.status().listening) throw new Error('Ligue o vigia da Kick primeiro.');
        clipboard.writeText(kickBridge.scriptUrl());
      }
      else if (command === 'account-alerts') {
        if (!Number.isInteger(value?.id) || value.id < 0 || value.id > 3) throw new Error('Opção inválida.');
        const keys = ['windows', 'remote'].filter(key => value[key] !== undefined);
        if (!keys.length || keys.some(key => typeof value[key] !== 'boolean')) throw new Error('Opção inválida.');
        const previous = Object.fromEntries(keys.map(key => [key, config.accountAlerts[key][value.id]]));
        for (const key of keys) config.accountAlerts[key][value.id] = value[key];
        try { save(); } catch (error) { for (const key of keys) config.accountAlerts[key][value.id] = previous[key]; throw error; }
        if (keys.includes('remote')) remote.discardRevoked(); // conta sem avisos remotos sai da fila
      }
      else if (command === 'order') {
        // Coloca a conta na posição escolhida; quem estava lá vai para a posição antiga dela.
        if (!Number.isInteger(value?.id) || value.id < 0 || value.id > 3 || !Number.isInteger(value.position) || value.position < 0 || value.position >= config.accountCount) throw new Error('Posição inválida.');
        if (value.id >= config.accountCount) throw new Error('Escolha o modo de 4 contas primeiro.');
        const previous = [...config.order], other = visibleOrder()[value.position];
        if (other !== value.id) {
          const a = config.order.indexOf(value.id), b = config.order.indexOf(other);
          [config.order[a], config.order[b]] = [config.order[b], config.order[a]];
          try { save(); } catch (error) { config.order = previous; throw error; }
          layout();
        }
      }
      else if (command === 'remote-discover') {
        const found = await remote.discoverChat(); ensureActive();
        if (!validChat(found.id)) throw new Error('O Telegram mandou um chat que o app não reconhece.');
        const previous = config.remote; config.remote = { ...config.remote, types: { ...config.remote.types }, chat: found.id };
        try { save(); } catch (error) { config.remote = previous; throw error; }
        if (previous.chat !== config.remote.chat) { remoteDestino.valor++; remote.pause(); }
        await remote.test();
      }
      else if (/^(sniper|hunt)-(import|folder|auto-update|remove|enabled)$/.test(command)) {
        const [key, ...rest] = command.split('-'), action = rest.join('-'), extension = extensions[key];
        const name = key === 'sniper' ? 'Rotom Sniper' : '/hunt for PokeIdle';
        if (action === 'import') await extension.importFromBrowser();
        else if (action === 'folder') {
          const choice = await dialog.showOpenDialog(win, { title: `Pasta da extensão ${name} (com manifest.json)`, properties: ['openDirectory'] });
          ensureActive();
          if (!choice.canceled && choice.filePaths[0]) await extension.importFromFolder(choice.filePaths[0]);
        }
        else if (action === 'auto-update') {
          if (typeof value !== 'boolean') throw new Error('Valor inválido');
          extension.setAutoUpdate(value);
        }
        else if (action === 'remove') await extension.remove();
        else {
          if (!Number.isInteger(value?.id) || value.id < 0 || value.id > 3 || typeof value.enabled !== 'boolean') throw new Error('Conta inválida');
          await extension.setEnabled(value.id, value.enabled);
        }
      }
      else if (command === 'sniper-cockpit') {
        if (!Number.isInteger(value?.id) || value.id < 0 || value.id > 3) throw new Error('Conta inválida');
        sniper.openCockpit(value.id);
      }
      else if (command === 'sniper-copy') {
        const from = value?.from;
        if (!Number.isInteger(from) || from < 0 || from > 3) throw new Error('Conta inválida');
        const targets = [0, 1, 2, 3].filter(i => i !== from && sniper.loaded(i) && accounts[i]?.view);
        if (!targets.length) throw new Error('Nenhuma outra conta ativa está com o Rotom Sniper carregado.');
        await sniper.copyRules(from, targets);
      }
      else if (command === 'schedule-save') {
        if (!allowed('ui',command,value) || value.id >= config.accountCount) throw Error('Agenda inválida.');
        const {id,pref} = value, previous = config.schedules[id];
        config.schedules[id] = pref;
        try { save(); } catch (error) { config.schedules[id] = previous; throw error; }
        await applySchedule(id);
      }
      else if (command === 'account-count') {
        if (![3, 4].includes(value)) throw new Error('Escolha 3 ou 4 contas.');
        if (value !== config.accountCount) await setAccountEnabled(3, value === 4, value);
      }
      else if (command === 'enabled') {
        if (!Number.isInteger(value?.id) || value.id < 0 || value.id > 3 || typeof value.enabled !== 'boolean') throw new Error('Conta inválida');
        if (value.id >= config.accountCount) throw new Error('Escolha o modo de 4 contas primeiro.');
        await setAccountEnabled(value.id, value.enabled);
      }
      else if (command === 'browsers') {
        if (!Array.isArray(value) || value.length !== 4 || !value.every(b => browserIds.includes(b))) {
          throw new Error('Escolha um navegador válido para cada conta.');
        }
        const previous = config.browsers;
        config.browsers = [...value];
        try { save(); } catch (error) { config.browsers = previous; throw error; }
      }
      else if (command === 'estrito-sites') {
        if (!allowed('ui', command, value, gate.locked)) throw Error('Valor inválido.');
        const previous = config.estritoSites;
        config.estritoSites = value;
        try { save(); } catch (error) { config.estritoSites = previous; throw error; }
        if (value && !previous) for (const account of accounts) {
          account.votePopups?.close();
          const wc = account.view?.webContents;
          if (!wc || wc.isDestroyed()) continue;
          if (wc.isLoadingMainFrame() || !accountURL(wc.getURL())) {
            wc.stop();
            loadAccount(account);
          }
        }
      }
      else if (command === 'url') {
        const url = new URL(value);
        if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Informe um endereço HTTPS válido.');
        if (config.estritoSites && !gameURL(url.href)) throw Error('O modo estrito exige o site do jogo.');
        config.url = url.href; save(); accounts.forEach(loadAccount);
      } else {
        const id = value?.id;
        if (!Number.isInteger(id) || id < 0 || id > 3) throw new Error('Conta inválida');
        if (!accounts[id].view) throw new Error('Ative esta conta em Configurações.');
        const wc = accounts[id].view.webContents;
        if (command === 'focus') { selected = selected === id ? null : id; closeSettingsPanel(); layout(); wc.focus(); }
        else if (command === 'refresh') { refreshAccount(id, value.ignoreCache === true); }
        else if (command === 'mute') {
          const previous = config.muted[id];
          config.muted[id] = !previous;
          try { save(); } catch (error) { config.muted[id] = previous; throw error; }
          wc.setAudioMuted(config.muted[id]);
        }
        else if (command === 'zoom') {
          if (![0, -1, 1].includes(value.step)) throw new Error('Zoom inválido');
          const zooms = currentZoom();
          const previous = zooms[id];
          zooms[id] = value.step === 0 ? 1 : Math.min(2, Math.max(0.5, Math.round((previous + value.step * 0.1) * 10) / 10));
          try { save(); } catch (error) { zooms[id] = previous; throw error; }
          wc.setZoomFactor(zooms[id]);
        } else throw new Error('Comando inválido');
      }
      publish(); return state();
    });
    void sniper.start(); void hunt.start();
    if (process.platform === 'win32') {
      privateSet.refresh();
      const timer = setInterval(privateSet.refresh, windowsMemory.period);
      timer.unref();
      app.once('will-quit', () => clearInterval(timer));
    }
    try { autostart.apply(config.startWithWindows); } catch (error) { console.warn('Falha ao sincronizar início com o Windows:', error); appLog.warn('windows', 'Falha ao sincronizar início com o Windows: ' + describe(error)); }
    createWindow(autostart.supported && config.trayMode && autostart.startedByWindows(process.argv));
    if (prefsGuard.suspended) void offerPreferencesReset(); // Só quando a leitura das preferências falhou.
    if (config.twitch.enabled) void twitchRunner.refreshAuth();
    const idleTimer = setInterval(() => {
      if (!closing && !gate.locked && gate.idle(require('electron').powerMonitor.getSystemIdleTime())) enterLock();
    }, 1000);
    idleTimer.unref(); app.once('will-quit', () => clearInterval(idleTimer));
    trayControl.sync();
    monitor.start();
    const huntTimer = setInterval(() => {
      if (closing || gate.locked || !config.huntV2.some(row=>row.pref.sugerirHunt)) return;
      accounts.forEach(async (_,i) => {
        if (!config.huntV2[i].pref.sugerirHunt) return;
        try {
          await huntMotor.tick(i);
          if (!closing && !gate.locked) publish();
        } catch {
          diagnostics.hunt(i,'temporizador');
          huntMotor.interromper(i);
        }
      });
    },30000);
    huntTimer.unref();
    app.once('will-quit',()=>clearInterval(huntTimer));
    // Chave do vigia da Kick: criada uma vez e guardada (o script instalado no Firefox usa a mesma).
    if (!config.kick.token) { config.kick.token = crypto.randomBytes(16).toString('hex'); try { save(); } catch { /* Tenta de novo na próxima abertura. */ } }
    void applyKick();
    if (app.isPackaged && configured) {
      const timer = setTimeout(() => { if (!closing) void updates.action('check'); }, 10000);
      timer.unref();
      updates.start();
    }
  });
  // Instalação automática ao sair (robustez da marca): o electron-updater instala no evento 'quit' do app e
  // nesse caminho NÃO emite before-quit-for-update. Quando a saída comum chega ao fim com a instalação ainda
  // armada (versão pronta, app desbloqueado, sessões gravadas), o fechamento é do instalador: a marca sai como
  // no caminho manual. Ela registra a TENTATIVA, não o resultado — a conferência da abertura seguinte é quem
  // diz se a versão chegou. Falha ao gravar a marca é registrada e nunca segura a saída.
  const installArmed = () => Boolean(updates) && applicationUpdater.autoInstallOnAppQuit === true && updates.getState().phase === 'ready';
  function markUpdateAttempt() {
    const target = updates?.getState().nextVersion;
    if (!target) return;
    if (!updateMarker.mark(target)) appLog.error('atualizacao', 'Não foi possível registrar a versão esperada da atualização; a conferência na próxima abertura não vai poder dizer se ela chegou.');
  }
  // Ouvinte registrado na carga do módulo; o do instalador só depois de um download terminar: a marca sai antes
  // da instalação. Só a saída comum (código 0) com a instalação ainda armada marca — a saída do instalador já
  // foi marcada no evento próprio, e um desarme (sessões sem gravar) aqui já vale.
  app.on('quit', (_event, exitCode) => {
    if (exitCode !== 0 || quittingForInstall || !installArmed()) return;
    updates?.markQuitting();
    trayControl.markQuitting();
    markUpdateAttempt();
  });
  app.on('before-quit', () => { livesApp.stop(); closeTwitch(); trayControl.markQuitting(); reportWindow?.close(); });
  app.on('window-all-closed', () => app.quit());
}
