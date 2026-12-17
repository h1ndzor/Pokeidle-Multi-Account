const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

// vote-popups.js importa o Electron; aqui só a validação de URL interessa.
const originalLoad = Module._load;
Module._load = function (request, ...rest) { return request === 'electron' ? {} : originalLoad.call(this, request, ...rest); };
const { isVoteURL, createVotePopups } = require('../src/vote-popups');
Module._load = originalLoad;

test('reconhece a votação do IdleHub e do TopIdle', () => {
  assert.equal(isVoteURL('https://idlehub.io/votar/pokeidle-io?jogador=Nick_1'), true);
  assert.equal(isVoteURL('https://www.idlehub.io/votar/pokeidle-io'), true);
  assert.equal(isVoteURL('https://topidle.com/jogo/pokeidle-io-5f9969?playerIdentifier=P'), true);
});
test('recusa outros endereços', () => {
  for (const url of ['http://idlehub.io/votar/pokeidle-io', 'https://idlehub.io/', 'https://idlehub.io.evil.example/votar/x',
    'https://evil.example/votar/pokeidle-io', 'https://user:pass@idlehub.io/votar/x', 'javascript:alert(1)']) {
    assert.equal(isVoteURL(url), false, url);
  }
});

test('modo estrito restringe também filhos ao provedor de voto inicial e logins, sem mudar o padrão', () => {
  const { EventEmitter } = require('node:events');
  let strict = false, warnings = 0;
  const votes = createVotePopups({ strict: () => strict, watchGoogleLogin(){}, blocked: () => warnings++ });
  function popup() {
    const wc = new EventEmitter();
    wc.setWindowOpenHandler = fn => { wc.open = url => fn({url}).action; };
    return Object.assign(new EventEmitter(), { webContents:wc, setMenu(){} });
  }
  const root = popup(), child = popup();
  votes.register(root, {url:'https://idlehub.io/votar/x'});
  const other = 'https://other.example/';
  assert.equal(root.webContents.open(other),'allow');
  assert.equal(isVoteURL('https://idlehub.io:8443/votar/x',true),false);
  strict = true;
  assert.equal(root.webContents.open('https://discord.com/oauth2/authorize'),'allow');
  root.webContents.emit('did-create-window',child,{url:'https://discord.com/oauth2/authorize'});
  for (const wc of [root.webContents, child.webContents]) {
    for (const url of ['https://www.idlehub.io/retorno','https://accounts.google.com','about:blank']) assert.equal(wc.open(url),'allow');
    for (const url of [other,'https://topidle.com/jogo/x','https://idlehub.io:8443','https://idlehub.io.example']) {
      assert.equal(wc.open(url),'deny');
      for (const event of ['will-navigate','will-redirect']) {
        let blocked = false;
        wc.emit(event,{url,preventDefault(){blocked=true;}});
        assert.ok(blocked);
      }
    }
  }
  assert.equal(warnings,24);
});
