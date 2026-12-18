'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const { createLivesView } = require('../src/lives-view');

const tw = { platform: 'twitch', channel: 'abc' };
const kick = { platform: 'kick', channel: 'ab-c' };
const settle = () => new Promise(resolve => setImmediate(resolve));
function fixture() {
  const windows = [], closed = [], s = new EventEmitter();
  s.setPermissionRequestHandler = f => { s.request = f; };
  s.setPermissionCheckHandler = f => { s.check = f; };
  s.setDisplayMediaRequestHandler = f => { s.media = f; };
  s.webRequest = { onBeforeRequest(f) { s.before = f; } };
  s.cancel = (webContentsId, resourceType, url) => {
    let result;
    s.before({ webContentsId, resourceType, url }, r => { result = r.cancel; });
    return result;
  };
  function storage() {
    const data = {};
    return { data, getItem: k => data[k], setItem: (k,v) => { data[k] = v; }, removeItem: k => { delete data[k]; } };
  }
  class BrowserWindow extends EventEmitter {
    constructor(options) {
      super();
      windows.push(this);
      this.options = options;
      this.urls = [];
      this.styles = new Map();
      this.context = { localStorage: storage(), sessionStorage: storage(),
        document: { querySelector: sel => sel === 'video' ? this.video : null } };
      this.webContents = Object.assign(new EventEmitter(), {
        id: windows.length, mainFrame: {}, isDestroyed: () => this.dead,
        insertCSS: async css => { const key = Symbol(); this.styles.set(key,css); return key; },
        removeInsertedCSS: async key => this.styles.delete(key),
        setAudioMuted: muted => { this.muted = muted; },
        setWindowOpenHandler: fn => { this.handler = fn; },
        executeJavaScriptInIsolatedWorld: (world, [script]) => {
          assert.equal(world, 1);
          return vm.runInNewContext(script.code, this.context);
        }
      });
    }
    async loadURL(url) {
      this.urls.push(url);
      this.context.location = new URL(url);
      this.webContents.mainFrame.url = url;
      this.styles.clear();
      this.webContents.emit('did-navigate');
      this.webContents.emit('did-finish-load');
    }
    setTitle(title) { this.title = title; }
    show() { this.shown = true; }
    isDestroyed() { return !!this.dead; }
    destroy() { this.dead = true; this.emit('closed'); }
  }
  const open = createLivesView({ BrowserWindow, parent: () => 'parent',
    session: { fromPartition(partition) { s.partition = partition; return s; } } });
  return { windows, s, closed, openWindow:open, BrowserWindow, open: (target, quality = false, options) => open(target, quality, f => closed.push(f), options) };
}
test('sessão sob demanda, sem permissões, downloads, popups, preload nem navegação cruzada', async () => {
  const { s, open, windows, closed } = fixture();
  assert.equal(s.partition, undefined);
  open(tw);
  open({ platform: 'kick' });
  await settle();
  const [w, login] = windows;
  assert.equal(s.partition, 'persist:pokeidle-lives');
  assert.equal(s.listenerCount('will-download'), 1);
  assert.equal(s.check(null,'clipboard-write'), false);
  s.request(null,'clipboard-read', v => assert.equal(v, false));
  s.media(null, v => assert.equal(v, null));
  let denied = 0;
  const bad = { url: 'https://evil.test', preventDefault() { denied++; } };
  s.emit('will-download', bad);
  for (const event of ['will-navigate', 'will-redirect', 'will-frame-navigate']) w.webContents.emit(event,bad);
  assert.equal(denied, 4);
  assert.equal(w.handler().action, 'deny');
  assert.equal(w.options.show, false);
  assert.ok(!w.shown && w.muted);
  assert.deepEqual(w.options.webPreferences, { partition:s.partition, sandbox:true, nodeIntegration:false,
    contextIsolation:true, devTools:false, navigateOnDragDrop:false, backgroundThrottling:false,
    autoplayPolicy:'no-user-gesture-required' });
  assert.equal(login.shown, true);
  assert.equal(login.title, 'kick.com');
  assert.equal(login.options.parent, 'parent');
  assert.equal(login.options.webPreferences.autoplayPolicy, undefined);
  assert.equal(s.cancel(1,'mainFrame','https://www.twitch.tv/abc'), false);
  assert.equal(s.cancel(1,'mainFrame','https://www.twitch.tv/another'), true);
  assert.equal(s.cancel(1,'media','https://abc.ttvnw.net/'), false);
  assert.equal(s.cancel(2,'media','https://abc.ttvnw.net/'), true);
  assert.equal(s.cancel(2,'mainFrame','https://kick.com/'), false);
  assert.equal(s.cancel(undefined,'mainFrame','https://kick.com/'), true);
  w.webContents.mainFrame.url = 'https://www.twitch.tv/another';
  w.webContents.emit('did-navigate-in-page');
  assert.deepEqual(closed,[true]);
  assert.equal(s.cancel(1,'media','https://abc.ttvnw.net/'), true);
});
test('somente qualidade, uma recarga, leitura isolada sem mudar o vídeo e sem sondar login', async () => {
  const { windows, open } = fixture();
  const first = open(tw, true);
  open(kick, true);
  const login = open({ platform:'twitch' });
  open(kick, false);
  await settle();
  const [w, k, l, off] = windows;
  assert.deepEqual(w.context.localStorage.data, { 'video-quality':'{"default":"160p30"}' });
  assert.deepEqual(w.context.sessionStorage.data, {});
  for (const storage of [k.context.localStorage,k.context.sessionStorage]) assert.deepEqual(storage.data,{ stream_quality:'160' });
  assert.deepEqual(windows.map(x => x.urls.length), [2,2,1,1]);
  assert.deepEqual(off.context.localStorage.data,{});
  assert.deepEqual(l.context.localStorage.data,{});
  assert.equal(login.read(), 'desconhecido');
  for (const [attrs, expected] of [[null,'desconhecido'], [{paused:true},'pausado'], [{readyState:1},'desconhecido'],
    [{muted:true},'mudo-no-player'], [{volume:0},'mudo-no-player'], [{},'tocando']]) {
    w.video = attrs && Object.freeze({ readyState:3, paused:false, muted:false, volume:1, ...attrs });
    assert.equal(await first.read(),expected);
  }
  w.context.location = new URL('https://www.twitch.tv/another');
  assert.throws(() => first.read());
  first.destroy();
});

test('economia e CSS só nas lives; preservam APIs, mídia e login e podem mudar em uso', async () => {
  const { windows, open, s } = fixture();
  const options = { saveData:true, hideChat:true };
  const a = open(tw,false,options);
  const b = open(kick);
  open({ platform:'kick' },false,options);
  await settle();
  const image = 'https://files.kick.com/a.png';
  assert.ok(s.cancel(1,'image','https://static-cdn.jtvnw.net/emote.png'));
  assert.ok(!s.cancel(2,'image',image));
  assert.ok(!s.cancel(3,'image',image));
  assert.equal(windows[2].styles.size,0);
  assert.equal(windows[1].styles.size,0);
  assert.match([...windows[0].styles.values()][0],/stream-chat.*display: none/);
  b.setOptions(options);
  assert.ok(s.cancel(2,'image',image));
  for (const [id,url] of [[1,'https://gql.twitch.tv/gql'],[1,'https://usher.ttvnw.net/play.m3u8'],
    [2,'https://web.kick.com/api'],[2,'https://a.playback.live-video.net/seg.ts']]) {
    for (const type of ['xhr','media','other']) assert.ok(!s.cancel(id,type,url));
  }
  await windows[1].loadURL('https://kick.com/ab-c');
  await settle();
  assert.match([...windows[1].styles.values()][0],/chatroom.*display: none/);
  for (const live of [a,b]) live.setOptions({ saveData:false, hideChat:false });
  await settle();
  assert.ok(windows.every(w => !w.styles.size));
  assert.ok(!s.cancel(2,'image',image));
  assert.ok(s.cancel(2,'image','https://evil.test/a.png'));
});

test('PID lido a cada consulta e recarga só na própria página pronta da live', async () => {
  const { windows, open } = fixture();
  const live = open(tw), login = open({ platform:'kick' });
  assert.equal(live.pid(),null);
  await settle();
  const wc = windows[0].webContents;
  let count = 0, pid = 81;
  wc.getOSProcessId = () => pid;
  wc.isLoadingMainFrame = () => false;
  wc.reload = () => count++;
  assert.equal(login.pid(),null);
  assert.equal(login.reload(),false);
  assert.equal(live.pid(),81);
  pid = 101;
  assert.equal(live.pid(),101);
  assert.ok(live.reload());
  wc.mainFrame.url = 'https://www.twitch.tv/other';
  assert.equal(live.reload(),false);
  assert.equal(count,1);
  live.destroy();
  assert.equal(live.pid(),null);
});

async function rewardPage(target) {
  const { open, windows } = fixture();
  const view = open(target);
  await settle();
  const w = windows[0], buttons = [];
  w.webContents.isLoadingMainFrame = () => false;
  const root = { textContent:'2,5K', querySelectorAll: s => s === 'button[aria-label]' ? buttons : [] };
  const doc = w.context.document = {
    querySelector: s => s.includes(target === tw ? 'community-points-summary' : 'channel-points') ? root : null,
    querySelectorAll: s => s === 'button' ? buttons : s.includes('point') ? [root] : [],
    elementFromPoint: x => buttons[x - 5]
  };
  function button(label, textContent = '', title = '') {
    const left = buttons.length;
    const b = { clicks:0, textContent, click() { this.clicks++; }, contains: hit => hit === b,
      getAttribute: name => name === 'aria-label' ? label : '',
      matches: () => false, checkVisibility: () => true,
      closest: s => s.includes('section') && title ? { getAttribute: () => title } : null,
      getBoundingClientRect: () => ({ left, top:0, width:10, height:10 }) };
    buttons.push(b);
    return b;
  }
  return { button, view, doc, w };
}

for (const platform of [tw, kick]) {
  test(platform.platform + ': só saldo da tela e baú de pontos visível com rótulo exato', async () => {
    const { button, view, doc } = await rewardPage(platform);
    assert.equal(await view.reward('mostrarPontos'), 2500);
    assert.equal(await view.reward('autoBau'), 'missing');
    const bad = [button('Claim Reward'), button('Claim Bonus','Comprar XP'), button('Claim'), button('Claim Bonus!')];
    for (const patch of [{ checkVisibility: () => false }, { matches: () => true }, { closest: () => ({}) },
      { form:{} }, { contains: () => false }, { getBoundingClientRect: () => ({ width:0, height:2 }) }]) {
      bad.push(Object.assign(button('Claim Bonus'), patch));
    }
    assert.equal(await view.reward('autoBau'), 'idle');
    const a = button('Resgatar bônus'), b = button('Claim Bonus');
    assert.equal(await view.reward('autoBau'), 'clicked');
    assert.equal(a.clicks, 1);
    doc.querySelector = () => null;
    assert.equal(await view.reward('autoBau'), 'missing');
    assert.equal(a.clicks, 1);
    assert.ok([...bad,b].every(x => !x.clicks));
  });
}

test('Daily: não clica em anúncio, compra, painel errado ou botão desabilitado; só abre uma vez', async () => {
  const { view, button } = await rewardPage(kick);
  const bad = [button('', 'Claim Reward', 'Promotion'), button('', 'Claim'), button('Buy', 'Claim Reward', 'Daily Reward'),
    button('', 'Claim Reward for XP', 'Daily Reward'), button('Daily Reward', 'Comprar')];
  bad.push(Object.assign(button('', 'Claim Reward', 'Daily Reward'), { matches: () => true }));
  assert.equal(await view.reward('dailyKick'), 'idle');
  const tracker = button('Daily Reward');
  assert.equal(await view.reward('dailyKick'), 'tracker');
  assert.equal(await view.reward('dailyKick', true), 'idle');
  const claim = button('', 'Claim Reward', 'Daily Reward');
  assert.equal(await view.reward('dailyKick', true), 'clicked');
  assert.equal(tracker.clicks, 1);
  assert.equal(claim.clicks, 1);
  assert.ok(bad.every(x => !x.clicks));
});

test('revalida URL antes e dentro do mundo isolado; nunca opera em login ou durante carga', async () => {
  const { w, view, button } = await rewardPage(kick);
  const b = button('Claim Bonus');
  const wc = w.webContents;
  wc.isLoadingMainFrame = () => true;
  assert.throws(() => view.reward('autoBau'));
  wc.isLoadingMainFrame = () => false;
  const original = wc.mainFrame.url;
  wc.mainFrame.url += '/other';
  assert.throws(() => view.reward('autoBau'));
  wc.mainFrame.url = original;
  w.context.location = new URL(original + '/other');
  assert.throws(() => view.reward('autoBau'));
  assert.equal(b.clicks, 0);
  const login = fixture().open({ platform:'kick' });
  assert.throws(() => login.reward('dailyKick'));
});

test('Daily: sem painel ou confirmação não equivale a prêmio indisponível reconhecido', async () => {
  const { view, button } = await rewardPage(kick);
  const ad = button('', 'Claim Reward', 'Promotion');
  assert.equal(await view.reward('dailyKick'), 'missing');
  const tracker = button('Daily Reward');
  assert.equal(await view.reward('dailyKick'), 'tracker');
  assert.equal(await view.reward('dailyKick', true), 'missing');
  const disabled = button('', 'Claim Reward', 'Daily Reward');
  disabled.matches = () => true;
  assert.equal(await view.reward('dailyKick', true), 'idle');
  assert.deepEqual([tracker.clicks, ad.clicks, disabled.clicks], [1, 0, 0]);
});

function monitored(t) {
  t.mock.timers.enable({ apis:['setTimeout'] });
  const f = fixture();
  const { createLivesRunner } = require('../src/lives-runner');
  const logs = [];
  f.rows = [kick];
  const runner = createLivesRunner({
    official: () => f.rows, openWindow:f.openWindow, changed() {},
    now: () => f.time ?? 0, rewardError: message => logs.push(message),
    setTimer: tick => f.tick = tick, clearTimer: () => { f.tick = null; }
  });
  runner.command('lives-app-config', { acceptedRisk:true, enabled:true, dailyKick:true });
  t.after(() => runner.stop());
  return Object.assign(f, runner, { logs, start: () => runner.command('lives-app-open') });
}

for (const phase of ['loadURL', 'quality', 'read', 'reward']) {
  test('promessa pendurada: ' + phase + ' tem prazo e no máximo uma reabertura', async t => {
    const f = monitored(t);
    const timeout = phase === 'loadURL' ? 30000 : 10000;
    const hang = () => new Promise(() => {});
    if (phase === 'loadURL') f.BrowserWindow.prototype.loadURL = hang;
    f.start();
    for (let i = 0; i < 2; ++i) {
      const w = f.windows[i], wc = w.webContents;
      if (phase === 'quality') wc.executeJavaScriptInIsolatedWorld = hang;
      await settle();
      if (phase === 'read' || phase === 'reward') {
        wc.isLoadingMainFrame = () => false;
        let calls = 0;
        wc.executeJavaScriptInIsolatedWorld = () => {
          calls++;
          if (calls === 1) return phase === 'read' ? hang() : 'tocando';
          return phase === 'reward' ? hang() : 'idle';
        };
        f.time = i * 700000;
        f.tick();
        await settle();
        assert.equal(calls, 2);
      }
      t.mock.timers.tick(timeout - 1);
      assert.equal(w.isDestroyed(), false);
      t.mock.timers.tick(1);
      assert.equal(w.isDestroyed(), true);
      assert.equal(f.logs.length, i + 1);
    }
    await settle();
    assert.equal(f.windows.length, 2);
    assert.equal(f.tick, null);
    assert.deepEqual(f.state().lives, []);
    const reason = phase === 'read' || phase === 'reward'
      ? 'A live fechou ou travou depois de abrir.' : 'Não foi possível abrir a live.';
    assert.equal(f.state().error, reason + ' Sem resposta. Tente abrir de novo.');
  });
}

test('unresponsive invalida leitura e Daily; resultado tardio não chega ao novo player nem encurta a carência', async t => {
  const f = monitored(t);
  f.start();
  await settle();
  const wc = f.windows[0].webContents;
  wc.isLoadingMainFrame = () => false;
  const resolve = [];
  wc.executeJavaScriptInIsolatedWorld = () => new Promise(done => resolve.push(done));
  f.tick();
  assert.equal(resolve.length, 2);
  wc.emit('unresponsive');
  await settle();
  resolve[0]('pausado');
  resolve[1]('clicked');
  const next = f.windows[1].webContents;
  next.isLoadingMainFrame = () => false;
  let calls = 0;
  next.executeJavaScriptInIsolatedWorld = () => (++calls === 3 ? 'clicked' : 'tocando');
  f.tick();
  await settle();
  assert.equal(calls, 1);
  assert.equal(f.state().lives[0].status, 'tocando');
  assert.equal(f.state().lives[0].ultimoResgate, null);
  f.time = 600000;
  f.tick();
  await settle();
  assert.equal(calls, 3);
  assert.equal(f.state().lives[0].ultimoResgate, new Date(f.time).toISOString());
  t.mock.timers.tick(60000);
  assert.equal(f.logs.length, 1);
  assert.equal(f.windows[1].isDestroyed(), false);
});

test('não reabre canal que deixou de ser oficial e ignora eventos após parada', async t => {
  const f = monitored(t);
  f.start();
  await settle();
  f.rows = [];
  f.windows[0].webContents.emit('unresponsive');
  assert.equal(f.windows.length, 1);
  f.rows = [kick];
  f.start();
  f.stop();
  f.windows[1].webContents.emit('unresponsive');
  t.mock.timers.tick(60000);
  assert.equal(f.windows.length, 2);
  assert.equal(f.logs.length, 1);
  assert.equal(f.state().error, '');
});

test('crash antes e depois da abertura tem texto distinto, sem detalhes remotos', async t => {
  const f = monitored(t);
  f.start();
  f.windows[0].webContents.emit('render-process-gone', { reason:'privado' });
  assert.equal(f.state().error, 'Não foi possível abrir a live.');
  f.start();
  await settle();
  f.windows[1].webContents.emit('render-process-gone', { reason:'privado' });
  assert.equal(f.state().error, 'A live fechou ou travou depois de abrir.');
  assert.deepEqual(f.logs, ['Não foi possível abrir a live.', 'A live fechou ou travou depois de abrir.']);
  assert.equal(f.tick, null);
});

test('fechamento externo sem crash após abrir gera erro; Fechar pelo app não gera', async t => {
  const f = monitored(t);
  f.start();
  await settle();
  f.command('lives-app-close', kick);
  assert.deepEqual(f.logs, []);
  f.start();
  await settle();
  f.windows[1].destroy();
  assert.equal(f.state().error, 'A live fechou ou travou depois de abrir.');
  assert.deepEqual(f.logs, [f.state().error]);
});

test('a segunda carga ao mudar qualidade também tem prazo', async t => {
  const f = monitored(t);
  f.command('lives-app-config', { acceptedRisk:true, enabled:true, quality160:true });
  f.start();
  const first = f.windows[0];
  let reloads = 0;
  first.loadURL = () => { reloads++; return new Promise(() => {}); };
  await settle();
  assert.equal(reloads, 1);
  t.mock.timers.tick(30000);
  await settle();
  assert.equal(first.isDestroyed(), true);
  assert.equal(f.windows.length, 2);
  assert.equal(f.logs.length, 1);
  assert.equal(f.state().error, '');
});

test('parada durante carga pendente cancela prazo, sem erro nem reabertura', async t => {
  const f = monitored(t);
  f.BrowserWindow.prototype.loadURL = () => new Promise(() => {});
  f.start();
  f.tick();
  f.stop();
  await settle();
  t.mock.timers.tick(60000);
  assert.deepEqual(f.logs, []);
  assert.equal(f.windows.length, 1);
  assert.equal(f.tick, null);
});
