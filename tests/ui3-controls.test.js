// Estrutura e contrato dos três controles novos: modo estrito, sair das Lives e ocultar jogos.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '../src/index.html'), 'utf8');
const renderer = fs.readFileSync(path.join(__dirname, '../src/renderer.js'), 'utf8');
const readme = fs.readFileSync(path.join(__dirname, '../README.md'), 'utf8');
const { allowed } = require('../src/command-guard');
const { logoutText, viewOf, configFrom } = require('../src/lives-app-view');

const panel = id => html.split('id="' + id + '"')[1].split('</section>')[0];
const STRICT = 'Modo estrito de sites (experimental)';
const STRICT_DESC = 'Quando ligado, as contas só abrem o site do jogo e os logins conhecidos (Google, Discord, Twitch e Kick). Outros endereços são bloqueados. Se um login ou o voto não funcionar, desligue.';
const HIDDEN = 'Ocultar jogos ao minimizar ou esconder a janela (experimental)';
const HIDDEN_DESC = 'Oculta as telas das contas enquanto a janela está minimizada ou na bandeja. Pode reduzir o uso de recursos.';

test('a guarda aceita estrito-sites e hidden-economy só com booleano da interface, e lives-app-logout sem valor', () => {
  for (const command of ['estrito-sites', 'hidden-economy']) {
    assert.equal(allowed('ui', command, true), true, command + ' true');
    assert.equal(allowed('ui', command, false), true, command + ' false');
    for (const bad of [undefined, null, 'true', 1, 0, {}, []]) assert.equal(allowed('ui', command, bad), false, command + ' ' + JSON.stringify(bad));
    assert.equal(allowed('rail', command, true), false, command + ' fora da interface');
    assert.equal(allowed('ui', command, true, true), false, command + ' bloqueado');
  }
  assert.equal(allowed('ui', 'lives-app-logout', undefined), true);
  for (const bad of [true, false, 'twitch', {}, []]) assert.equal(allowed('ui', 'lives-app-logout', bad), false, JSON.stringify(bad));
  assert.equal(allowed('rail', 'lives-app-logout'), false);
});

test('modo estrito fica em Ajustes → Bloqueio, com texto e descrição do contrato', () => {
  const area = panel('password-panel');
  assert.ok(area.includes(STRICT), 'texto do modo estrito');
  assert.ok(area.includes(STRICT_DESC), 'descrição do modo estrito');
  const control = area.match(/<[^>]*id="estrito-sites"[^>]*>/)?.[0] ?? '';
  assert.match(control, /type="checkbox"/);
  assert.match(control, /\bswitch\b/);
  assert.doesNotMatch(control, /\bchecked\b/, 'começa desligado');
  assert.match(area, /id="estrito-sites-card"[\s\S]*?id="estrito-sites"/);
});

test('ocultar jogos fica junto do Modo econômico, com texto e descrição do contrato, sem seletor de FPS', () => {
  const area = panel('performance');
  assert.ok(area.includes(HIDDEN), 'texto de ocultar jogos');
  assert.ok(area.includes(HIDDEN_DESC), 'descrição de ocultar jogos');
  const economy = area.indexOf('Modo econômico (experimental)');
  const hidden = area.indexOf('id="hidden-economy"');
  assert.ok(economy > 0 && hidden > economy, 'vem logo depois do Modo econômico');
  assert.ok(hidden - economy < 900, 'no mesmo cartão do Modo econômico');
  const control = area.match(/<[^>]*id="hidden-economy"[^>]*>/)?.[0] ?? '';
  assert.match(control, /type="checkbox"/);
  assert.match(control, /\bswitch\b/);
  assert.doesNotMatch(control, /\bchecked\b/, 'começa desligado');
  assert.doesNotMatch(html, /fps/i, 'sem seletor de FPS');
});

test('Lives no app ganha o botão de sair com o texto, a descrição e o status do contrato', () => {
  const area = panel('lives-app-panel');
  assert.ok(area.includes('Sair da Twitch e da Kick'));
  assert.ok(area.includes('Apaga o login da Twitch e da Kick guardado só para as Lives no app.'));
  const button = area.match(/<button[^>]*id="livesAppLogout"[^>]*>([^<]*)<\/button>/);
  assert.ok(button);
  assert.equal(button[1], 'Sair da Twitch e da Kick');
  assert.doesNotMatch(button[0], /\bdisabled\b/, 'disponível mesmo com as Lives desligadas');
  assert.match(area, /id="livesAppLogoutStatus"[^>]*role="status"[^>]*aria-live="polite"/);
  assert.doesNotMatch(html, /style="|onclick=/i);
  for (const id of ['livesAppLogout', 'livesAppLogoutStatus', 'livesAppLogoutCard']) {
    assert.equal(html.split('id="' + id + '"').length - 1, 1, id + ' uma única vez');
  }
});

test('o renderer liga os três controles aos comandos do contrato, sem innerHTML novo nem estilo inline', () => {
  assert.equal((renderer.match(/innerHTML/g) ?? []).length, 1, 'continua sendo o único innerHTML do renderer');
  assert.doesNotMatch(renderer, /setAttribute\(['"]style['"]/);
  assert.match(renderer, /bind\(hiddenEconomy, \(\) => command\('hidden-economy', hiddenEconomy\.checked\)\)/);
  assert.match(renderer, /bind\(estritoSites, \(\) => command\('estrito-sites', estritoSites\.checked\)\)/);
  assert.match(renderer, /livesAppLogout'\)\.onclick = \(\) => command\('lives-app-logout'\)/);
  assert.doesNotMatch(renderer, /command\('lives-app-logout',/);
  assert.match(renderer, /hiddenEconomy\.checked = state\.hiddenEconomy === true/);
  assert.match(renderer, /estritoSites\.checked = state\.estritoSites === true/);
  assert.match(renderer, /livesAppControl\('livesAppLogout'\)\.disabled = view\.logoutStatus === 'clearing'/);
  assert.match(renderer, /livesAppSetText\(livesAppControl\('livesAppLogoutStatus'\), window\.PokeLivesApp\.logoutText\(view\.logoutStatus\)\)/);
  const start = renderer.indexOf('// Lives no app:');
  const end = renderer.indexOf('// Objetivos usam os comandos existentes;', start);
  const block = renderer.slice(start, end);
  assert.doesNotMatch(block, /innerHTML|outerHTML|insertAdjacentHTML|\.style\b|setAttribute\('style'/);
});

test('a tela das Lives traduz o estado de saída em português e protege valores inesperados', () => {
  assert.equal(logoutText('idle'), '');
  assert.equal(logoutText('clearing'), 'Saindo…');
  assert.equal(logoutText('done'), 'Pronto: logins apagados.');
  assert.equal(logoutText('failed'), 'Não foi possível sair. Tente de novo.');
  assert.equal(logoutText('outro'), '');
  assert.equal(viewOf({}).logoutStatus, 'idle');
  assert.equal(viewOf({ logoutStatus: 'clearing' }).logoutStatus, 'clearing');
  assert.equal(viewOf({ logoutStatus: 'done' }).logoutStatus, 'done');
  assert.equal(viewOf({ logoutStatus: 'failed' }).logoutStatus, 'failed');
  assert.equal(viewOf({ logoutStatus: 'x' }).logoutStatus, 'idle');
  assert.equal(viewOf({ error: 'Não foi possível limpar todos os dados das Lives. Tente sair novamente.' }).error,
    'Não foi possível limpar todos os dados das Lives. Tente sair novamente.');
  assert.deepEqual(Object.keys(configFrom()).length, 11, 'a configuração das Lives não ganhou campos de saída');
});

test('README traz uma frase de cada recurso', () => {
  assert.ok(readme.includes('Modo estrito de sites (experimental)'));
  assert.ok(readme.includes('Ocultar jogos ao minimizar ou esconder a janela (experimental)'));
  assert.ok(readme.includes('Sair da Twitch e da Kick'));
  assert.ok(readme.includes('oculta as telas das contas enquanto a janela está minimizada ou na bandeja'));
  assert.ok(readme.includes('apaga o login guardado só para as Lives no app'));
});
