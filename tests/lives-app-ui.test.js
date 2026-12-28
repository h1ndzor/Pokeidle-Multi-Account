// Verifica a tela de Lives no app e o contrato dos comandos enviados pelo renderer.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '../src/index.html'), 'utf8');
const renderer = fs.readFileSync(path.join(__dirname, '../src/renderer.js'), 'utf8');
const { configFrom, viewOf, createLivesListView, statusText, platformName, pointsText, timeText } = require('../src/lives-app-view');
const WARNING = 'Os pontos podem não ser creditados. Use uma conta de teste primeiro.';
const RISK = 'Automatizar as lives pode violar os termos da Twitch e da Kick e colocar sua conta em risco.';
const FIELDS = ['acceptedRisk', 'enabled', 'maxTwitch', 'maxKick', 'quality160', 'saveData', 'hideChat',
  'memoryGuard', 'autoBau', 'mostrarPontos', 'dailyKick'];

test('a seção fica em Farming, logo após a Twitch, com os ids do contrato', () => {
  const pages = require('../src/pages');
  assert.ok(pages.groups.farming.includes('lives-app-panel'));
  assert.ok(pages.groups.farming.indexOf('lives-app-panel') === pages.groups.farming.indexOf('twitch-panel') + 1);
  const tabs = [...html.matchAll(/id="tab-([^"]+)" data-panel="([^"]+)"/g)].map(m => m[1]);
  assert.equal(tabs[tabs.indexOf('twitch') + 1], 'lives-app');
  assert.match(html, /id="tab-lives-app" data-panel="lives-app-panel"/);
  assert.match(html, /id="lives-app-panel"[^>]*aria-labelledby="tab-lives-app"[^>]*hidden/);
  const ids = ['livesAppRisk', 'livesAppEnabled', 'livesAppMaxTwitch', 'livesAppMaxKick',
    'livesAppQuality160', 'livesAppSaveData', 'livesAppHideChat', 'livesAppMemoryGuard',
    'livesAppAutoBau', 'livesAppMostrarPontos', 'livesAppDailyKick', 'livesAppLoginTwitch',
    'livesAppLoginKick', 'livesAppOpen', 'livesAppList', 'livesAppError', 'livesAppMemoryWarning'];
  for (const id of ids) assert.equal(html.split('id="' + id + '"').length - 1, 1, id + ' aparece uma única vez');
  assert.equal(html.split('id="livesAppMax"').length - 1, 0, 'o antigo seletor único de limite saiu da tela');
  const panel = html.split('id="lives-app-panel"')[1].split('</section>')[0];
  assert.equal(panel.split(WARNING).length - 1, 1);
  assert.ok(panel.indexOf(WARNING) < panel.indexOf('id="livesAppRisk"'));
  for (const text of [RISK, WARNING, 'Poupar dados', 'Bloqueia imagens sem alterar o vídeo.',
    'Ocultar o chat', 'Pode ocultar o botão do baú na página. O saldo de pontos não depende dele.',
    'Monitorar a memória', 'Recarrega lives que usam mais de 500 MB e avisa se o uso de memória do PC passar de 85%.',
    'Resgatar o Baú de pontos automaticamente', 'Mostrar o Saldo de pontos',
    'Resgatar o Daily Kick (recompensa diária da Kick)',
    'Indisponível: o app não clica no baú. O saldo de pontos continua sendo lido.',
    'Indisponível: o app não clica no Daily Reward da Kick.',
    'O uso de memória do PC passou de 85%.']) assert.ok(panel.includes(text), text);
  assert.doesNotMatch(panel, /resgatar b[oô]nus|b[oô]nus do jogo/i);
  assert.ok(panel.includes('<p id="livesAppError" role="alert"></p>'));
  assert.match(panel, /id="livesAppMemoryWarning"[^>]*hidden[^>]*>O uso de memória do PC passou de 85%\.<\/p>/);
  assert.match(panel, /id="livesAppMaxTwitch"[^>]*>[\s\S]*?value="0"[\s\S]*?value="1"[\s\S]*?value="2"[\s\S]*?<\/select>/);
  assert.match(panel, /id="livesAppMaxKick"[^>]*>[\s\S]*?value="0"[\s\S]*?value="1"[\s\S]*?value="2"[\s\S]*?value="3"[\s\S]*?value="4"[\s\S]*?<\/select>/);
  assert.doesNotMatch(panel, /\s(?:style|on\w+)\s*=|<script/i);
});

test('tudo começa desligado e desativado até aceitar o risco e ligar', () => {
  const panel = html.split('id="lives-app-panel"')[1].split('</section>')[0];
  for (const id of ['livesAppEnabled', 'livesAppMaxTwitch', 'livesAppMaxKick', 'livesAppQuality160',
    'livesAppSaveData', 'livesAppHideChat', 'livesAppMemoryGuard', 'livesAppAutoBau',
    'livesAppMostrarPontos', 'livesAppDailyKick', 'livesAppLoginTwitch', 'livesAppLoginKick', 'livesAppOpen']) {
    const tag = panel.match(new RegExp('<[^>]*id="' + id + '"[^>]*>'))?.[0] ?? '';
    assert.ok(tag, id + ' existe');
    assert.match(tag, /\bdisabled\b/, id + ' começa desativado');
    assert.doesNotMatch(tag, /\bchecked\b/, id + ' começa desligado');
  }
  const risk = panel.match(/<[^>]*id="livesAppRisk"[^>]*>/)?.[0] ?? '';
  assert.doesNotMatch(risk, /\bdisabled\b/);
  assert.doesNotMatch(risk, /\bchecked\b/);
});

test('a configuração sempre leva os 11 campos do contrato e exige risco para ligar', () => {
  assert.deepEqual(Object.keys(configFrom()).sort(), [...FIELDS].sort());
  assert.equal(Object.keys(configFrom()).length, 11);
  assert.deepEqual(configFrom(), { acceptedRisk: false, enabled: false, maxTwitch: 1, maxKick: 1,
    quality160: false, saveData: false, hideChat: false, memoryGuard: false,
    autoBau: false, mostrarPontos: false, dailyKick: false });
  const allOn = { acceptedRisk: true, enabled: true, maxTwitch: 2, maxKick: 4, quality160: true,
    saveData: true, hideChat: true, memoryGuard: true, autoBau: true, mostrarPontos: true, dailyKick: true };
  assert.deepEqual(configFrom(allOn), { ...allOn, autoBau: false, dailyKick: false });
  assert.deepEqual(configFrom({ acceptedRisk: 1, enabled: true, maxTwitch: 3, maxKick: '4', quality160: 'sim',
    autoBau: true, max: 2 }),
  { acceptedRisk: false, enabled: false, maxTwitch: 1, maxKick: 1, quality160: false, saveData: false,
    hideChat: false, memoryGuard: false, autoBau: false, mostrarPontos: false, dailyKick: false });
  assert.equal('max' in configFrom({ acceptedRisk: true, enabled: true, max: 2 }), false);
  const zero = configFrom({ acceptedRisk: true, enabled: true, maxTwitch: 0, maxKick: 0 });
  assert.equal(zero.maxTwitch, 0);
  assert.equal(zero.maxKick, 0);
  const off = configFrom({ acceptedRisk: true, enabled: false, autoBau: true, mostrarPontos: true, dailyKick: true });
  assert.deepEqual([off.enabled, off.autoBau, off.mostrarPontos, off.dailyKick], [false, false, false, false]);
});

test('estado da tela traduz status, números, horário e protege campos inesperados', () => {
  assert.equal(statusText('tocando'), 'tocando');
  assert.equal(statusText('pausado'), 'pausado');
  assert.equal(statusText('mudo-no-player'), 'sem som no player');
  assert.equal(statusText('desconhecido'), 'verificando');
  assert.equal(statusText('outro'), 'verificando');
  assert.equal(platformName('twitch'), 'Twitch');
  assert.equal(platformName('kick'), 'Kick');
  assert.equal(pointsText(1234), '1 234 pontos');
  assert.equal(pointsText(1234567), '1 234 567 pontos');
  assert.equal(pointsText(0), '0 pontos');
  assert.equal(pointsText(null), '—');
  assert.equal(pointsText('1234'), '—');
  const when = new Date(2026, 0, 1, 9, 5).toISOString();
  assert.equal(timeText(when), '09:05');
  assert.equal(timeText('não é data'), '');
  assert.equal(timeText(null), '');
  const view = viewOf({ acceptedRisk: true, enabled: true, maxTwitch: 2, maxKick: 4, quality160: true,
    saveData: true, hideChat: true, memoryGuard: true, autoBau: true, mostrarPontos: true, dailyKick: true,
    memoryWarning: true, error: 'Aumente o limite de uma plataforma com live ativa.',
    lives: [{ platform: 'twitch', channel: 'abc', status: 'mudo-no-player', pontos: 1234, bauPronto: true,
      ultimoResgate: when, erro: '', token: 'segredo' },
    { platform: 'kick', channel: 'xyz', status: 'tocando', pontos: '9', bauPronto: 'sim',
      ultimoResgate: 'x', erro: 'Daily Kick: ação pausada após 3 falhas.' },
    { platform: 'outra', channel: 'x', status: 'tocando' }] });
  assert.equal(view.canUse, true);
  assert.equal(view.autoBau, false);
  assert.equal(view.dailyKick, false);
  assert.equal(view.mostrarPontos, true);
  assert.equal(view.memoryWarning, true);
  assert.equal(view.error, 'Aumente o limite de uma plataforma com live ativa.');
  assert.equal(view.swap, null);
  assert.equal(view.favorites, null);
  assert.deepEqual(view.lives, [
    { platform: 'twitch', channel: 'abc', status: 'mudo-no-player', pontos: 1234, bauPronto: true,
      ultimoResgate: when, erro: '', seletorNaoEncontrado: false,
      favorito: false, seguindo: 'desconhecido', seguido: false },
    { platform: 'kick', channel: 'xyz', status: 'tocando', pontos: null, bauPronto: false,
      ultimoResgate: null, erro: 'Daily Kick: ação pausada após 3 falhas.', seletorNaoEncontrado: false,
      favorito: false, seguindo: 'desconhecido', seguido: false }]);
  assert.doesNotMatch(JSON.stringify(view), /segredo/);
  assert.deepEqual(viewOf({ acceptedRisk: false, enabled: true }).lives, []);
  assert.equal(viewOf({ acceptedRisk: true, enabled: true, memoryWarning: 'sim' }).memoryWarning, false);
});

test('estado da tela repassa o seletor não encontrado e as duas mensagens de fechamento', () => {
  const view = viewOf({ acceptedRisk: true, enabled: true,
    error: 'A live fechou ou travou depois de abrir.', lives: [
      { platform: 'kick', channel: 'a', status: 'tocando', seletorNaoEncontrado: true, erro: 'Baú: botão não encontrado em 3 buscas seguidas. Pode não haver prêmio agora.' },
      { platform: 'twitch', channel: 'b', status: 'tocando', seletorNaoEncontrado: 'sim' }] });
  assert.equal(view.error, 'A live fechou ou travou depois de abrir.');
  assert.deepEqual(view.lives.map(live => live.seletorNaoEncontrado), [true, false]);
  assert.equal(viewOf({ error: 'Não foi possível abrir a live. Sem resposta. Tente abrir de novo.' }).error,
    'Não foi possível abrir a live. Sem resposta. Tente abrir de novo.');
});

test('o renderer usa o contrato de comandos e não cria innerHTML novo', () => {
  const start = renderer.indexOf('// Lives no app:');
  const end = renderer.indexOf('// Objetivos usam os comandos existentes;', start);
  assert.ok(start > 0 && end > start, 'o bloco de Lives no app existe');
  const block = renderer.slice(start, end);
  assert.match(block, /command\('lives-app-config', window\.PokeLivesApp\.configFrom\(\{ \.\.\.livesAppState, \.\.\.patch \}\)\)/);
  assert.match(block, /livesAppRisk\.onchange = \(\) => livesAppConfig\(\{ acceptedRisk:/);
  assert.match(block, /livesAppEnabled\.onchange = \(\) => livesAppConfig\(\{ enabled:/);
  assert.match(block, /livesAppMaxTwitch\.onchange = \(\) => livesAppConfig\(\{ maxTwitch: Number\(livesAppMaxTwitch\.value\) \}\)/);
  assert.match(block, /livesAppMaxKick\.onchange = \(\) => livesAppConfig\(\{ maxKick: Number\(livesAppMaxKick\.value\) \}\)/);
  for (const field of ['quality160', 'saveData', 'hideChat', 'memoryGuard', 'autoBau', 'mostrarPontos', 'dailyKick']) {
    assert.ok(block.includes(`'${field}'`), field);
  }
  assert.match(block, /livesAppAutoBau\.disabled = true/);
  assert.match(block, /livesAppDailyKick\.disabled = true/);
  assert.doesNotMatch(block, /\bmax:\s*livesAppMax/);
  assert.match(block, /command\('lives-app-login', 'twitch'\)/);
  assert.match(block, /command\('lives-app-login', 'kick'\)/);
  assert.match(block, /command\('lives-app-open'\)/);
  assert.doesNotMatch(block, /innerHTML|outerHTML|insertAdjacentHTML|\.style\b|setAttribute\('style'|onclick=/);
  assert.match(renderer, /renderTwitch\(state\.twitch\);\n  renderLivesApp\(state\);/);
  assert.equal((renderer.match(/innerHTML/g) ?? []).length, 1, 'continua sendo o único innerHTML do renderer');
  assert.equal((html.match(/innerHTML/g) ?? []).length, 0);
  assert.doesNotMatch(html, /style="|onclick=/i);
  const module = fs.readFileSync(path.join(__dirname, '../src/lives-app-view.js'), 'utf8');
  assert.match(module, /command\(action, \{ platform: live\.platform, channel: live\.channel \}\)/);
  assert.match(module, /actionButton\('Fechar', 'lives-app-close', live\)/);
  assert.match(module, /actionButton\('Recarregar', 'lives-app-reload', live\)/);
});

test('o renderer entrega a lista ao módulo de Lives, sem innerHTML novo', () => {
  const start = renderer.indexOf('// Lives no app:');
  const end = renderer.indexOf('// Objetivos usam os comandos existentes;', start);
  const block = renderer.slice(start, end);
  assert.match(block, /window\.PokeLivesApp\.createLivesListView\(\{ document, command \}\)/);
  assert.match(block, /livesAppList\.render\(livesAppControl\('livesAppList'\), view\.lives\);/);
  assert.match(block, /livesAppControl\('livesAppMemoryWarning'\)\.hidden = !view\.memoryWarning/);
  assert.match(html, /<div id="livesAppList" tabindex="-1"><\/div>/, 'a lista pode receber o foco quando a live focada fecha');
  assert.doesNotMatch(block, /innerHTML|outerHTML|insertAdjacentHTML|\.style\b|setAttribute\('style'/);
});

// DOM falso que imita o browser: remover o elemento focado joga o foco para fora,
// e focus() devolve o foco ao elemento. Nada de HTML interpretado nem estilo inline.
function fakeLivesList() {
  const document = { activeElement: null };
  class Element {
    constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this.textContent = ''; this.className = ''; this.hidden = false; this.parentNode = null; }
    append(...nodes) { for (const node of nodes) node.parentNode = this; this.children.push(...nodes); }
    replaceChildren(...nodes) {
      const old = this.children;
      for (const child of old) child.parentNode = null;
      if (old.some(child => child === document.activeElement || child.contains(document.activeElement))) document.activeElement = null;
      for (const node of nodes) node.parentNode = this;
      this.children = nodes;
    }
    contains(node) { return this === node || this.children.some(child => child.contains(node)); }
    setAttribute(key, value) { if (key === 'style') throw Error('proibido'); this.attrs[key] = value; }
    focus() { document.activeElement = this; }
    set innerHTML(_) { throw Error('proibido'); }
    set outerHTML(_) { throw Error('proibido'); }
    insertAdjacentHTML() { throw Error('proibido'); }
  }
  document.createElement = tag => new Element(tag);
  const list = document.createElement('div'), calls = [];
  const view = createLivesListView({ document, command: (name, value) => { calls.push([name, value]); return true; } });
  const all = node => [node, ...node.children.flatMap(all)];
  return { document, list, calls, view, elements: () => all(list).slice(1) };
}
const liveUi = (extra = {}) => ({ platform: 'twitch', channel: 'abc', status: 'tocando', pontos: 1234,
  bauPronto: true, ultimoResgate: new Date(2026, 0, 1, 9, 5).toISOString(), erro: '', seletorNaoEncontrado: false, ...extra });

test('a lista mostra os dados de cada live e os botões mandam o comando da live certa', () => {
  const { document, list, calls, view, elements } = fakeLivesList();
  view.render(list, [liveUi(), liveUi({ platform: 'kick', channel: 'xyz', pontos: null, bauPronto: false,
    ultimoResgate: null, erro: 'Daily Kick: ação pausada após 3 falhas.', seletorNaoEncontrado: true })]);
  assert.equal(list.children.length, 2);
  const texts = elements().filter(node => node.textContent).map(node => node.textContent);
  for (const text of ['Twitch · abc', 'tocando', '1 234 pontos', 'baú pronto', 'último resgate: 09:05',
    'Kick · xyz', '—', 'Daily Kick: ação pausada após 3 falhas.', 'recompensa não encontrada']) {
    assert.ok(texts.includes(text), text);
  }
  const missing = elements().filter(node => node.className === 'lives-app-missing');
  assert.deepEqual(missing.map(node => node.hidden), [true, false], 'só a live sem botão mostra o estado');
  assert.ok(elements().filter(node => node.className === 'lives-app-live-error').every(node => node.attrs.role === 'status'));
  const buttons = elements().filter(node => node.tag === 'button');
  assert.deepEqual(buttons.map(button => button.textContent), ['Marcar favorito', 'Fechar', 'Recarregar', 'Marcar favorito', 'Fechar', 'Recarregar']);
  assert.equal(buttons[0].attrs['aria-label'], 'Marcar favorito: Twitch · abc');
  assert.equal(buttons[1].attrs['aria-label'], 'Fechar live: Twitch · abc');
  assert.equal(buttons[5].attrs['aria-label'], 'Recarregar live: Kick · xyz');
  buttons[0].onclick(); buttons[2].onclick(); buttons[4].onclick();
  assert.deepEqual(calls, [['lives-app-favorite', { platform: 'twitch', channel: 'abc', favorite: true }],
    ['lives-app-reload', { platform: 'twitch', channel: 'abc' }],
    ['lives-app-close', { platform: 'kick', channel: 'xyz' }]]);
  // O texto de seguimento mostra o que se sabe, sem transformar desconhecido em "não segue".
  const follows = elements().filter(node => node.className === 'lives-app-follow').map(node => node.textContent);
  assert.deepEqual(follows, ['desconhecido (não confirmado)', 'desconhecido (não confirmado)']);
  assert.equal(document.activeElement, null, 'desenhar não mexe no foco');
});

test('estado repetido não recria as linhas nem perde o foco', () => {
  const { document, list, view, elements } = fakeLivesList();
  view.render(list, [liveUi()]);
  const row = list.children[0], close = elements().find(node => node.tag === 'button');
  close.focus();
  view.render(list, [liveUi({ pontos: 2222, bauPronto: false, erro: 'Baú: falha temporária.' })]);
  assert.equal(list.children[0], row, 'a mesma live continua no mesmo nó');
  assert.equal(document.activeElement, close, 'o foco fica no mesmo botão');
  const texts = elements().filter(node => node.textContent).map(node => node.textContent);
  assert.ok(texts.includes('2 222 pontos') && texts.includes('Baú: falha temporária.'));
  assert.ok(!texts.includes('baú pronto'));
});

test('quando outra live entra, o foco volta ao botão equivalente da live que estava focada', () => {
  const { document, list, view, elements } = fakeLivesList();
  view.render(list, [liveUi(), liveUi({ channel: 'segunda' })]);
  const before = elements().filter(node => node.tag === 'button');
  before[5].focus(); // Recarregar da segunda live
  assert.equal(document.activeElement, before[5]);
  view.render(list, [liveUi({ channel: 'nova' }), liveUi(), liveUi({ channel: 'segunda' })]);
  const after = elements().filter(node => node.tag === 'button');
  assert.notEqual(after[0], before[0], 'as linhas foram recriadas');
  assert.equal(document.activeElement, after[8], 'o foco foi para o Recarregar da mesma live');
  assert.equal(document.activeElement.textContent, 'Recarregar');
  assert.equal(document.activeElement.attrs['aria-label'], 'Recarregar live: Twitch · segunda');
});

test('se a live focada fechar, o foco vai para a lista; foco fora da lista não é roubado', () => {
  const { document, list, view, elements } = fakeLivesList();
  view.render(list, [liveUi(), liveUi({ channel: 'segunda' })]);
  const before = elements().filter(node => node.tag === 'button');
  before[0].focus(); // Fechar da primeira live
  view.render(list, [liveUi({ channel: 'segunda' })]);
  assert.equal(document.activeElement, list, 'a live saiu: o foco fica na lista, não no body');
  assert.equal(list.children.length, 1);
  // Foco em outro lugar do app: reconstruir a lista não o tira de lá.
  const outside = { focus() { document.activeElement = this; } };
  outside.focus();
  view.render(list, [liveUi({ channel: 'terceira' }), liveUi({ channel: 'segunda' })]);
  assert.equal(document.activeElement, outside);
});

test('estado de seguir: leitura da página, favorito manual e desconhecido', () => {
  const { viewOf: view, followText } = require('../src/lives-app-view');
  const base = { acceptedRisk: true, enabled: true, swap: 'auto', favorites: ['twitch:abc'] };
  const um = extra => view({ ...base, lives: [{ platform: 'twitch', channel: 'abc', status: 'tocando', ...extra }] });
  const [a] = um({ favorito: true, seguindo: 'desconhecido' }).lives;
  assert.deepEqual([a.favorito, a.seguindo, a.seguido], [true, 'desconhecido', true]);
  assert.equal(followText(a), 'seguida (favorito)');
  const [b] = view({ ...base, favorites: [], lives: [{ platform: 'twitch', channel: 'abc', seguindo: 'sim' }] }).lives;
  assert.deepEqual([b.favorito, b.seguindo, b.seguido], [false, 'sim', true]);
  assert.equal(followText(b), 'seguindo (página)');
  const [c] = view({ ...base, favorites: [], lives: [{ platform: 'twitch', channel: 'abc', seguindo: 'nao' }] }).lives;
  assert.equal(followText(c), 'não segue (página)');
  const [d] = view({ ...base, favorites: [], lives: [{ platform: 'twitch', channel: 'abc', seguindo: 'outro' }] }).lives;
  assert.deepEqual([d.seguindo, d.seguido], ['desconhecido', false]);
  assert.equal(followText(d), 'desconhecido (não confirmado)');
  // Sem os campos novos (app Electron), o cartão de troca não aparece: swap fica nulo.
  assert.equal(view({ acceptedRisk: true, enabled: true }).swap, null);
  assert.equal(view({ acceptedRisk: true, enabled: true, swap: 'notify' }).swap, 'notify');
});

test('o botão de favorito alterna e usa o estado atual da live, e o seletor manda o modo de troca', () => {
  const { document, list, calls, view, elements } = fakeLivesList();
  view.render(list, [liveUi({ favorito: true, seguindo: 'desconhecido', seguido: true })]);
  const fav = elements().find(node => node.tag === 'button');
  assert.equal(fav.textContent, 'Desmarcar favorito');
  fav.onclick();
  assert.deepEqual(calls.pop(), ['lives-app-favorite', { platform: 'twitch', channel: 'abc', favorite: false }]);
  view.render(list, [liveUi({ favorito: false, seguindo: 'sim', seguido: true })]);
  assert.equal(fav.textContent, 'Marcar favorito');
  fav.onclick();
  assert.deepEqual(calls.pop(), ['lives-app-favorite', { platform: 'twitch', channel: 'abc', favorite: true }]);
  assert.match(renderer, /livesAppSwap\.onchange = \(\) => command\('lives-app-swap', livesAppSwap\.value\)/);
  assert.match(html, /id="livesAppSwap"[^>]*>.*value="auto"[^>]*>.*value="notify"/);
  assert.match(html, /id="livesAppSwap"[^>]*\bdisabled\b/);
});
