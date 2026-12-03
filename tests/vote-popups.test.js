const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

// vote-popups.js importa o Electron; aqui só a validação de URL interessa.
const originalLoad = Module._load;
Module._load = function (request, ...rest) { return request === 'electron' ? {} : originalLoad.call(this, request, ...rest); };
const { isVoteURL } = require('../src/vote-popups');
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
