// Verifica a tela de Lives no app e o contrato dos comandos enviados pelo renderer.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '../src/index.html'), 'utf8');
const renderer = fs.readFileSync(path.join(__dirname, '../src/renderer.js'), 'utf8');
const { configFrom, viewOf, statusText, platformName } = require('../src/lives-app-view');
const WARNING = 'Não sabemos se os pontos contam neste modo; use uma conta de teste primeiro.';
const RISK = 'O farming/automação pode violar os termos da Twitch e da Kick. O risco para a conta é seu.';

test('a seção fica em Farming, logo após a Twitch, com os ids do contrato', () => {
  const pages = require('../src/pages');
  assert.ok(pages.groups.farming.includes('lives-app-panel'));
  assert.ok(pages.groups.farming.indexOf('lives-app-panel') === pages.groups.farming.indexOf('twitch-panel') + 1);
  const tabs = [...html.matchAll(/id="tab-([^"]+)" data-panel="([^"]+)"/g)].map(m => m[1]);
  assert.equal(tabs[tabs.indexOf('twitch') + 1], 'lives-app');
  assert.match(html, /id="tab-lives-app" data-panel="lives-app-panel"/);
  assert.match(html, /id="lives-app-panel"[^>]*aria-labelledby="tab-lives-app"[^>]*hidden/);
  for (const id of ['livesAppRisk', 'livesAppEnabled', 'livesAppMax', 'livesAppQuality160',
    'livesAppLoginTwitch', 'livesAppLoginKick', 'livesAppOpen', 'livesAppList', 'livesAppError']) {
    assert.equal(html.split('id="' + id + '"').length - 1, 1, id + ' aparece uma única vez');
  }
  const panel = html.split('id="lives-app-panel"')[1].split('</section>')[0];
  assert.ok(panel.includes(RISK));
  assert.ok(panel.includes(WARNING));
  assert.ok(panel.includes('<p id="livesAppError" role="alert"></p>'));
  assert.match(panel, /id="livesAppMax"[^>]*>[\s\S]*?value="1"[\s\S]*?value="2"/);
  assert.doesNotMatch(panel, /\s(?:style|on\w+)\s*=|<script/i);
});

test('a configuração sempre leva os quatro campos e exige risco para ligar', () => {
  assert.deepEqual(configFrom(), { acceptedRisk: false, enabled: false, max: 1, quality160: false });
  assert.deepEqual(configFrom({ acceptedRisk: true, enabled: true, max: 2, quality160: true }),
    { acceptedRisk: true, enabled: true, max: 2, quality160: true });
  assert.deepEqual(configFrom({ acceptedRisk: 1, enabled: true, max: 3, quality160: 'sim' }),
    { acceptedRisk: false, enabled: false, max: 1, quality160: false });
  assert.deepEqual(configFrom({ acceptedRisk: false, enabled: true }), { acceptedRisk: false, enabled: false, max: 1, quality160: false });
});

test('estado da tela traduz status e protege campos inesperados', () => {
  assert.equal(statusText('tocando'), 'tocando');
  assert.equal(statusText('pausado'), 'pausado');
  assert.equal(statusText('mudo-no-player'), 'sem som no player');
  assert.equal(statusText('desconhecido'), 'verificando');
  assert.equal(statusText('outro'), 'verificando');
  assert.equal(platformName('twitch'), 'Twitch');
  assert.equal(platformName('kick'), 'Kick');
  const view = viewOf({ acceptedRisk: true, enabled: true, max: 2, quality160: true, error: 'Não foi possível abrir a live.',
    lives: [{ platform: 'twitch', channel: 'abc', status: 'mudo-no-player', token: 'segredo' },
      { platform: 'outra', channel: 'x', status: 'tocando' }] });
  assert.equal(view.canUse, true);
  assert.equal(view.error, 'Não foi possível abrir a live.');
  assert.deepEqual(view.lives, [{ platform: 'twitch', channel: 'abc', status: 'mudo-no-player' }]);
  assert.doesNotMatch(JSON.stringify(view), /segredo/);
  assert.deepEqual(viewOf({ acceptedRisk: false, enabled: true }).lives, []);
});

test('o renderer usa o contrato de comandos e não cria innerHTML novo', () => {
  const start = renderer.indexOf('// Lives no app:');
  const end = renderer.indexOf('// Objetivos usam os comandos existentes;', start);
  assert.ok(start > 0 && end > start, 'o bloco de Lives no app existe');
  const block = renderer.slice(start, end);
  assert.match(block, /command\('lives-app-config', window\.PokeLivesApp\.configFrom\(\{ \.\.\.livesAppState, \.\.\.patch \}\)\)/);
  for (const patch of ['acceptedRisk:', 'enabled:', 'max: livesAppMax.value === \'2\' ? 2 : 1', 'quality160:']) assert.ok(block.includes(patch), patch);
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

test('a lista só é recriada quando as lives mudam, preservando o foco', () => {
  const start = renderer.indexOf('// Lives no app:');
  const end = renderer.indexOf('// Objetivos usam os comandos existentes;', start);
  const block = renderer.slice(start, end);
  assert.match(block, /const key = view\.lives\.map\(live => live\.platform \+ ':' \+ live\.channel\)\.join\('\|'\);/);
  assert.match(block, /if \(key !== livesAppRowKey\) \{[\s\S]*?replaceChildren\(\.\.\.rows\);/);
  assert.match(block, /livesAppStatusCells\.get\(/);
  assert.match(block, /if \(status && status\.textContent !== text\) status\.textContent = text;/);
});
