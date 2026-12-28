'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const p = require('../src/lives-policy');
const { allowed } = require('../src/command-guard');
const { createGameState } = require('../src/game-watch');

const config = { acceptedRisk: true, enabled: true, max: 2, quality160: false };
const tw = { platform: 'twitch', channel: 'abc' }, kick = { platform: 'kick', channel: 'ab-c' };

test('sem consentimento, sem coerção e sem autorização herdada', () => {
  const off = { autoBau:false, mostrarPontos:false, dailyKick:false, acceptedRisk: false, enabled: false, maxTwitch: 1, maxKick: 1, quality160: false, saveData: false, hideChat: false, memoryGuard: false };
  for (const x of [undefined, null, [], Object.create(config), { acceptedRisk: 1, enabled: true, max: 3, quality160: 'true' }]) {
    assert.deepEqual(p.normalizeConfig(x), off);
  }
  assert.deepEqual(p.normalizeConfig(config), { ...off, acceptedRisk:true, enabled:true });
  assert.equal(p.normalizeConfig({ ...config, max: '2' }).maxKick, 1);
});

test('IPC só da UI desbloqueada; formatos exatos, sem aceitar endereços nem getters', () => {
  for (const [action, value] of [['config', config], ['open', undefined], ['logout', undefined], ['login','kick'], ['login','twitch'], ['close',tw], ['reload',kick]]) {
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
  for (const modo of ['auto', 'notify']) assert.equal(allowed('ui', 'lives-app-swap', modo), true);
  for (const ruim of ['', 'sim', 'AUTO', true, null, undefined, {}]) assert.equal(allowed('ui', 'lives-app-swap', ruim), false);
  const fav = { platform: 'twitch', channel: 'CanalBom', favorite: true };
  assert.equal(allowed('ui', 'lives-app-favorite', fav), true);
  assert.equal(allowed('ui', 'lives-app-favorite', { ...fav, favorite: false }), true);
  for (const ruim of [{ ...fav, favorite: 'sim' }, { ...fav, extra: 1 }, { platform: 'twitch', channel: 'ab', favorite: true },
    { platform: 'kick', channel: 'bom c', favorite: true }, { platform: 'youtube', channel: 'CanalBom', favorite: true },
    { ...fav, favorite: undefined }, null, undefined, true]) assert.equal(allowed('ui', 'lives-app-favorite', ruim), false);
  assert.equal(allowed('rail', 'lives-app-favorite', fav), false);
  assert.equal(allowed('ui', 'lives-app-favorite', fav, true), false);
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

const v2 = { acceptedRisk:true, enabled:true, maxTwitch:2, maxKick:4, quality160:true,
  saveData:true, hideChat:true, memoryGuard:true };

test('IPC v2 estrito, sem coerção, campos mistos, faltantes ou acessores', () => {
  const accepts = x => allowed('ui','lives-app-config',x);
  assert.deepEqual(p.normalizeConfig(v2), { ...v2, autoBau:false, mostrarPontos:false, dailyKick:false });
  assert.ok(accepts(v2) && accepts({ ...v2, maxTwitch:0, maxKick:0 }));
  for (const k of Object.keys(v2)) {
    const partial = { ...v2 };
    delete partial[k];
    assert.ok(!accepts(partial));
    assert.ok(!accepts({ ...v2, [k]:'1' }));
    Object.defineProperty(partial, k, { get() { throw Error(); } });
    assert.ok(!accepts(partial));
  }
  for (const patch of [{ max:1 }, { extra:false }, { maxTwitch:3 }, { maxKick:5 }, { maxKick:-1 },
    { maxTwitch:0.5 }, { acceptedRisk:false }]) assert.ok(!accepts({ ...v2, ...patch }));
  assert.deepEqual(p.normalizeConfig({ maxTwitch:-1, maxKick:5, saveData:1, memoryGuard:'true' }), p.normalizeConfig());
});

test('até 2 Twitch e 4 Kick, vagas independentes e zero desativa a plataforma', () => {
  const rows = [tw,kick].flatMap(l => Array.from({ length:5 }, (_,i) => ({ ...l, channel:l.channel+i })));
  assert.deepEqual(p.select(v2, rows), [...rows.slice(0,2), ...rows.slice(5,9)]);
  assert.deepEqual(p.select({ ...v2, maxTwitch:0 }, rows, [rows[5]]), rows.slice(6,9));
  assert.deepEqual(p.select({ ...v2, maxKick:0 }, rows, [rows[0]]), [rows[1]]);
  assert.deepEqual(p.select({ ...config, max:1 }, rows.slice(5)), [rows[5]]);
});

test('IPC de recompensas: flags exatas, sem autorização herdada nem modo parcial', () => {
  const flags = { autoBau:true, mostrarPontos:true, dailyKick:true };
  const full = { ...v2, ...flags };
  const accepts = value => allowed('ui', 'lives-app-config', value);
  assert.ok(accepts(full));
  assert.deepEqual(p.normalizeConfig(full), { ...full, autoBau:false, mostrarPontos:true, dailyKick:false });
  assert.ok(!allowed('ui', 'lives-app-config', full, true));
  assert.ok(!accepts({ ...full, resgatarBonus:true }));
  assert.ok(!accepts({ ...full, acceptedRisk:false }));
  for (const k of Object.keys(flags)) {
    const partial = { ...full };
    delete partial[k];
    assert.ok(!accepts(partial));
    assert.ok(!accepts({ ...full, [k]:1 }));
    Object.defineProperty(partial, k, { get() { throw Error(); } });
    assert.ok(!accepts(partial));
    for (const value of [config, v2, Object.assign(Object.create(flags), v2),
      { ...full, enabled:false }, { ...full, acceptedRisk:false }]) {
      assert.equal(p.normalizeConfig(value)[k], false);
    }
  }
  // Opção antiga salva como ligada vale como desligada; só o saldo continua opcional.
  assert.equal(p.normalizeConfig({ ...full, autoBau: true }).autoBau, false);
  assert.equal(p.normalizeConfig({ ...full, dailyKick: true }).dailyKick, false);
  assert.equal(p.normalizeConfig({ ...full, mostrarPontos: true }).mostrarPontos, true);
});
