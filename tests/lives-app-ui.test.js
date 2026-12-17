// Verifica a tela de Lives no app e o contrato dos comandos enviados pelo renderer.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '../src/index.html'), 'utf8');
const renderer = fs.readFileSync(path.join(__dirname, '../src/renderer.js'), 'utf8');
const { configFrom, viewOf, statusText, platformName, pointsText, timeText } = require('../src/lives-app-view');
const WARNING = 'Não sabemos se os pontos contam neste modo; use uma conta de teste primeiro.';
const NEW_WARNING = 'Não sabemos se os pontos contam neste modo; Twitch e Kick podem considerar isso automação. Use uma conta de teste primeiro.';
const RISK = 'O farming/automação pode violar os termos da Twitch e da Kick. O risco para a conta é seu.';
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
  for (const text of [RISK, WARNING, NEW_WARNING, 'Poupar dados', 'bloqueia imagens; não mexe no vídeo',
    'Esconder o chat', 'pode esconder também o botão do baú, então o baú automático pode deixar de funcionar',
    'Vigia de memória', 'recarrega uma live que passa de 500 MB e avisa se a memória do PC passar de 85%',
    'Pegar o baú de pontos sozinho', 'Mostrar o saldo de pontos', 'Pegar o Daily Reward da Kick',
    'A memória do computador está acima de 85%.']) assert.ok(panel.includes(text), text);
  assert.doesNotMatch(panel, /resgatar b[oô]nus|b[oô]nus do jogo/i);
  assert.ok(panel.includes('<p id="livesAppError" role="alert"></p>'));
  assert.match(panel, /id="livesAppMemoryWarning"[^>]*hidden[^>]*>A memória do computador está acima de 85%\.<\/p>/);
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
  assert.deepEqual(configFrom(allOn), allOn);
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
  assert.equal(view.memoryWarning, true);
  assert.equal(view.error, 'Aumente o limite de uma plataforma com live ativa.');
  assert.deepEqual(view.lives, [
    { platform: 'twitch', channel: 'abc', status: 'mudo-no-player', pontos: 1234, bauPronto: true,
      ultimoResgate: when, erro: '' },
    { platform: 'kick', channel: 'xyz', status: 'tocando', pontos: null, bauPronto: false,
      ultimoResgate: null, erro: 'Daily Kick: ação pausada após 3 falhas.' }]);
  assert.doesNotMatch(JSON.stringify(view), /segredo/);
  assert.deepEqual(viewOf({ acceptedRisk: false, enabled: true }).lives, []);
  assert.equal(viewOf({ acceptedRisk: true, enabled: true, memoryWarning: 'sim' }).memoryWarning, false);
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
  assert.doesNotMatch(block, /\bmax:\s*livesAppMax/);
  assert.match(block, /command\('lives-app-login', 'twitch'\)/);
  assert.match(block, /command\('lives-app-login', 'kick'\)/);
  assert.match(block, /command\('lives-app-open'\)/);
  assert.match(block, /command\('lives-app-close', \{ platform: live\.platform, channel: live\.channel \}\)/);
  assert.match(block, /command\('lives-app-reload', \{ platform: live\.platform, channel: live\.channel \}\)/);
  assert.doesNotMatch(block, /innerHTML|outerHTML|insertAdjacentHTML|\.style\b|setAttribute\('style'|onclick=/);
  assert.match(renderer, /renderTwitch\(state\.twitch\);\n  renderLivesApp\(state\);/);
  assert.equal((renderer.match(/innerHTML/g) ?? []).length, 1, 'continua sendo o único innerHTML do renderer');
  assert.equal((html.match(/innerHTML/g) ?? []).length, 0);
  assert.doesNotMatch(html, /style="|onclick=/i);
});

test('a lista mostra os dados de cada live e só é recriada quando as lives mudam, preservando o foco', () => {
  const start = renderer.indexOf('// Lives no app:');
  const end = renderer.indexOf('// Objetivos usam os comandos existentes;', start);
  const block = renderer.slice(start, end);
  assert.match(block, /const key = view\.lives\.map\(live => live\.platform \+ ':' \+ live\.channel\)\.join\('\|'\);/);
  assert.match(block, /if \(key !== livesAppRowKey\) \{[\s\S]*?replaceChildren\(\.\.\.rows\);/);
  assert.match(block, /livesAppCells\.get\(/);
  for (const cls of ['lives-app-points', 'lives-app-bau', 'lives-app-resgate', 'lives-app-live-error']) {
    assert.ok(block.includes(cls), cls);
  }
  assert.match(block, /error\.setAttribute\('role', 'status'\)/);
  assert.match(block, /livesAppSetText\(cells\.points, window\.PokeLivesApp\.pointsText\(live\.pontos\)\)/);
  assert.match(block, /live\.bauPronto \? 'baú pronto' : ''/);
  assert.match(block, /window\.PokeLivesApp\.timeText\(live\.ultimoResgate\)/);
  assert.match(block, /'último resgate: ' \+ time/);
  assert.match(block, /livesAppSetText\(cells\.error, live\.erro\)/);
  assert.match(block, /livesAppControl\('livesAppMemoryWarning'\)\.hidden = !view\.memoryWarning/);
  assert.match(block, /if \(status\.textContent !== text\) status\.textContent = text;|livesAppSetText\(cells\.status/);
});
