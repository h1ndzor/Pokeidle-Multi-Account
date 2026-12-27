const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { allowed } = require('../src/command-guard');
const { accountURL, configAddress, gameStart, guardAccount, openAddress, savedAddress, GAME_HOME } = require('../src/site-policy');

test('preferência booleana só pela UI principal desbloqueada', () => {
  for (const v of [false,true,{},1,'true',null,undefined]) {
    assert.equal(allowed('ui','estrito-sites',v), typeof v === 'boolean');
    assert.ok(!allowed('ui','estrito-sites',v,true));
    assert.ok(!allowed('rail','estrito-sites',v));
  }
});
test('página de conta: o endereço limpo do jogo por qualquer forma, ou provedor de login em https padrão', () => {
  for (const host of ['pokeidle.io','beta.pokeidle.io']) {
    for (const url of ['https://' + host + '/login', 'http://' + host, 'http://' + host + '/?hunt=x', 'https://' + host + ':8443/?hunt=x',
      'https://user@' + host, 'https://' + host + './?hunt=x', 'HTTPS://' + host.toUpperCase() + '/', 'https://' + host + '/?hunt=x'])
      assert.ok(accountURL(url), 'destino do jogo, por qualquer forma: ' + url);
    for (const url of ['https://' + host + '.example', 'https://' + host + '.evil.example', 'https://' + host + 'evil.example'])
      assert.ok(!accountURL(url), 'fora do jogo: ' + url);
  }
  for (const host of ['accounts.google.com','discord.com','kick.com','www.twitch.tv','twitch.tv','passport.twitch.tv','id.twitch.tv']) {
    assert.ok(accountURL('https://' + host + '/login'));
    for (const url of ['http://' + host, 'https://' + host + '.example', 'https://user@' + host, 'https://' + host + ':81']) assert.ok(!accountURL(url));
  }
  for (const url of ['https://other.example','https://other.discord.com']) {
    assert.ok(!accountURL(url));
    assert.equal(gameStart({url}), url);
    assert.equal(gameStart({url,estritoSites:true}), GAME_HOME);
  }
  for (const url of ['javascript:void(0)','about:blank','lixo','',null,7,'https://pokeidle.io.evil.example/?hunt=x','https://usuario:senha@outro.example']) {
    assert.ok(!accountURL(url));
    assert.equal(gameStart({url}), GAME_HOME, 'na dúvida, o carregamento usa o endereço limpo do jogo: ' + String(url));
    assert.equal(gameStart({url,estritoSites:true}), GAME_HOME);
  }
});
test('endereço salvo e digitado usam a mesma função única: jogo vira https://pokeidle.io limpo; na dúvida, não abre', () => {
  const game = ['https://pokeidle.io/?hunt=rota-9', 'http://pokeidle.io/?hunt=rota-9', 'pokeidle.io/torre', 'www.pokeidle.io',
    'https://pokeidle.io./?hunt=x', 'https://pokeidle.io../', 'https://pokeidle.io:8443/?hunt=x', 'HTTPS://POKEIDLE.IO/?HUNT=x',
    'https://user:senha@pokeidle.io/x', 'https://%70okeidle.io/?hunt=x', 'https://pokeidle%2eio/?x=1', 'https://pokeidle。io/?x=1',
    'https://pokeidle.io/%3Fhunt%3Dx', 'https://beta.pokeidle.io/torre?lang=pt', '//pokeidle.io/?hunt=x'];
  for (const raw of [...game, 'https://pokeidle.io', 'https://pokeidle.io/']) {
    const clean = raw === 'https://pokeidle.io' ? 'https://pokeidle.io' : raw === 'https://pokeidle.io/' ? 'https://pokeidle.io/' : GAME_HOME;
    assert.equal(savedAddress(raw), clean, 'salvo: ' + raw);
    assert.equal(configAddress(raw, false), clean, 'digitado: ' + raw);
    assert.equal(configAddress(raw, true), clean, 'digitado no estrito: ' + raw);
    assert.equal(gameStart({ url: raw, estritoSites: true }), clean, 'carregado no estrito: ' + raw);
  }
  assert.equal(savedAddress('https://outro.example/pagina?a=1'), 'https://outro.example/pagina?a=1');
  assert.equal(configAddress('https://outro.example/pagina?a=1', false), 'https://outro.example/pagina?a=1');
  assert.throws(() => configAddress('https://outro.example/', true), /modo estrito/);
  for (const raw of ['http://outro.example/?x=1', 'https://usuario:senha@outro.example/', 'https://pokeidle.io.evil.example/?hunt=x',
    'https://evil-pokeidle.io/', 'javascript:alert(1)', 'file:///C:/x', 'about:blank', 'lixo', '', null, undefined, 7, {}]) {
    assert.equal(savedAddress(raw), null, 'salvo, dúvida ou fora do https: ' + String(raw));
    assert.throws(() => configAddress(raw, false), /HTTPS válido/, 'digitado, dúvida: ' + String(raw));
  }
  assert.equal(openAddress('https://pokeidle.io.evil.example/?hunt=x'), null);
});
test('política dinâmica da conta intercepta navegação, redirecionamento principal e janela', () => {
  const wc = new EventEmitter(), links = [], votes = [];
  const other = 'https://other.example', vote = 'https://idlehub.io/votar/x';
  wc.setWindowOpenHandler = fn => { wc.open = fn; };
  let strict = false;
  guardAccount(wc, { locked: () => false, strict: () => strict, external: () => false,
    vote: url => url === vote, openVote: url => votes.push(url), voteResponse: () => ({action:'allow'}),
    openLink: url => links.push(url) });
  function blocked(event,url,isMainFrame=true) {
    let stop = false;
    wc.emit(event,{url,isMainFrame,preventDefault(){stop=true;}},url);
    return stop;
  }
  for (const event of ['will-navigate','will-redirect']) {
    strict = false;
    assert.ok(!blocked(event, other));
    strict = true;
    assert.ok(blocked(event, other));
    assert.ok(!blocked(event,'https://accounts.google.com'));
    assert.ok(blocked(event,'file:///x'));
  }
  assert.ok(!blocked('will-redirect',other,false));
  assert.ok(blocked('will-navigate',vote));
  assert.deepEqual(votes,[vote]);
  assert.equal(wc.open({url:vote}).action,'allow');
  assert.equal(wc.open({url:other}).action,'deny');
  assert.deepEqual(links,[other,other,other]);
});
test('janela nova do jogo: por qualquer forma só repassa https://pokeidle.io limpo; na dúvida, não repassa nada', () => {
  const wc = new EventEmitter(), links = [];
  wc.setWindowOpenHandler = fn => { wc.open = fn; };
  guardAccount(wc, { locked: () => false, strict: () => false, external: () => true,
    vote: () => false, openVote: () => {}, voteResponse: () => ({ action: 'allow' }), openLink: url => links.push(url) });
  const game = ['https://pokeidle.io/?hunt=rota-9', 'https://pokeidle.io/?HUNT=rota-9', 'https://pokeidle.io/#/?hunt=rota-9',
    'https://pokeidle.io/entrar?para=%2F%3FHUNT%3Drota-9', 'https://pokeidle.io/?lang=pt&hunt=x', 'http://pokeidle.io/?hunt=rota-9',
    'http://pokeidle.io/', 'pokeidle.io/?hunt=x', '//pokeidle.io/?hunt=x', 'www.pokeidle.io/?hunt=x', 'https://pokeidle.io./?hunt=x',
    'https://pokeidle.io:8443/?hunt=x', 'HTTPS://POKEIDLE.IO/?HUNT=X', 'https://user:senha@pokeidle.io/x', 'https://%70okeidle.io/?hunt=x',
    'https://pokeidle%2eio/?x=1', 'https://pokeidle。io/?x=1', 'https://pokeidle.io/%3Fhunt%3Dx', 'https://beta.pokeidle.io/torre?lang=pt'];
  for (const url of game) assert.equal(wc.open({ url }).action, 'deny');
  assert.deepEqual(links, game.map(() => GAME_HOME), 'toda forma do jogo sai limpa');
  links.length = 0;
  for (const url of ['https://pokeidle.io.evil.example/?hunt=x', 'https://evil-pokeidle.io/', 'javascript:alert(1)', 'about:blank', 'lixo'])
    assert.equal(wc.open({ url }).action, 'deny');
  assert.deepEqual(links, [], 'na dúvida, não abre nada');
});

test('abertura programática: interno bloqueia sem expor URL; externo usa a escolha da conta', async () => {
  const main = require('node:fs').readFileSync(require.resolve('../src/main'),'utf8');
  const start = main.indexOf('async function openAccountLink');
  for (const browser of ['internal','firefox']) {
    const calls = [], url = 'https://outside.example/x';
    await require('node:vm').runInNewContext(main.slice(start,main.indexOf('\n}',start)+2)+';openAccountLink(0,url)',{
      url, gate:{}, closing:false, accounts:[{view:{webContents:{loadURL:()=>calls.push('load')}}}],
      webURL:require('../src/browser-links').webURL, accountURL, openAddress, isVoteURL: () => false, config:{estritoSites:true,browsers:[browser]},
      appLog:{warn:(_,s)=>calls.push(s)}, publish(){}, browsers:[], shell:{}, openBrowserLink:(_,b)=>calls.push(b)
    });
    assert.deepEqual(calls,[browser === 'internal' ? 'Link bloqueado pelo modo estrito de sites.' : browser]);
  }
});
