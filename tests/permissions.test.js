const test = require('node:test');
const assert = require('node:assert/strict');
const { allowsGameCopy, installAccountPermissions } = require('../src/permissions');

const write = 'clipboard-sanitized-write';
const game = 'https://pokeidle.io';

test('só escrita sanitizada no HTTPS do jogo e subdomínios, porta padrão', () => {
  for (const url of [game, game + ':443/app', 'https://beta.pokeidle.io/app'])
    assert.equal(allowsGameCopy(write, url), true);
  for (const url of [undefined, null, '', 'inválido', 'http://pokeidle.io', 'https://example.org',
    'https://pokeidle.io.evil.com', 'https://evilpokeidle.io', 'https://x:y@pokeidle.io',
    game + ':444', 'blob:https://pokeidle.io/abc'])
    assert.equal(allowsGameCopy(write, url), false, String(url));
  for (const name of ['clipboard-read', 'deprecated-sync-clipboard-read', 'clipboard-write',
    'media', 'notifications', 'geolocation', 'unknown', undefined])
    assert.equal(allowsGameCopy(name, game), false, name);
});

test('request e check não herdam a URL da conta nem autorizam outras janelas da partição', () => {
  let request, check;
  const account = { getURL: () => game, session: {
    setPermissionRequestHandler(fn) { request = fn; },
    setPermissionCheckHandler(fn) { check = fn; }
  } };
  const main = { isMainFrame: true, requestingUrl: game + '/app' };
  installAccountPermissions(account);
  for (const [wc, name, details, allowed] of [
    [account, write, main, true], [account, 'clipboard-read', main, false],
    [account, write, undefined, false], [account, write, { ...main, isMainFrame: false }, false],
    [account, write, { ...main, requestingUrl: 'https://example.org' }, false],
    [{ ...account }, write, main, false], [null, write, main, false]
  ]) {
    const replies = [];
    request(wc, name, value => replies.push(value), details);
    assert.deepEqual(replies, [allowed]);
    assert.equal(check(wc, name, game, details), allowed);
  }
  assert.equal(check(account, write, 'https://example.org', main), false);
  assert.equal(check(account, write, game, { isMainFrame: true }), true);
  request(account, write, value => assert.equal(value, false), { isMainFrame: true });
});
