// Estrutura e contrato da tela dos avisos de fim de live oficial (Windows e celular).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '../src/index.html'), 'utf8');
const renderer = fs.readFileSync(path.join(__dirname, '../src/renderer.js'), 'utf8');
const health = html.split('id="health-panel"')[1].split('</section>')[0];
const label = 'Live oficial terminou';
const note = 'só aparece quando o jogo confirma que a live oficial acabou';

test('o renderer oferece o aviso de fim de live nas opções do Windows e do celular', () => {
  const notify = renderer.match(/const NOTIFY_LABELS = \{([^\n]+)\};/)?.[1] ?? '';
  const remote = renderer.match(/const REMOTE_LABELS = \{([^\n]+)\};/)?.[1] ?? '';
  assert.match(notify, new RegExp("liveEnded: '" + label + "'"), 'NOTIFY_LABELS tem liveEnded');
  assert.match(remote, new RegExp("liveEnded: '" + label + "'"), 'REMOTE_LABELS tem liveEnded');
  assert.match(notify, /lives: 'Live oficial começou'/, 'lives continua para o início da live');
  assert.match(remote, /lives: 'Live oficial'/, 'lives continua para o início da live no celular');
  // Os dois mapas alimentam os mesmos laços genéricos e comandos do contrato.
  assert.match(renderer, /command\('notify-options', \{ \[key\]: input\.checked \}\)/);
  assert.match(renderer, /command\('remote-options', \{ types: \{ \[key\]: input\.checked \} \}\)/);
});

test('os avisos começam desligados na tela quando a preferência é false', () => {
  assert.match(renderer, /input\.checked = state\.notify\[input\.dataset\.key\] === true;/,
    'o Windows só marca o que estiver ligado de verdade (liveEnded e lives nascem false)');
  assert.match(renderer, /input\.checked = r\.types\[input\.dataset\.key\] === true;/,
    'o celular só marca o que estiver ligado de verdade');
});

test('os dois blocos explicam, em português simples, que o aviso depende da confirmação do jogo', () => {
  const windowsCard = health.split('id="notify-options"')[1].split('id="notify-test"')[0];
  const remoteCard = health.split('id="remote-types"')[1].split('id="rules-card"')[0];
  assert.ok(health.includes(label), 'texto do aviso na seção Avisos');
  assert.ok(windowsCard.includes(note), 'explicação no bloco de notificações do Windows');
  assert.ok(remoteCard.includes(note), 'explicação no bloco de avisos no celular');
  assert.doesNotMatch(health, /innerHTML|style="|onclick=|on\w+="/i, 'sem HTML montado e sem código ou estilo inline');
});

test('CSP intacta, sem estilo inline e sem innerHTML novo', () => {
  assert.equal(html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1],
    "default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'");
  assert.doesNotMatch(html, /style="|onclick=/i);
  assert.equal((renderer.match(/innerHTML/g) ?? []).length, 1, 'continua sendo o único innerHTML do renderer');
});
