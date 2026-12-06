const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { buildUserscript, channelSlug, parsePoints, findPoints, NOT_CHANNEL } = require('../src/kick-userscript');

const TOKEN = 'ab'.repeat(16);

test('canal da aba a partir do endereço', () => {
  assert.equal(channelSlug('/Canal_1', NOT_CHANNEL), 'canal_1');
  assert.equal(channelSlug('/canal-2/videos', NOT_CHANNEL), 'canal-2');
  for (const path of ['/', '/browse', '/categories/just-chatting', '/search', '/%E0%A4%A', '/a.b']) assert.equal(channelSlug(path, NOT_CHANNEL), null, path);
});

test('saldo na tela: exato ou aproximado', () => {
  assert.deepEqual(parsePoints('1.234'), { value: 1234, approx: false });
  assert.deepEqual(parsePoints('12 345 pts'), { value: 12345, approx: false });
  assert.deepEqual(parsePoints('1,2K'), { value: 1200, approx: true });
  assert.deepEqual(parsePoints('3M'), { value: 3000000, approx: true });
  assert.equal(parsePoints('sem número'), null);
});

test('saldo nas respostas da Kick: só campos de pontos', () => {
  assert.deepEqual(findPoints({ data: { points: 1230 } }, '/api/v2/channels/x/points', '', 0), { value: 1230, key: 'data.points' });
  assert.deepEqual(findPoints({ data: { balance: 50 } }, 'ws PointsUpdated', '', 0), { value: 50, key: 'data.balance' });
  assert.equal(findPoints({ data: { balance: 50 } }, '/api/v2/wallet', '', 0), null, '"balance" sem falar de pontos não conta');
  assert.equal(findPoints({ rewards: [{ title: 'Hydrate', cost: 500 }] }, '/rewards', '', 0), null);
});

test('o script gerado é JavaScript válido, com cabeçalho do Violentmonkey, porta e chave', () => {
  const s = buildUserscript({ port: 38617, token: TOKEN });
  assert.match(s, /^\/\/ ==UserScript==/);
  assert.match(s, /@match {8}https:\/\/kick\.com\/\*/);
  assert.match(s, /@connect {6}127\.0\.0\.1/);
  assert.match(s, /http:\/\/127\.0\.0\.1:38617\/kick\/status/);
  assert.ok(s.includes(TOKEN));
  assert.doesNotThrow(() => new vm.Script(s));
  assert.throws(() => buildUserscript({ port: 38617, token: "x'; alert(1); '" }));
});

// Roda o script numa imitação mínima da página da Kick.
function fakeKick({ path = '/canal1', live = true, login = 'Yuri', paused = false, reply = { ok: true } } = {}) {
  const sent = [], navigated = [];
  let reloads = 0, time = 10, intervals = [];
  const video = { paused, ended: false, readyState: 4, muted: true, volume: 0, clientWidth: 640, clientHeight: 360, get currentTime() { return time; }, play: () => { video.paused = false; return Promise.resolve(); } };
  const location = { pathname: path, href: `https://kick.com${path}`, origin: 'https://kick.com', assign: url => navigated.push(url), reload: () => { reloads++; } };
  const fetch = async url => {
    if (url.endsWith(`/api/v2/channels/${path.slice(1)}`)) return { ok: true, status: 200, json: async () => ({ livestream: live ? { is_live: true } : null }) };
    if (url.endsWith('/api/v1/user')) return login ? { ok: true, status: 200, json: async () => ({ username: login }) } : { ok: false, status: 401 };
    return { ok: false, status: 404 };
  };
  function XMLHttpRequest() {}
  XMLHttpRequest.prototype.open = function () {}; XMLHttpRequest.prototype.send = function () {}; XMLHttpRequest.prototype.addEventListener = function () {};
  class WebSocket { addEventListener() {} }
  const window = { fetch, XMLHttpRequest, WebSocket };
  const context = {
    window, location, Promise, JSON, Date, Math, Proxy, Reflect, Function, Boolean, String, Number, Error, isFinite, parseFloat, parseInt, decodeURIComponent,
    document: { hidden: true, querySelectorAll: sel => (sel === 'video' ? [video] : []) },
    setTimeout: fn => { fn(); return 0; }, setInterval: fn => { intervals.push(fn); return 0; },
    GM_xmlhttpRequest: opts => { sent.push({ url: opts.url, headers: opts.headers, body: JSON.parse(opts.data) }); setImmediate(() => opts.onload({ status: 200, response: reply, responseText: JSON.stringify(reply) })); }
  };
  vm.runInNewContext(buildUserscript({ port: 38617, token: TOKEN }), context);
  return { sent, navigated, get reloads() { return reloads; }, advance: () => { time += 30; }, tick: () => intervals[0](), video, window };
}
const settle = () => new Promise(r => setTimeout(r, 20));

test('script: manda canal, live, player, login e saldo para o app com a chave', async () => {
  const page = fakeKick();
  await settle();
  page.advance(); page.tick(); await settle();
  assert.equal(page.sent.length, 2);
  const { url, headers, body } = page.sent[1];
  assert.equal(url, 'http://127.0.0.1:38617/kick/status');
  assert.equal(headers['X-PokeIdle-Token'], TOKEN);
  assert.deepEqual({ slug: body.slug, live: body.live, playing: body.playing, login: body.login, hidden: body.hidden }, { slug: 'canal1', live: true, playing: true, login: 'yuri', hidden: true });
});

test('script: obedece ao app (trocar de live ou recarregar) e ignora ordem com canal estranho', async () => {
  const go = fakeKick({ live: false, reply: { ok: true, go: 'canal2' } });
  await settle();
  assert.deepEqual(go.navigated, ['https://kick.com/canal2']);
  const bad = fakeKick({ reply: { ok: true, go: 'javascript:alert(1)' } });
  await settle();
  assert.deepEqual(bad.navigated, []);
  const reload = fakeKick({ reply: { ok: true, reload: true } });
  await settle();
  assert.equal(reload.reloads, 1);
});

test('script: player pausado com a live no ar ganha play de novo na segunda vez', async () => {
  const page = fakeKick({ paused: true });
  await settle();
  assert.equal(page.video.paused, true);
  page.tick(); await settle();
  assert.equal(page.video.paused, false);
});
