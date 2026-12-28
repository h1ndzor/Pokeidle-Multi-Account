const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { buildUserscript, channelSlug, parsePoints, findPoints, NOT_CHANNEL, KICK_SCRIPT_VERSION } = require('../src/kick-userscript');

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
  assert.equal(KICK_SCRIPT_VERSION, '1.3.0');
  assert.match(s, /@version\s+1\.3\.0/);
  assert.match(s, /http:\/\/127\.0\.0\.1:38617\/kick\/status/);
  assert.ok(s.includes(TOKEN));
  assert.doesNotThrow(() => new vm.Script(s));
  assert.throws(() => buildUserscript({ port: 38617, token: "x'; alert(1); '" }));
});

// Roda o script numa imitação mínima da página da Kick.
function fakeKick({ path = '/canal1', live = true, login = 'Yuri', paused = false, reply = { ok: true }, storage = {} } = {}) {
  const sent = [], navigated = [];
  let reloads = 0, time = 10, intervals = [];
  const video = { paused, ended: false, readyState: 4, muted: true, volume: 0, clientWidth: 640, clientHeight: 360, get currentTime() { return time; }, play: () => { video.paused = false; return Promise.resolve(); } };
  const location = { pathname: path, href: `https://kick.com${path}`, origin: 'https://kick.com', assign: url => navigated.push(url), reload: () => { reloads++; } };
  const response = (status, body) => { const r = { ok: status === 200, status, json: async () => body, text: async () => JSON.stringify(body), clone: () => response(status, body) }; return r; };
  const fetch = async url => {
    url = String(url);
    if (url.endsWith(`/api/v2/channels/${path.slice(1)}`)) return response(200, { livestream: live ? { is_live: true } : null });
    if (url.endsWith('/api/v1/user')) return login ? response(200, { username: login }) : response(401, {});
    return response(404, {});
  };
  function XMLHttpRequest() {}
  XMLHttpRequest.prototype.open = function () {}; XMLHttpRequest.prototype.send = function () {}; XMLHttpRequest.prototype.addEventListener = function () {};
  class WebSocket { addEventListener() {} }
  const window = { fetch, XMLHttpRequest, WebSocket };
  const document = { hidden: true, querySelectorAll: sel => (sel === 'video' ? [video] : []) };
  const context = {
    window, location, Promise, JSON, Date, Math, Proxy, Reflect, Function, Boolean, String, Number, Error, isFinite, parseFloat, parseInt, decodeURIComponent,
    document,
    sessionStorage: { getItem: key => storage[key] ?? null, setItem: (key, value) => { storage[key] = String(value); } },
    localStorage: { getItem: key => storage[key] ?? null, setItem: (key, value) => { storage[key] = String(value); } },
    GM_info: { injectInto: 'page' },
    setTimeout: fn => { fn(); return 0; }, setInterval: fn => { intervals.push(fn); return 0; },
    GM_xmlhttpRequest: opts => { sent.push({ url: opts.url, headers: opts.headers, body: JSON.parse(opts.data) }); setImmediate(() => opts.onload({ status: 200, response: reply, responseText: JSON.stringify(reply) })); }
  };
  vm.runInNewContext(buildUserscript({ port: 38617, token: TOKEN }), context);
  return { sent, navigated, get reloads() { return reloads; }, advance: () => { time += 30; }, tick: () => intervals[0](), video, window, storage, document };
}
// Deixa terminar as promessas e os callbacks já agendados (setImmediate da ponte), sem prazo de
// relógio: com espera fixa, uma máquina carregada vencia a espera antes da resposta chegar.
async function settle(voltas = 30) {
  for (let i = 0; i < voltas; i++) await new Promise(resolve => setImmediate(resolve));
}

test('script: manda canal, live, player, login e saldo para o app com a chave', async () => {
  const page = fakeKick();
  await settle();
  page.advance(); page.tick(); await settle();
  assert.equal(page.sent.length, 2);
  const { url, headers, body } = page.sent[1];
  assert.equal(url, 'http://127.0.0.1:38617/kick/status');
  assert.equal(headers['X-PokeIdle-Token'], TOKEN);
  assert.deepEqual({ slug: body.slug, live: body.live, playing: body.playing, login: body.login, loggedIn: body.loggedIn, hidden: body.hidden, mode: body.mode },
    { slug: 'canal1', live: true, playing: true, login: 'yuri', loggedIn: true, hidden: true, mode: 'page' });
  assert.match(body.tab, /^[a-z0-9]{6,24}$/);
  assert.equal(page.storage['pokeidle-kick-tab'], body.tab, 'o nome da aba fica guardado na aba');
});

test('script: nome da aba sobrevive à recarga; deslogada só quando a própria página recebe 401', async () => {
  const again = fakeKick({ storage: { 'pokeidle-kick-tab': 'abcdef123' }, login: null });
  await settle();
  assert.equal(again.sent[0].body.tab, 'abcdef123');
  assert.equal(again.sent[0].body.loggedIn, null, 'a própria chamada sem nome não diz nada');
  await again.window.fetch('https://kick.com/api/v1/user'); // a página pede o usuário e recebe 401
  await settle();
  again.tick(); await settle();
  assert.equal(again.sent.at(-1).body.loggedIn, false);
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

test('script 1.3.0 não tem código de clique nem Daily Reward', () => {
  const s = buildUserscript({ port: 38617, token: TOKEN });
  assert.doesNotMatch(s, /\.click\s*\(/);
  assert.doesNotMatch(s, /dailyPick|dailyCheck|dailyClaim|closePopups|DAILY_KEY|Claim Reward/);
  assert.doesNotMatch(s, /\bdaily\s*:/);
});

test('script: com Claim Reward na página e app pedindo daily, não clica e não informa Daily', async () => {
  const page = fakeKick({ reply: { ok: true, daily: true } });
  let clicked = 0;
  const panel = { getAttribute: () => '', textContent: 'Daily Rewards  Claim Reward', parentElement: null };
  const claim = { textContent: 'Claim Reward', disabled: false, getAttribute: () => null, parentElement: panel, click: () => { clicked++; } };
  const qsa = page.document.querySelectorAll;
  page.document.querySelectorAll = sel => (/button/.test(sel) ? [claim] : qsa(sel));
  await settle();
  page.advance(); page.tick(); await settle();
  assert.equal(clicked, 0);
  assert.equal(page.sent.at(-1).body.daily, undefined);
  assert.equal(page.sent.at(-1).body.points === undefined || page.sent.at(-1).body.points === null || typeof page.sent.at(-1).body.points === 'number', true);
});

test('sem resposta da ponte o Firefox não religa o player', async () => {
  const page = fakeKick({ paused:true, reply:null });
  await settle(); page.tick(); await settle();
  assert.equal(page.video.paused,true);
  assert.equal(page.reloads,0); assert.deepEqual(page.navigated,[]);
});
