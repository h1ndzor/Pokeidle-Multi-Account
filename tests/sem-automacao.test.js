// Prova da retirada de 27/12/2026 (Termos do jogo, seção 5): o app não clica, não injeta comando, não envia nada ao jogo nem ao
// Mercado e não carrega extensão. Opção antiga salva ou backup restaurado não religa nada.
//
// Duas camadas: a varredura do código inteiro (lista fechada de tudo que entra numa página ou recarrega uma conta) e o processo
// principal rodando com páginas de mentira que registram qualquer toque.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const { RETIRED, DESLIGADO, semAutomacao, paraGravar, jaDesligado } = require('../src/automacao-retirada');
const { semExtensoes } = require('../src/sem-extensoes');
const { accountURL, carriesHunt, gameStart, guardAccount, openAddress } = require('../src/site-policy');
const { PROBE } = require('../src/game-watch');
const { QUERY } = require('../src/passe');

const dir = path.join(__dirname, '../src');
const read = name => fs.readFileSync(path.join(dir, name), 'utf8');
const files = fs.readdirSync(dir, { recursive: true }).map(name => name.split(path.sep).join('/')).filter(name => name.endsWith('.js'));
// Sem os comentários de linha inteira: a prova é sobre o código que roda.
const code = name => read(name).split('\n').filter(line => !/^\s*\/\//.test(line)).join('\n');
const lines = pattern => files.flatMap(name => code(name).split('\n').filter(line => pattern.test(line)).map(line => name + ': ' + line.trim()));
const main = read('main.js');

const on = [true, true, true, true];
// Preferências de uma versão antiga com tudo ligado.
const OLD = () => ({ names: ['A', 'B', 'C', 'D'], alerts: false, autoHunt: on, huntAttempts: [[], [], [], []], huntV2: on.map(() => ({ pref: { modo: 'trocar', sugerirHunt: true } })),
  hunt: { enabled: on, autoUpdate: true }, sniper: { enabled: on, autoUpdate: true }, torreEscolha: on, torreSwap: { enabled: on }, passeAuto: on, autoRecover: true,
  memory: { enabled: true, limitMb: 400, hours: 0.5 }, schedules: on.map(() => ({ enabled: true, ranges: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '00:01' }] })), mobileActionsEnabled: true,
  torreAuto: { enabled: on, alvo: [100, 100, 100, 100], hour: [18, 18, 18, 18], done: ['', '', '', ''], remind: [true, false, true, true], remindHour: [16, 16, 16, 16] },
  notify: { shiny: true, sniper: true }, remote: { channel: 'off', types: { shiny: true, sniper: true } }, performanceProfile: 'Máximo',
  shortcuts: { ...require('../src/shortcuts').defaults, ultra: 'Ctrl+Alt+U' }, url: 'https://pokeidle.io/?hunt=rota-9' });

test('nenhum arquivo do app sintetiza clique, tecla ou entrada, nem manda mensagem por dentro da página', () => {
  assert.deepEqual(lines(/sendInputEvent|insertText\s*\(|dispatchEvent|new (?:Mouse|Keyboard|Pointer|Input)Event|\bdebugger\b.*Input\./), []);
  // Os dois únicos .click() são botões da própria interface (paleta de comandos e atalhos de visão), fora das páginas do jogo.
  assert.deepEqual(lines(/\.click\s*\(/), [
    "renderer.js: if (row.action==='button') return document.getElementById(row.value).click();",
    "renderer.js: } else if (['grid','columns','focus'].includes(id)) document.getElementById(id === 'focus' ? 'focus-mode' : id).click();"]);
  assert.deepEqual(lines(/postMessage|pokeMulti|market\.comprar|shop\.buy/), []);
});

test('lista fechada do que roda dentro de uma página: no jogo, só as duas leituras', () => {
  assert.deepEqual(lines(/executeJavaScript/), [
    'lives-view.js: return bounded(wc.executeJavaScriptInIsolatedWorld(1, [{', // Lives (Twitch e Kick), em janela e sessão próprias.
    'main.js: return { url: () => wc.mainFrame.url, read: script => wc.executeJavaScriptInIsolatedWorld(1, [{', // Vigia da Twitch, idem.
    'monitor.js: const result = await wc.executeJavaScript(PROBE, false);',
    'passe.js: try { if (page.wc && !page.wc.isDestroyed()) result = await page.wc.executeJavaScript(QUERY, false); } catch { /* Sem leitura. */ }'].sort());
  for (const [name, script] of Object.entries({ PROBE, QUERY }))
    assert.doesNotMatch(script, /click|setItem|removeItem|addEventListener|postMessage|fetch|XMLHttp|WebSocket|\.send|submit|location|history|\bnew\b|window\.|import|\.(?:value|innerHTML|textContent|className)\s*=[^=]/, name + ' só lê');
  assert.deepEqual(lines(/sendCommand/), ["monitor.js: Promise.resolve(dbg.sendCommand('Network.enable', { maxTotalBufferSize: 1048576, maxResourceBufferSize: 262144, maxPostDataSize: 0 })).catch(() => {});"],
    'o depurador só liga a leitura da rede');
  assert.deepEqual(lines(/new WebSocket|\.WebSocket/).filter(line => !line.startsWith('kick-userscript.js')), [], 'o app não abre conexão própria com o jogo');
});

test('nenhuma extensão: ninguém carrega, e a trava tira da sessão a que já estiver lá ou aparecer depois', () => {
  assert.deepEqual(lines(/loadExtension|importFrom(?:Browser|Folder)|chrome-extension/), []);
  const removed = [], api = Object.assign(new EventEmitter(), { getAllExtensions: () => [{ id: 'sniper' }, { id: 'hunt' }], removeExtension: id => removed.push(id) });
  const session = { extensions: api };
  semExtensoes(session); semExtensoes(session);
  assert.deepEqual(removed, ['sniper', 'hunt', 'sniper', 'hunt']);
  assert.equal(api.listenerCount('extension-loaded'), 1);
  api.emit('extension-loaded', {}, { id: 'nova' });
  assert.equal(removed.at(-1), 'nova');
  assert.doesNotThrow(() => { semExtensoes(null); semExtensoes({}); semExtensoes({ extensions: { getAllExtensions() { throw Error('x'); }, on() { throw Error('x'); } } }); });
  const create = main.slice(main.indexOf('function createAccount(i) {'), main.indexOf('const changingAccounts'));
  assert.match(create, /semExtensoes\(wc\.session\);/, 'toda conta passa pela trava ao nascer, antes de a página carregar');
  assert.doesNotMatch(create, /loadURL|loadAccount/);
});

test('recarregar ou abrir uma conta só acontece por pedido da pessoa ou ao abrir o app', () => {
  const calls = [...main.matchAll(/^.*\b(?:refreshAccount|loadAccount)\b.*$/gm)].map(match => match[0].trim()).filter(line => !line.startsWith('//'));
  assert.deepEqual(calls, [
    'function refreshAccount(id, ignoreCache = false) {',
    'if (!current || carriesHunt(current) || (config.estritoSites && !accountURL(current))) loadAccount(account);', // dentro de refreshAccount
    "refreshAccount(id, key === 'f5' ? Boolean(input.control || input.shift) : Boolean(input.shift));", // F5 / Ctrl+R
    'function loadAccount(account) {',
    "{ label: 'Recarregar esta conta (F5)', click: () => refreshAccount(i) },", // menu do botão direito
    "{ label: 'Buscar versão nova sem cache (Ctrl+F5)', click: () => refreshAccount(i, true) }",
    'loadAccount(accounts[id]);', // ligar a conta nas Configurações
    'accounts.forEach(loadAccount);', // abertura do app
    "if (command === 'recovery-refresh') refreshAccount(senderCard);", // botão do cartão de problema
    'if (accounts[id]?.view) refreshAccount(id, value);', // botão da barra
    'loadAccount(account);', // ligar o modo estrito
    'config.url = url.href; save(); accounts.forEach(loadAccount);', // trocar o endereço
    "else if (command === 'refresh') { refreshAccount(id, value.ignoreCache === true); }"]); // botão da conta
  // Nada disso está num temporizador.
  for (const timer of main.matchAll(/set(?:Interval|Timeout)\(([\s\S]*?)\n/g)) assert.doesNotMatch(timer[1], /refreshAccount|loadAccount|setAccountEnabled/);
  assert.equal([...main.matchAll(/setAccountEnabled\(/g)].length, 3, 'a definição e os dois comandos da tela');
});

test('endereço salvo com ?hunt= não repete a ordem de trocar de hunt, ao abrir nem ao recarregar', () => {
  for (const estritoSites of [false, true]) assert.equal(gameStart({ url: 'https://pokeidle.io/?hunt=rota-9&lang=pt', estritoSites }), 'https://pokeidle.io/?lang=pt');
  assert.equal(gameStart({ url: 'https://pokeidle.io', estritoSites: false }), 'https://pokeidle.io', 'endereço comum fica como está');
  assert.deepEqual(['https://pokeidle.io/?hunt=x', 'https://beta.pokeidle.io/?a=1&hunt=', 'https://pokeidle.io/', 'https://outro.site/?hunt=x', 'lixo', ''].map(carriesHunt), [true, true, false, false, false, false]);
  const start = main.indexOf('function refreshAccount('), done = [];
  const wc = url => ({ isDestroyed: () => false, getURL: () => url, reload: () => done.push('reload'), reloadIgnoringCache: () => done.push('sem cache') });
  const context = { closing: false, config: { estritoSites: false }, carriesHunt, accountURL: () => true, publish() {}, loadAccount: () => done.push('endereço limpo'),
    accounts: ['https://pokeidle.io/', 'https://pokeidle.io/?hunt=rota-9'].map(url => ({ view: { webContents: wc(url) } })) };
  vm.runInNewContext(main.slice(start, main.indexOf('\n}\n', start) + 3), context);
  context.refreshAccount(0); context.refreshAccount(0, true); context.refreshAccount(1); context.refreshAccount(1, true);
  assert.deepEqual(done, ['reload', 'sem cache', 'endereço limpo', 'endereço limpo']);
});

test('opção antiga ligada some na leitura; ficam só os lembretes', () => {
  const old = OLD(), copy = structuredClone(old), clean = semAutomacao(old);
  assert.deepEqual(old, copy, 'não altera o objeto recebido');
  for (const key of RETIRED) { assert.ok(Object.hasOwn(old, key), key + ' está na amostra'); assert.equal(Object.hasOwn(clean, key), false, key); }
  assert.deepEqual(clean.torreDia, { done: ['', '', '', ''], remind: [true, false, true, true], remindHour: [16, 16, 16, 16] });
  assert.deepEqual([clean.notify, clean.remote.types, clean.performanceProfile], [{ shiny: true }, { shiny: true }, 'Equilibrado']);
  assert.ok(require('../src/shortcuts').valid(clean.shortcuts), 'os atalhos da pessoa continuam valendo sem o do ULTRA');
  assert.equal(clean.url, 'https://pokeidle.io/', 'o endereço salvo perde o ?hunt=');
  assert.deepEqual([semAutomacao({ url: 'https://pokeidle.io' }).url, semAutomacao({ url: 'lixo' }).url], ['https://pokeidle.io', 'lixo'], 'os outros ficam como estão');
  assert.deepEqual(clean.names, old.names);
  for (const odd of [null, undefined, 7, 'x', []]) assert.equal(semAutomacao(odd), odd);
  assert.match(main, /saved = semAutomacao\(prefsLoad\.saved\);/);
  assert.match(main, /JSON\.stringify\(paraGravar\(backup\.pin\(/, 'nem a gravação depois de um backup traz de volta');
  // O processo principal nem conhece essas opções: não há o que religar. (memory: nomes de função do Electron e da medida.)
  for (const key of RETIRED.filter(key => key !== 'memory')) assert.doesNotMatch(main, new RegExp('(?:config|saved|loaded)\\.' + key + '\\b'), key);
  assert.doesNotMatch(main, /(?:config|saved|loaded)\.memory\b/);
});

test('abrir por engano uma versão antiga depois desta não religa nada: o arquivo leva as opções de fábrica dela como desligadas', () => {
  const saved = JSON.parse(JSON.stringify(paraGravar(OLD())));
  // As regras de leitura da 1.4.0-beta.1 (src/main.js de 63c83b2), onde o ausente vale ligado.
  const old14 = {
    memoria: saved.memory && typeof saved.memory === 'object' ? saved.memory.enabled !== false : true,
    sniper: Array.isArray(saved.sniper?.enabled) && saved.sniper.enabled.length === 4 ? saved.sniper.enabled.some(v => v !== false) : true,
    hunt: Array.isArray(saved.hunt?.enabled) && saved.hunt.enabled.length === 4 ? saved.hunt.enabled.some(v => v !== false) : true,
    atualizaExtensao: saved.sniper?.autoUpdate !== false || saved.hunt?.autoUpdate !== false,
    entraNaTorre: Array.isArray(saved.torreAuto?.enabled) && saved.torreAuto.enabled.some(v => v === true),
    confereTorre: Array.isArray(saved.torreAuto?.remind) && saved.torreAuto.remind.length === 4 ? saved.torreAuto.remind.some(v => v !== false) : true,
    outras: ['autoRecover', 'passeAuto', 'torreSwap', 'torreEscolha', 'huntV2', 'schedules', 'mobileActionsEnabled'].some(key => key in saved) };
  assert.deepEqual(old14, { memoria: false, sniper: false, hunt: false, atualizaExtensao: false, entraNaTorre: false, confereTorre: false, outras: false });
  // Ida e volta: o lembrete continua sendo o da pessoa, e as marcas de desligado não entram na memória desta versão.
  const again = semAutomacao(saved);
  assert.deepEqual(again.torreDia.remind, [true, false, true, true]);
  for (const key of Object.keys(DESLIGADO)) assert.equal(key in again, false, key);
  assert.equal('torreDia' in semAutomacao(paraGravar({ names: ['A', 'B', 'C', 'D'] })), false, 'a marca de desligado não vira lembrete desligado');
  assert.deepEqual([jaDesligado(saved), jaDesligado(OLD()), jaDesligado({}), jaDesligado(null)], [true, false, false, false]);
  assert.match(main, /if \(prefsLoad\.saved !== undefined && !jaDesligado\(prefsLoad\.saved\)\) \{ try \{ save\(\); \}/, 'grava já na primeira abertura, sem esperar o app fechar');
});

test('comandos antigos da tela não existem mais: a guarda recusa e o processo principal não tem o ramo', () => {
  const { allowed } = require('../src/command-guard');
  const gone = ['ultra', 'passe', 'daily', 'auto-hunt', 'auto-hunt-v2-config', 'torre-escolha', 'torre-swap', 'torre-auto', 'passe-auto', 'memory-options', 'schedule-save',
    'sniper-import', 'sniper-folder', 'sniper-enabled', 'sniper-cockpit', 'sniper-copy', 'hunt-import', 'hunt-enabled', 'mobile-actions-opt-in'];
  for (const command of gone) {
    for (const value of [undefined, true, { id: 0, enabled: true }, { id: 0, item: 'torre' }]) assert.ok(!allowed('ui', command, value), command);
    assert.ok(!main.includes("command === '" + command + "'"), command + ' não tem ramo no main.js');
    assert.ok(!read('renderer.js').includes("command('" + command + "'"), command + ' não é pedido pela tela');
  }
  assert.ok(!/health-options[\s\S]{0,200}autoRecover/.test(main));
  // O que ficou no lugar só guarda o lembrete.
  for (const good of [{ id: 0, item: 'passe', remind: false }, { id: 3, item: 'torre', remind: true, hour: 17 }]) assert.ok(allowed('ui', 'daily-reminder', good));
  for (const bad of [{ id: 0, item: 'torre' }, { id: 0, item: 'torre', enabled: true }, { id: 0, item: 'torre', alvo: 10, remind: true }, { id: 0, item: 'passe', hour: 10 }, { id: 4, item: 'passe', remind: true }, { id: 0, item: 'vote', remind: true }, { id: 0, item: 'torre', hour: 24 }, null])
    assert.ok(!allowed('ui', 'daily-reminder', bad), JSON.stringify(bad));
  assert.ok(!allowed('rail', 'daily-reminder', { id: 0, item: 'passe', remind: true }));
});

test('uma semana de vigia com tudo ligado no arquivo antigo e uma conta cheia de pendências: a página só recebe as duas leituras', async () => {
  let now = Date.parse('2026-12-05T03:00:00Z');
  const touched = [], queries = new Set(), options = { ...OLD(), alerts: true, votedAt: [0, 0, 0, 0] };
  const dbg = Object.assign(new EventEmitter(), { attach() {}, detach() {}, isAttached: () => true, sendCommand: async method => { if (method !== 'Network.enable') touched.push(method); } });
  // Qualquer método fora da lista de leitura fica anotado.
  const wc = new Proxy({ debugger: dbg, isDestroyed: () => false, getURL: () => 'https://pokeidle.io/' }, { get(target, key) {
    if (key in target) return target[key];
    if (key === 'executeJavaScript') return async (script, gesture) => { queries.add(script); if (gesture) touched.push('gesto'); return script === QUERY ? 'pronto' : { inGame: true, taken: false, alert: 'aviso', vote: true, nick: 'Ash', session: { ms: 1, abates: 0 } }; };
    return (...args) => { touched.push([String(key), ...args]); };
  } });
  const accounts = () => [{ id: 0, wc }], reminders = [];
  const monitor = require('../src/monitor').createMonitor({ accounts, label: () => 'A', options: () => options, notify() {}, reload: () => touched.push('reload'), memory: () => new Map([[0, 9000]]), changed() {}, now: () => now, every: () => 0, at: () => 0, stop() {}, cancel() {},
    observe: (id, game) => torre.observe(id, game) });
  const passe = require('../src/passe').createPasse({ pages: accounts, changed() {}, now: () => now, remind: () => reminders.push('passe'), auto: () => true });
  const torre = require('../src/torre-dia').createTorreDia({ accounts, settings: () => ({ ...options.torreAuto, remindHour: 16 }), now: () => now, remind: () => reminders.push('torre'), done: { get: () => '', set() {} }, run: () => touched.push('torre') });
  monitor.attach(0, wc);
  dbg.emit('message', {}, 'Network.webSocketCreated', { requestId: 'a', url: 'wss://pokeidle.io/ws' });
  const frame = message => dbg.emit('message', {}, 'Network.webSocketFrameReceived', { requestId: 'a', response: { opcode: 1, payloadData: JSON.stringify(message) } });
  // Parada no Centro (gatilho do antigo auto-hunt) e, à noite, na Torre com escolha pendente (gatilho da troca e da escolha).
  frame({ t: 'welcome', estado: { nick: 'Ash', huntSlug: 'rota-1', noCentro: true, activeId: 1, pokemons: [{ id: 1, slot: 0, hp: 0, maxHp: 10 }, { id: 2, slot: 1, hp: 10, maxHp: 10 }] } });
  for (let hour = 0; hour < 7 * 24; hour++) {
    now += 3600000;
    frame({ t: 'estado', estado: hour % 24 === 20 ? { noCentro: false, torre: { andar: 3, alvo: 10, escolha: { tipo: 'dano', ate: now + 30000 } } } : { noCentro: true, torre: null } });
    await monitor.probeAll(); monitor.checkMemory(); await passe.refreshAll(); torre.tick();
  }
  assert.deepEqual(touched, []);
  assert.deepEqual([...queries].sort(), [PROBE, QUERY].sort());
  assert.deepEqual([reminders.filter(x => x === 'passe').length >= 6, reminders.filter(x => x === 'torre').length >= 6], [true, true], 'os lembretes continuam saindo');
});

test('as telas não oferecem função retirada', () => {
  const screens = ['index.html', 'renderer.js', 'setup-view.js', 'mobile-access-view.js', 'commands.js', 'chrome-ui.js', 'tray-menu.js', 'mobile-web/index.html', 'mobile-web/app.js'].map(read).join('\n');
  assert.doesNotMatch(screens, /Rotom Sniper|Cockpit|\/hunt|Auto-?hunt|Pegar sozinho|Entrada diária automática|Troca automática de pokémon|Escolha automática|Agenda semanal|Tentar recuperar|Liberar memória|Permitir ações|Automação do jogo|Hibernada/i);
  assert.match(read('index.html'), /O app só mostra e lembra: quem faz é você, no jogo\./);
});

test('ordem de caça disfarçada (maiúsculas, nome codificado, repetida, no valor ou no fragmento) não passa', () => {
  const disguises = ['https://pokeidle.io/?HUNT=rota-9', 'https://pokeidle.io/?Hunt=rota-9', 'https://pokeidle.io/?%68unt=rota-9',
    'https://pokeidle.io/?a=1&HUNT=rota-9&hunt=b', 'https://pokeidle.io/?hunt', 'https://pokeidle.io/#/?hunt=rota-9',
    'https://beta.pokeidle.io/?lang=pt#/?hunt=x', 'https://pokeidle.io/entrar?para=%2F%3FHUNT%3Drota-9'];
  for (const url of disguises) {
    assert.equal(carriesHunt(url), true, 'detecta: ' + url);
    const clean = gameStart({ url, estritoSites: false });
    assert.equal(carriesHunt(clean), false, 'saneia: ' + url + ' -> ' + clean);
    assert.equal(semAutomacao({ url }).url, clean, 'endereço salvo fica igual ao carregamento: ' + url);
  }
  assert.equal(gameStart({ url: 'https://pokeidle.io/?HUNT=rota-9&lang=pt', estritoSites: false }), 'https://pokeidle.io/?lang=pt');
  assert.equal(gameStart({ url: 'https://pokeidle.io/#/?hunt=rota-9', estritoSites: false }), 'https://pokeidle.io/');
  assert.equal(gameStart({ url: 'https://pokeidle.io/?a=1&lang=pt', estritoSites: false }), 'https://pokeidle.io/?a=1&lang=pt', 'sem ordem, nada muda');
});

test('popup da conta vira endereço limpo: o app nega a janela e não repassa ordem nenhuma', () => {
  const wc = new EventEmitter(), links = [];
  wc.setWindowOpenHandler = fn => { wc.open = fn; };
  guardAccount(wc, { locked: () => false, strict: () => false, external: () => false,
    vote: () => false, openVote: () => {}, voteResponse: () => ({ action: 'allow' }), openLink: url => links.push(url) });
  for (const url of ['https://pokeidle.io/?hunt=rota-9', 'https://pokeidle.io/?HUNT=rota-9', 'https://pokeidle.io/#/?hunt=rota-9',
    'https://pokeidle.io/entrar?para=%2F%3FHUNT%3Drota-9', 'https://pokeidle.io/?lang=pt&hunt=x'])
    assert.equal(wc.open({ url }).action, 'deny');
  assert.deepEqual(links, ['https://pokeidle.io/', 'https://pokeidle.io/', 'https://pokeidle.io/', 'https://pokeidle.io/entrar', 'https://pokeidle.io/']);
});

test('abrir link por dentro da conta (popup, botão direito): o jogo recebe o endereço limpo, nunca a ordem', async () => {
  const start = main.indexOf('async function openAccountLink');
  const body = main.slice(start, main.indexOf('\n}', start) + 2) + ';openAccountLink(0, url)';
  const loaded = [], sent = [];
  const context = (browser, url) => ({ url, gate: { locked: false }, closing: false,
    accounts: [{ view: { webContents: { loadURL: async u => loaded.push(u) } } }],
    webURL: require('../src/browser-links').webURL, accountURL, openAddress, isVoteURL: () => false,
    config: { estritoSites: false, browsers: [browser] }, appLog: { warn() {} }, publish() {},
    browsers: [], shell: {}, openBrowserLink: async u => sent.push(u) });
  for (const [url, browser] of [
    ['https://pokeidle.io/?hunt=rota-9', 'internal'],
    ['https://pokeidle.io/?hunt=rota-9', 'firefox'],
    ['https://pokeidle.io/?HUNT=rota-9#/?hunt=x', 'internal'],
    ['https://pokeidle.io/entrar?para=%2F%3FHUNT%3Drota-9', 'internal']
  ]) await vm.runInNewContext(body, context(browser, url));
  assert.deepEqual(loaded, ['https://pokeidle.io/', 'https://pokeidle.io/', 'https://pokeidle.io/entrar'], 'interno carrega limpo (o firefox vai para o navegador)');
  assert.deepEqual(sent, ['https://pokeidle.io/'], 'externo recebe o endereço limpo');
});

test('endereço que o app repassa: do jogo sai limpo (só servidor e caminho); login, voto e outros sites ficam como estão', () => {
  const cases = [
    ['https://pokeidle.io/?hunt=rota-9', 'https://pokeidle.io/'],
    ['https://beta.pokeidle.io/torre?hunt=1&x=2#?hunt=3', 'https://beta.pokeidle.io/torre'],
    ['https://pokeidle.io/?lang=pt', 'https://pokeidle.io/'],
    ['https://pokeidle.io/entrar?para=https%3A%2F%2Fpokeidle.io%2F%3Fhunt%3Drota-9', 'https://pokeidle.io/entrar'],
    ['https://idlehub.io/votar/pokeidle-io?jogador=Nick', 'https://idlehub.io/votar/pokeidle-io?jogador=Nick'],
    ['https://accounts.google.com/o/oauth2/auth?state=xyz', 'https://accounts.google.com/o/oauth2/auth?state=xyz'],
    ['https://outro.example/pagina?a=1', 'https://outro.example/pagina?a=1'],
    ['lixo', 'lixo']
  ];
  for (const [raw, clean] of cases) assert.equal(openAddress(raw), clean, raw);
});
