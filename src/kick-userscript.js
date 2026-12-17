// Script do Violentmonkey (Firefox) para a página da Kick. A cada 30 s ele conta para o app (em 127.0.0.1) em que canal
// a aba está, se a live está no ar, se o player está tocando, quem está logado e o saldo de pontos do canal. A resposta
// do app pode mandar trocar para outra live oficial (quando a atual acaba) ou recarregar a aba (player travado).
// As funções abaixo vão para dentro do script como texto (toString) e também são testadas aqui no app.
'use strict';

const KICK_SCRIPT_VERSION = '1.2.0';

// Páginas da Kick que não são canal.
const NOT_CHANNEL = ['', 'browse', 'categories', 'category', 'following', 'search', 'video', 'videos', 'clips', 'clip', 'settings', 'dashboard',
  'login', 'signup', 'auth', 'terms-of-service', 'privacy-policy', 'community-guidelines', 'dmca-policy', 'contact', 'help', 'about',
  'subscriptions', 'messages', 'notifications', 'creator', 'stream', 'drops', 'api', 'popout', 'kick-cash', 'wallet'];

function channelSlug(pathname, notChannel) {
  let first = String(pathname || '').split('/')[1] || '';
  try { first = decodeURIComponent(first); } catch (e) { return null; }
  const slug = first.toLowerCase();
  return /^[\w-]{1,40}$/.test(slug) && notChannel.indexOf(slug) < 0 ? slug : null;
}

// "1.234", "1,234", "12 345" -> número exato; "1.2K", "3M" -> aproximado.
function parsePoints(text) {
  const m = String(text || '').replace(/\s+/g, '').match(/(\d[\d.,]*)([kKmM])?/);
  if (!m) return null;
  if (m[2]) {
    const n = parseFloat(m[1].replace(',', '.'));
    if (!isFinite(n)) return null;
    return { value: Math.round(n * (/k/i.test(m[2]) ? 1e3 : 1e6)), approx: true };
  }
  const digits = m[1].replace(/[.,]/g, '');
  if (!/^\d{1,12}$/.test(digits)) return null;
  return { value: parseInt(digits, 10), approx: false };
}

// Acha um saldo de pontos dentro de uma resposta ou mensagem da Kick. "context" é o endereço ou o evento.
function findPoints(obj, context, path, depth) {
  if (!obj || typeof obj !== 'object' || depth > 6) return null;
  const keys = /^(points?|balance|channel_points|points_balance|current_points|total_points|user_points|available_points)$/i;
  for (const k of Object.keys(obj)) {
    const v = obj[k];
    if (typeof v === 'number' && isFinite(v) && v >= 0 && v < 1e12 && keys.test(k) && /point/i.test(context + ' ' + path + k)) {
      return { value: Math.floor(v), key: path + k };
    }
    if (v && typeof v === 'object') {
      const found = findPoints(v, context, path + k + '.', depth + 1);
      if (found) return found;
    }
  }
  return null;
}

// Daily Reward da Kick: entre os botões da página, o de pegar (texto exato e dentro de algo que fala de "daily" ou
// "diária") e o rastreador que abre o painel. items: [{ text, label, disabled, context }]. Devolve os índices (-1: não achou).
function dailyPick(items) {
  const claimText = /^(claim reward|claim|resgatar recompensa|resgatar|coletar recompensa|coletar|reivindicar recompensa|reivindicar|pegar recompensa|pegar)$/i;
  const daily = /daily reward|recompensas? di[aá]rias?/i;
  let claim = -1, tracker = -1;
  for (let i = 0; i < items.length; i++) {
    const it = items[i] || {}, text = String(it.text || '').replace(/\s+/g, ' ').trim();
    if (claim < 0 && !it.disabled && claimText.test(text) && /daily|di[aá]ri/i.test(String(it.context || ''))) claim = i;
    if (tracker < 0 && !claimText.test(text) && (daily.test(String(it.label || '')) || (text.length <= 40 && daily.test(text)))) tracker = i;
  }
  return { claim, tracker };
}

function screenPoints() {
  var nodes = document.querySelectorAll('[data-testid*="point" i], [aria-label*="point" i], [title*="point" i], [aria-label*="ponto" i], [class*="channel-point" i], [class*="ChannelPoint"]');
  for (var i = 0; i < nodes.length; i++) {
    var el = nodes[i], text = (el.textContent || '').trim() || el.getAttribute('aria-label') || el.getAttribute('title') || '';
    if (text.length > 40) continue;
    var p = parsePoints(text);
    if (p) return { value: p.value, approx: p.approx, src: 'tela' };
  }
  return null;
}

function buildUserscript({ port, token }) {
  if (!Number.isInteger(port) || !/^[a-f0-9]{16,64}$/.test(String(token))) throw new Error('Porta ou chave inválida.');
  const scriptUrl = `http://127.0.0.1:${port}/s/${token}/pokeidle-kick.user.js`;
  return `// ==UserScript==
// @name         PokeIdle Multi · vigia da Kick
// @namespace    pokeidle-multi
// @version      ${KICK_SCRIPT_VERSION}
// @description  Conta para o PokeIdle Multi se a live da Kick está tocando e se os pontos sobem; troca para outra live oficial quando a atual acaba.
// @match        https://kick.com/*
// @grant        GM_xmlhttpRequest
// @connect      127.0.0.1
// @inject-into  auto
// @run-at       document-start
// @noframes
// @updateURL    ${scriptUrl}
// @downloadURL  ${scriptUrl}
// ==/UserScript==
(function () {
  'use strict';
  var APP = 'http://127.0.0.1:${port}/kick/status';
  var TOKEN = '${token}';
  var VERSION = '${KICK_SCRIPT_VERSION}';
  var EVERY = 30000;
  var NOT_CHANNEL = ${JSON.stringify(NOT_CHANNEL)};
  ${channelSlug.toString()}
  ${parsePoints.toString()}
  ${findPoints.toString()}
  ${dailyPick.toString()}

  // Cada aba tem um nome próprio (fica na aba mesmo quando a página recarrega ou troca de canal).
  var TAB = '';
  try { TAB = sessionStorage.getItem('pokeidle-kick-tab') || ''; } catch (e) { /* sem armazenamento */ }
  if (!/^[a-z0-9]{6,24}$/.test(TAB)) {
    TAB = Math.random().toString(36).slice(2, 12) + Date.now().toString(36).slice(-4);
    try { sessionStorage.setItem('pokeidle-kick-tab', TAB); } catch (e) { /* vale até recarregar */ }
  }
  var MODE = typeof GM_info === 'object' && GM_info && GM_info.injectInto ? String(GM_info.injectInto) : '';

  // Quem está logado: lê a resposta que a própria página recebe ao pedir o usuário atual.
  var USER_URL = /\\/api\\/v\\d+\\/user(\\?|$)|\\/api\\/v\\d+\\/user\\/me\\b|\\/current-user\\b/;
  var sniffedUser = null; // { login, loggedIn }
  function sniffUser(status, text) {
    if (status === 401 || status === 403) { sniffedUser = { login: null, loggedIn: false }; return; }
    try { var d = JSON.parse(text); var name = d && (d.username || (d.data && d.data.username) || (d.user && d.user.username)); if (name) sniffedUser = { login: String(name).toLowerCase(), loggedIn: true }; } catch (e) { /* idem */ }
  }

  // Pontos: lê o que a própria página da Kick recebe (respostas e mensagens do servidor), sem pedir nada a mais.
  var sniffed = null; // { slug, value, src, at }
  function sniff(text, context) {
    if (typeof text !== 'string' || text.length > 200000 || !/point/i.test(context + text.slice(0, 20000))) return;
    var data;
    try { data = JSON.parse(text); } catch (e) { return; }
    if (data && typeof data.data === 'string') { try { data = { event: data.event, data: JSON.parse(data.data) }; } catch (e) { /* fica como veio */ } context += ' ' + (data.event || ''); }
    var found = findPoints(data, context, '', 0);
    if (found) sniffed = { slug: channelSlug(location.pathname, NOT_CHANNEL), value: found.value, at: Date.now(),
      src: (String(context).replace(/^https?:\\/\\/[^/]+/, '').split('?')[0] + ' > ' + found.key).slice(0, 80) };
  }
  var page = window;
  var nativeFetch = page.fetch.bind(page);
  try {
    page.fetch = function () {
      var args = arguments, url = '';
      try { url = String(args[0] && args[0].url ? args[0].url : args[0]); } catch (e) { /* sem endereço */ }
      return nativeFetch.apply(null, args).then(function (res) {
        try {
          if (/point|reward/i.test(url)) res.clone().text().then(function (t) { sniff(t, url); }, function () {});
          if (USER_URL.test(url)) { var status = res.status; res.clone().text().then(function (t) { sniffUser(status, t); }, function () {}); }
        } catch (e) { /* nunca atrapalha a página */ }
        return res;
      });
    };
    var open = page.XMLHttpRequest.prototype.open, sendXhr = page.XMLHttpRequest.prototype.send;
    page.XMLHttpRequest.prototype.open = function (method, url) { this.__pokeidleUrl = String(url); return open.apply(this, arguments); };
    page.XMLHttpRequest.prototype.send = function () {
      var xhr = this;
      xhr.addEventListener('load', function () {
        try {
          var text = xhr.responseType === '' || xhr.responseType === 'text' ? xhr.responseText : '';
          if (/point|reward/i.test(xhr.__pokeidleUrl)) sniff(text, xhr.__pokeidleUrl);
          if (USER_URL.test(xhr.__pokeidleUrl)) sniffUser(xhr.status, text);
        } catch (e) { /* idem */ }
      });
      return sendXhr.apply(this, arguments);
    };
    var NativeSocket = page.WebSocket;
    page.WebSocket = new Proxy(NativeSocket, { construct: function (target, args) {
      var socket = Reflect.construct(target, args);
      socket.addEventListener('message', function (e) { if (typeof e.data === 'string' && /point/i.test(e.data)) sniff(e.data, 'ws'); });
      return socket;
    } });
  } catch (e) { /* sem acesso à página: segue só com a tela */ }

  // Plano B: o saldo que aparece embaixo do campo do chat.
  ${screenPoints.toString()}

  var liveCache = { slug: null, at: 0, live: null };
  function channelLive(slug) {
    if (liveCache.slug === slug && Date.now() - liveCache.at < 60000) return Promise.resolve(liveCache.live);
    return nativeFetch(location.origin + '/api/v2/channels/' + slug, { credentials: 'include', headers: { Accept: 'application/json' } })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (d) { liveCache = { slug: slug, at: Date.now(), live: Boolean(d && d.livestream && d.livestream.is_live !== false) }; return liveCache.live; },
        function () { liveCache = { slug: slug, at: Date.now(), live: null }; return null; });
  }
  // Pede o usuário atual uma vez a cada 5 min; só confia numa resposta com nome (sem nome, vale o que a página recebeu).
  var askedAt = 0;
  function askUser() {
    if (Date.now() - askedAt < 5 * 60000 || (sniffedUser && sniffedUser.login)) return Promise.resolve();
    askedAt = Date.now();
    return nativeFetch(location.origin + '/api/v1/user', { credentials: 'include', headers: { Accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.text().then(function (t) { sniffUser(200, t); }) : null; }, function () { return null; });
  }

  var lastTime = null, stopped = 0;
  function player() {
    var videos = [].slice.call(document.querySelectorAll('video'));
    videos.sort(function (a, b) { return b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight; });
    var v = videos[0];
    if (!v) { lastTime = null; return { hasVideo: false, playing: false, muted: null, video: null }; }
    var t = v.currentTime, advancing = lastTime !== null && t !== lastTime;
    lastTime = t;
    return { hasVideo: true, playing: !v.paused && !v.ended && v.readyState >= 2 && advancing, muted: v.muted || v.volume === 0, video: v };
  }

  function send(report) {
    return new Promise(function (resolve) {
      GM_xmlhttpRequest({ method: 'POST', url: APP, data: JSON.stringify(report), timeout: 10000,
        headers: { 'Content-Type': 'application/json', 'X-PokeIdle-Token': TOKEN },
        onload: function (r) { var body = null; try { body = typeof r.response === 'object' && r.response ? r.response : JSON.parse(r.responseText); } catch (e) { /* sem resposta */ } resolve(r.status === 200 ? body : null); },
        onerror: function () { resolve(null); }, ontimeout: function () { resolve(null); } });
    });
  }

  // Daily Reward: só a aba que o app escolher (a mais antiga) confere, a cada 10 min; depois de pegar, espera 20 h.
  // O horário em que pegou fica guardado na Kick (vale para as outras abas também).
  var DAILY_KEY = 'pokeidle-kick-daily', DAILY_EVERY = 10 * 60000, DAILY_AFTER = 20 * 3600000;
  var afterReply = null, dailyOn = false, dailyNext = 0, dailyStatus = null;
  function dailyLast() { try { return typeof localStorage === 'undefined' ? 0 : Number(JSON.parse(localStorage.getItem(DAILY_KEY) || '{}').claimedAt) || 0; } catch (e) { return 0; } }
  function dailyMark() { try { if (typeof localStorage !== 'undefined') localStorage.setItem(DAILY_KEY, JSON.stringify({ claimedAt: Date.now() })); } catch (e) { /* sem armazenamento */ } }
  function dailyItems() {
    var nodes = [].slice.call(document.querySelectorAll('button, [role="button"], a'));
    return nodes.map(function (el) {
      var context = '', up = el.parentElement;
      for (var k = 0; up && k < 6; k++, up = up.parentElement) {
        var around = (up.getAttribute ? up.getAttribute('aria-label') || '' : '') + ' ' + String(up.textContent || '').slice(0, 300);
        if (/daily|di[aá]ri/i.test(around)) { context = around; break; }
      }
      return { el: el, text: String(el.textContent || '').slice(0, 60), label: (el.getAttribute('aria-label') || '') + ' ' + (el.getAttribute('title') || ''),
        disabled: el.disabled === true || el.getAttribute('aria-disabled') === 'true', context: context };
    });
  }
  function closePopups() {
    var buttons = [].slice.call(document.querySelectorAll('[role="dialog"] button, [aria-modal="true"] button'));
    for (var i = 0; i < buttons.length; i++) {
      var name = String(buttons[i].getAttribute('aria-label') || buttons[i].textContent || '').trim();
      if (/^(close|fechar|ok|continue|continuar|got it|entendi|×)$/i.test(name)) { try { buttons[i].click(); } catch (e) { /* idem */ } return; }
    }
    try { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true })); } catch (e) { /* idem */ }
  }
  function dailyClaim(el) {
    try { el.click(); } catch (e) { return; }
    dailyMark(); dailyStatus = 'claimed';
    afterReply = closePopups; // Espera o próximo relatório autorizado (depois da roleta).
  }
  function dailyCheck() {
    var t = Date.now();
    if (!dailyOn || t < dailyNext || t - dailyLast() < DAILY_AFTER) return;
    dailyNext = t + DAILY_EVERY;
    var items = dailyItems(), pick = dailyPick(items);
    if (pick.claim >= 0) { dailyClaim(items[pick.claim].el); return; }
    if (pick.tracker < 0) { dailyStatus = 'missing'; return; }
    try { items[pick.tracker].el.click(); } catch (e) { return; }
    afterReply = function () {
      var again = dailyItems(), next = dailyPick(again);
      if (next.claim >= 0) { dailyClaim(again[next.claim].el); return; }
      dailyStatus = 'waiting';
      closePopups();
    };
  }

  var running = false, lastLive = null;
  function tick() {
    if (running) return;
    running = true;
    var slug = channelSlug(location.pathname, NOT_CHANNEL), p = player();
    Promise.all([slug ? channelLive(slug) : Promise.resolve(null), askUser()]).then(function (got) {
      var live = got[0];
      lastLive = live;
      var pts = sniffed && sniffed.slug === slug ? sniffed : screenPoints();
      // O saldo de pontos só aparece para quem está logado.
      var loggedIn = sniffedUser ? sniffedUser.loggedIn : (pts ? true : null);
      var daily = dailyStatus; dailyStatus = null;
      return send({ v: VERSION, tab: TAB, mode: MODE, slug: slug, live: live, playing: p.playing, hasVideo: p.hasVideo, muted: p.muted, hidden: document.hidden,
        login: sniffedUser ? sniffedUser.login : null, loggedIn: loggedIn,
        points: pts ? pts.value : null, approx: Boolean(pts && pts.approx), pointsSource: pts ? pts.src : '', url: location.href.slice(0, 200), daily: daily });
    }).then(function (reply) {
      if (!reply || reply.ok !== true || reply.enabled === false) { afterReply = null; stopped = 0; dailyOn = false; return; }
      // Player parado com a live no ar: tenta dar play de novo (sem som, como a Kick permite).
      if (lastLive && p.hasVideo && !p.playing) { stopped++; if (stopped >= 2) { try { var r = p.video.play(); if (r && r.catch) r.catch(function () {}); } catch (e) { /* idem */ } } } else stopped = 0;
      dailyOn = reply.daily === true;
      if (reply && typeof reply.go === 'string' && /^[\\w-]{1,40}$/.test(reply.go) && reply.go.toLowerCase() !== slug) { location.assign('https://kick.com/' + reply.go); return; }
      if (reply && reply.reload === true) { location.reload(); return; }
      var nextAction = afterReply; afterReply = null;
      if (dailyOn && nextAction) nextAction();
      else if (lastLive) dailyCheck();
    }).then(function () { running = false; }, function () { running = false; });
  }
  setTimeout(function () { tick(); setInterval(tick, EVERY); }, 5000);
})();
`;
}

module.exports = { buildUserscript, channelSlug, parsePoints, screenPoints, findPoints, dailyPick, NOT_CHANNEL, KICK_SCRIPT_VERSION };
