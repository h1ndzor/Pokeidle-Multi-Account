const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { allowed } = require('../src/command-guard');
const { accountURL, gameStart, guardAccount, openAddress } = require('../src/site-policy');

test('preferência booleana só pela UI principal desbloqueada', () => {
  for (const v of [false,true,{},1,'true',null,undefined]) {
    assert.equal(allowed('ui','estrito-sites',v), typeof v === 'boolean');
    assert.ok(!allowed('ui','estrito-sites',v,true));
    assert.ok(!allowed('rail','estrito-sites',v));
  }
});
test('HTTPS padrão, hosts exatos de login ou domínio do jogo; base salva não burla a política', () => {
  for (const host of ['pokeidle.io','beta.pokeidle.io','accounts.google.com','discord.com','kick.com',
    'www.twitch.tv','twitch.tv','passport.twitch.tv','id.twitch.tv']) {
    assert.ok(accountURL('https://' + host + '/login'));
    for (const url of ['http://' + host, 'https://' + host + '.example', 'https://user@' + host, 'https://' + host + ':81']) assert.ok(!accountURL(url));
  }
  for (const url of ['https://other.example','https://other.discord.com','javascript:void(0)','about:blank']) {
    assert.ok(!accountURL(url));
    assert.equal(gameStart({url}), url);
    assert.equal(gameStart({url,estritoSites:true}), 'https://pokeidle.io');
  }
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

test('abertura programática: interno bloqueia sem expor URL; externo usa a escolha da conta', async () => {
  const main = require('node:fs').readFileSync(require.resolve('../src/main'),'utf8');
  const start = main.indexOf('async function openAccountLink');
  for (const browser of ['internal','firefox']) {
    const calls = [], url = 'https://outside.example/x';
    await require('node:vm').runInNewContext(main.slice(start,main.indexOf('\n}',start)+2)+';openAccountLink(0,url)',{
      url, gate:{}, closing:false, accounts:[{view:{webContents:{loadURL:()=>calls.push('load')}}}],
      webURL:require('../src/browser-links').webURL, accountURL, openAddress, config:{estritoSites:true,browsers:[browser]},
      appLog:{warn:(_,s)=>calls.push(s)}, publish(){}, browsers:[], shell:{}, openBrowserLink:(_,b)=>calls.push(b)
    });
    assert.deepEqual(calls,[browser === 'internal' ? 'Link bloqueado pelo modo estrito de sites.' : browser]);
  }
});
