// Confere os limites da vigia com páginas e relógio de mentira.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { PARTITION, normalizeConfig, validChannel, isAllowedUrl, watchUrl, parsePoints, sanitizeReading,
  READ_SCRIPT, CLAIM_SCRIPT, validCommandConfig, createTwitchFarm } = require('../src/twitch-farm');
const empty = { playing: false, points: null, claimable: false };
const config = { enabled: true, acceptedRisk: true, channel: 'abc' };

test('só liga por opção e consentimento explícitos', () => {
  assert.equal(PARTITION, 'persist:pokeidle-twitch');
  for (const value of [undefined, [], true, 'abc', Object.create(config), { enabled: 1, acceptedRisk: 'true' }]) {
    assert.deepEqual(normalizeConfig(value), { enabled: false, acceptedRisk: false, autoClaim: false, channel: '' });
  }
  assert.equal(normalizeConfig({ enabled: true }).enabled, false);
  assert.equal(normalizeConfig({ enabled: 1, acceptedRisk: true }).enabled, false);
  assert.deepEqual(normalizeConfig({ ...config, channel: 'ABC', senha: 'fora' }), { ...config, autoClaim: false });
});

test('valida o canal antes de montar o endereço', () => {
  for (const value of ['abc', 'A_3', 'a'.repeat(25)]) {
    assert.equal(validChannel(value), value.toLowerCase());
    assert.equal(watchUrl(value), 'https://www.twitch.tv/' + value.toLowerCase());
  }
  for (const value of [null, {}, 123, 'ab', 'a'.repeat(26), ' abc', 'abc/def', 'ação', 'ab-c']) {
    assert.equal(validChannel(value), '');
    assert.throws(() => watchUrl(value), /canal-invalido/);
  }
});

test('separa endereços de login, vídeo e destinos proibidos', () => {
  for (const [urls, login, watch] of [
    [['https://www.twitch.tv/login', 'https://TWITCH.TV:443', 'https://passport.twitch.tv', 'https://id.twitch.tv'], true, true],
    [['https://player.twitch.tv', 'https://gql.twitch.tv', 'https://static-cdn.jtvnw.net', 'https://usher.ttvnw.net',
      'https://foo.bar.ttvnw.net', 'https://x.jtvnw.net', 'https://x.twitchcdn.net'], false, true],
    [['https://twitch.tv.evil.com', 'https://evil.com/?https://www.twitch.tv', 'http://www.twitch.tv',
      'javascript:42', 'data:,x', 'file:///tmp/x', 'blob:https://www.twitch.tv/id', 'https://u:p@www.twitch.tv',
      'https://@www.twitch.tv', 'https://www.twitch.tv:8443', 'https://127.0.0.1', 'https://[::1]',
      'https://twіtch.tv', 'https://ｗｗｗ.twitch.tv', 'https://%77ww.twitch.tv', 'https://www.twitch.tv.',
      'https://ttvnw.net', 'https://evilttvnw.net', 'https://foo..ttvnw.net', 'https://-x.jtvnw.net',
      'https://xn--abc.twitchcdn.net', 'https://x.twitch.tv', 'https://twi\ntch.tv', null, {}], false, false]
  ]) {
    for (const url of urls) {
      assert.equal(isAllowedUrl(url, { purpose: 'login' }), login, String(url));
      assert.equal(isAllowedUrl(url, { purpose: 'watch' }), watch, String(url));
      assert.equal(isAllowedUrl(url, { purpose: 'outro' }), false);
    }
  }
});

const samples = [
  ['0', 0], [' 1.234 ', 1234], ['12,3 mil', 12300], ['1,5 mi', 1500000], ['1,001K', 1001],
  ['2M', 2000000], ['1.234.567', 1234567], [null, null], ['12 pontos', null], ['1.23', null],
  ['-1', null], ['1,5', null], ['1,0001K', null], ['1e6', null], ['', null], ['9'.repeat(24), null]
];
test('converte só saldos inteiros e formatos reconhecidos', () => {
  for (const [text, expected] of samples) assert.equal(parsePoints(text), expected);
});

test('script não contém APIs proibidas e não age sobre o botão', () => {
  assert.doesNotMatch(READ_SCRIPT, /fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage|document\.cookie|indexedDB|eval|Function|innerHTML|\.click\s*\(|dispatchEvent|postMessage|window\.open|location/);
  let clicks = 0, visible = true, width = 3;
  const button = { checkVisibility: () => visible, getBoundingClientRect: () => ({ width, height: 4 }), click: () => clicks++ };
  function read(text) {
    const document = {
      querySelector(selector) {
        assert.equal(selector, '[data-test-selector="community-points-summary"]');
        return { textContent: text };
      },
      querySelectorAll(selector) {
        if (selector === 'video') return [{ paused: true }, { paused: false, readyState: 2 }];
        assert.equal(selector, 'button[aria-label*="Claim" i], button[aria-label*="Resgatar" i]');
        return [button];
      }
    };
    return { ...vm.runInNewContext(READ_SCRIPT, { document }) };
  }
  for (const [text] of samples) assert.deepEqual(read(text), { playing: true, points: parsePoints(text), claimable: true });
  visible = false;
  assert.equal(read('1').claimable, false);
  visible = true;
  width = 0;
  assert.equal(read('1').claimable, false);
  assert.equal(clicks, 0);
  const document = { querySelectorAll() { throw new Error('privado'); } };
  assert.deepEqual({ ...vm.runInNewContext(READ_SCRIPT, { document }) }, empty);
});

test('filtra campos, tipos, herança, acessores e limites do saldo', () => {
  assert.deepEqual(sanitizeReading(JSON.parse('{"__proto__":{"segredo":1},"token":"fora","points":1,"playing":true,"claimable":true}')),
    { playing: true, points: 1, claimable: true });
  for (const points of [-1, NaN, Infinity, '1', 1.1, 1e12 + 1, {}]) {
    assert.deepEqual(sanitizeReading({ points, playing: {}, claimable: 'true' }), empty);
  }
  for (const value of [null, 'abc', [], Object.create({ playing: true }), { get points() { throw Error(); } }]) {
    assert.deepEqual(sanitizeReading(value), empty);
  }
  for (const n of [0, 1e12]) assert.equal(sanitizeReading({ points: n }).points, n);
});

test('vigia apenas com os requisitos, expõe cópias e limpa leituras vencidas', () => {
  const errors = ['', 'nao-conectado', 'canal-invalido', 'risco-nao-aceito', 'leitura-falhou'];
  const farm = createTwitchFarm({ now: () => 42, onChange(s) {
    assert.ok(errors.includes(s.error));
    assert.ok(Object.values(s).every(v => v === null || ['number', 'boolean', 'string'].includes(typeof v)));
    s.channel = 'alterado';
  } });
  assert.deepEqual(farm.state(), { ...empty, ...normalizeConfig(), connected: false, watching: false, claims: 0, lastClaimAt: null, lastReadAt: null, error: '' });
  assert.equal(farm.startWatching().error, 'risco-nao-aceito');
  farm.configure({ ...config, channel: '' });
  assert.equal(farm.startWatching().error, 'canal-invalido');
  farm.configure(config);
  assert.equal(farm.startWatching().error, 'nao-conectado');
  farm.setConnected(true);
  assert.equal(farm.startWatching().watching, true);
  assert.equal(farm.applyReading({ points: 42, token: 'fora' }).lastReadAt, 42);
  assert.equal(farm.state().points, 42);
  assert.equal(farm.readingFailed().error, 'leitura-falhou');
  assert.equal(farm.state().points, null);
  for (const stop of [() => farm.stopWatching(), () => farm.configure({ ...config, channel: 'xyz' }),
    () => farm.configure({ ...config, enabled: false }), () => farm.setConnected('true')]) {
    farm.configure(config);
    farm.startWatching();
    farm.applyReading({ playing: true });
    stop();
    assert.equal(farm.state().watching, false);
    assert.equal(farm.applyReading({ playing: true }).playing, false);
    assert.equal(farm.state().lastReadAt, null);
  }
  farm.state().channel = 'outro';
  assert.equal(farm.state().channel, 'abc');
});

test('comando exige quatro chaves; preferências antigas mantêm o baú desligado', () => {
  const full = { ...config, autoClaim: true };
  assert.equal(validCommandConfig(full), true);
  assert.equal(validCommandConfig(config), false);
  assert.equal(validCommandConfig({ ...full, extra: 1 }), false);
  assert.equal(normalizeConfig(config).autoClaim, false);
  assert.equal(normalizeConfig(full).autoClaim, true);
  for (const key of ['enabled', 'acceptedRisk', 'autoClaim']) {
    assert.equal(validCommandConfig({ ...full, [key]: 1 }), false);
    for (const v of [false, 'true', 1]) assert.equal(normalizeConfig({ ...full, [key]: v }).autoClaim, false);
  }
});

test('baú só clica uma vez dentro do resumo, em botão compatível, visível e habilitado', () => {
  assert.doesNotMatch(CLAIM_SCRIPT, /fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage|document\.cookie|indexedDB|eval|Function|innerHTML|dispatchEvent|postMessage|window\.open|location/);
  function run(entries) {
    const clicks = [];
    const buttons = entries.map(([label, opts = {}], i) => ({ label, ...opts,
      matches: selector => selector === ':disabled' && opts.disabled,
      closest: () => opts.ariaDisabled,
      checkVisibility: () => !opts.hidden,
      getBoundingClientRect: () => ({ width: 3, height: 4, ...opts }),
      click: () => clicks.push(i) }));
    const select = (items, selector) => selector === 'button[aria-label*="Claim" i], button[aria-label*="Resgatar" i]'
      ? items.filter(b => /claim|resgatar/i.test(b.label)) : [];
    const document = { querySelector: s => s === '[data-test-selector="community-points-summary"]'
      ? { querySelectorAll: sel => select(buttons.filter(b => !b.outside), sel) } : null,
      querySelectorAll: sel => select(buttons, sel) };
    return [vm.runInNewContext(CLAIM_SCRIPT, { document }), clicks];
  }
  const invalid = [['Claim', { outside: true }], ['Resgatar', { hidden: true }], ['Claim', { width: 0 }],
    ['Claim', { height: 0 }], ['Claim', { disabled: true }], ['Claim', { ariaDisabled: true }], ['Comprar']];
  for (const entries of [[], invalid]) assert.deepEqual(run(entries), [false, []]);
  assert.deepEqual(run([...invalid, ['RESGATAR'], ['Claim']]), [true, [invalid.length]]);
  assert.equal(vm.runInNewContext(CLAIM_SCRIPT, { document: { querySelector() { throw Error(); } } }), false);
});
