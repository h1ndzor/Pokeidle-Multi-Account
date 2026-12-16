'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const p = require('../src/lives-policy');
const { allowed } = require('../src/command-guard');
const { createGameState } = require('../src/game-watch');

const config = { acceptedRisk: true, enabled: true, max: 2, quality160: false };
const tw = { platform: 'twitch', channel: 'abc' }, kick = { platform: 'kick', channel: 'ab-c' };

test('sem consentimento, sem coerção e sem autorização herdada', () => {
  const off = { acceptedRisk: false, enabled: false, max: 1, quality160: false };
  for (const x of [undefined, null, [], Object.create(config), { acceptedRisk: 1, enabled: true, max: 3, quality160: 'true' }]) {
    assert.deepEqual(p.normalizeConfig(x), off);
  }
  assert.deepEqual(p.normalizeConfig(config), config);
  assert.equal(p.normalizeConfig({ ...config, max: '2' }).max, 1);
});

test('IPC só da UI desbloqueada; formatos exatos, sem aceitar endereços nem getters', () => {
  for (const [action, value] of [['config', config], ['open', undefined], ['login','kick'], ['login','twitch'], ['close',tw], ['reload',kick]]) {
    const cmd = 'lives-app-' + action;
    assert.equal(allowed('ui', cmd, value), true);
    assert.equal(allowed('ui', cmd, value, true), false);
    for (const origin of ['rail','status','lock','card','recovery','focus-column']) assert.equal(allowed(origin, cmd, value), false);
    for (const bad of [null, 1, [], 'https://kick.com', { ...value, url: 'x' }, Object.create(typeof value === 'object' ? value : null)]) {
      assert.equal(allowed('ui', cmd, bad), false);
    }
  }
  for (const patch of [{ enabled: 1 }, { quality160: 'yes' }, { max: 0 }, { max: 3 }, { max: '2' }, { acceptedRisk: false }]) {
    assert.equal(allowed('ui', 'lives-app-config', { ...config, ...patch }), false);
  }
  assert.equal(allowed('ui', 'lives-app-config', { ...config, get enabled() { throw Error(); } }), false);
  assert.equal(allowed('ui','lives-app-other'), false);
  assert.equal(allowed('ui','lives-app-close',{ ...tw, channel:'../login' }), false);
});

test('canais e slugs seguem os limites da Twitch e da prioridade Kick', () => {
  for (const name of ['ab','abc-d','a'.repeat(26),'abc.','abc/','abc\n','ééé',42]) assert.equal(p.channel('twitch', name), '');
  for (const name of ['a','a'.repeat(26),'ab.c','ab/c','ab\n','Kick',{}]) assert.equal(p.channel('kick', name), '');
  assert.equal(p.channel('kick','A_'), 'a_');
  assert.equal(p.channel('twitch','A'.repeat(25)), 'a'.repeat(25));
  assert.throws(() => p.watchUrl({ ...tw, platform: 'other' }));
});

test('só oficiais com os dois sinais, sem duplicar e por audiência; desconexão expira a lista', () => {
  let time = 100;
  const g = createGameState({ now: () => time });
  const flags = { aoVivo:true, ativo:true };
  const estado = { twitch: { oficiais: [
    { ...flags, login:'abc', espectadores:1 }, { ...flags, login:'ABC', espectadores:8 },
    { ...flags, login:'next', espectadores:2 }, { ...flags, login:'bad.', espectadores:88 },
    { login:'absent', aoVivo:true }, { ...flags, login:'none', ativo:false }, { ...flags, login:'off', aoVivo:1 }
  ] }, kick: { oficiais: [{ ...flags, slug:'AB-C', espectadores:5 }, { slug:'off', ativo:true }] } };
  g.socketOpened();
  g.onFrame(JSON.stringify({ t:'welcome', estado }));
  const rows = g.appLives();
  assert.equal(rows.length, 4);
  assert.deepEqual(p.select(config, rows), [tw,kick]);
  assert.deepEqual(p.select({ ...config, max:1 }, rows), [tw]);
  assert.deepEqual(p.select({}, rows), []);
  assert.deepEqual(p.select(config, rows, [tw]), [kick]);
  assert.deepEqual(p.select(config, rows, [tw,kick]), []);
  assert.ok(g.lives().twitch.some(l => l.name === 'absent'), 'monitor antigo intacto');
  time += 120001;
  assert.deepEqual(g.appLives(), []);
  g.socketClosed();
  assert.deepEqual(g.appLives(), []);
});

test('página exata, login restrito, CDN só como recurso e sem mistura de plataforma', () => {
  for (const live of [tw, kick]) {
    assert.ok(p.allowedPage(live, p.watchUrl(live)));
    assert.ok(!p.allowedPage(live, p.watchUrl(live) + '/other'));
    for (const url of ['javascript:x', 'http://kick.com', 'https://kick.com.evil', 'https://kick.com:80',
      'https://www.twitch.tv:8443', 'https://kick.com@evil', 'https://x@kick.com', 'https://a:b@www.twitch.tv',
      'https://kick.com\\evil', 'https://evilttvnw.net', 'https://x.playback.live-video.net.evil',
      'https://evil.kick.com', 'https://Kick.com', 'https://www.twitch.tv./', 'https://kick.com\n/', null]) {
      assert.equal(p.allowedPage(live, url), false);
      assert.equal(p.allowedPage({ platform:live.platform }, url), false);
      assert.equal(p.allowedResource(live.platform, url), false);
    }
  }
  assert.ok(p.allowedPage({ platform:'twitch' }, 'https://passport.twitch.tv/'));
  assert.ok(p.allowedPage({ platform:'kick' }, 'https://kick.com/'));
  for (const [platform,url] of [['kick','https://web.kick.com/'], ['kick','https://abc.playback.live-video.net/'],
    ['twitch','https://usher.ttvnw.net/'], ['twitch','https://a.jtvnw.net/'], ['twitch','https://a.twitchcdn.net/']]) {
    assert.ok(p.allowedResource(platform,url));
    assert.ok(!p.allowedPage({ platform },url));
    assert.ok(!p.allowedResource(platform === 'kick' ? 'twitch' : 'kick',url));
  }
});
