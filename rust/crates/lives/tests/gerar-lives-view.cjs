// Gera fixtures/lives_view.json: roteiros de src/lives-view.js com BrowserWindow e sessão simulados.
// Cada passo faz uma coisa, espera as promessas e guarda os efeitos. Nenhum script é executado.
'use strict';
const { EventEmitter } = require('node:events');
const { createLivesView, clearLives } = require('../../../../src/lives-view');
const { rewardScript, actions } = require('../../../../src/lives-recompensas');
const { sorteio, assentar, copia, gravar } = require('./gerar-comum.cjs');

let atual; // O roteiro em curso recebe os temporizadores do original.
globalThis.setTimeout = (f, ms) => { const p = atual.ultima; atual.efeitos.find(x => x[1] === p.op && ['carregar', 'executar'].includes(x[0])).push(ms); p.vencer = f; return p; };
globalThis.clearTimeout = p => { p.vencer = null; };

const endereco = alvo => (alvo.channel ? (alvo.platform === 'kick' ? 'https://kick.com/' : 'https://www.twitch.tv/') + alvo.channel.toLowerCase() : '');
function script(alvo, codigo) {
  const inicio = `if (location.href !== ${JSON.stringify(endereco(alvo))}) throw Error(); `;
  if (!codigo.startsWith(inicio)) throw Error('guarda do endereço');
  const s = codigo.slice(inicio.length);
  if (s.startsWith('(function qualityPreference')) return ['qualidade', s.endsWith(')(true)')];
  if (s.startsWith('(function playerStatus')) return ['estado'];
  for (const a of actions) for (const f of [false, true]) if ((a !== 'dailyKick' || alvo.platform === 'kick') && s === rewardScript(alvo.platform, a, f)) return ['recompensa', a, a === 'dailyKick' ? f : null];
  throw Error('script desconhecido');
}

function roteiro(alvo, qualidade, opcoes) {
  const e = { efeitos: [], ops: 0, passos: [], pendentes: new Map(), url: '', carregando: false, viva: true };
  atual = e;
  const sessao = new EventEmitter();
  Object.assign(sessao, { setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, setDisplayMediaRequestHandler() {}, webRequest: { onBeforeRequest(f) { e.antes = f; } } });
  const pedir = (...x) => { const op = ++e.ops; e.efeitos.push([x[0], op, ...x.slice(1)]); return new Promise((ok, falha) => { e.ultima = { op, ok, falha, tipo: x[0] }; e.pendentes.set(op, e.ultima); }); };
  class BrowserWindow extends EventEmitter {
    constructor(o) {
      super();
      e.opcoes = o; e.popup = this;
      this.webContents = e.wc = Object.assign(new EventEmitter(), {
        id: 1, mainFrame: { get url() { return e.url; } }, isDestroyed: () => !e.viva, setAudioMuted() {}, setWindowOpenHandler() {},
        isLoadingMainFrame: () => e.carregando, getOSProcessId: () => 4321, reload: () => e.efeitos.push(['recarregar']),
        insertCSS: css => pedir('inserirCss', css), removeInsertedCSS: chave => pedir('removerCss', chave),
        executeJavaScriptInIsolatedWorld: (mundo, [{ code }]) => { if (mundo !== 1) throw Error('mundo'); return pedir('executar', script(alvo, code)); }
      });
    }
    loadURL(url) { if (url !== (endereco(alvo) || url)) throw Error('endereço'); e.destino = url; return pedir('carregar'); }
    setTitle(t) { e.efeitos.push(['titulo', t]); }
    show() { e.efeitos.push(['mostrar']); }
    isDestroyed() { return !e.viva; }
    destroy() { e.viva = false; e.efeitos.push(['destruir']); this.emit('closed'); }
  }
  const abrir = createLivesView({ BrowserWindow, parent: () => 'mae', session: { fromPartition: p => { e.particao = p; return sessao; } } });
  let janela, erro;
  try { janela = abrir(alvo, qualidade, (failed, extra) => e.efeitos.push(['fechou', failed, extra]), opcoes); } catch (x) { erro = x.message; }
  const inicio = { alvo, qualidade, opcoes, efeitos: copia(e.efeitos), ...(erro ? { erro } : { url: e.destino, janela: { ...copia(e.opcoes), parent: e.opcoes.parent ?? null } }) };
  const seguir = (promessa, saida) => {
    if (!(promessa instanceof Promise)) { saida.valor = promessa; return; }
    const { op } = e.ultima;
    saida.pedido = op;
    promessa.then(v => e.efeitos.push(['resposta', op, { ok: v }]), () => e.efeitos.push(['resposta', op, { falhou: true }]));
  };
  e.passo = async (op, extra = {}) => {
    atual = e;
    e.efeitos = [];
    const saida = {};
    try {
      if (op === 'url') e.url = extra.url;
      if (op === 'navegou') { e.url = extra.url; e.wc.emit(extra.interna ? 'did-navigate-in-page' : 'did-navigate'); }
      if (op === 'terminou') e.wc.emit('did-finish-load');
      if (op === 'caiu') e.wc.emit('render-process-gone');
      if (op === 'travou') e.wc.emit('unresponsive');
      if (op === 'fechada') { if (e.viva) { e.viva = false; e.popup.emit('closed'); } }
      if (op === 'destruir') janela.destroy();
      if (op === 'opcoes') janela.setOptions(extra.v);
      if (op === 'ler') seguir(janela.read(), saida);
      if (op === 'recompensa') { e.carregando = !!extra.carregando; seguir(janela.reward(extra.acao, extra.follow), saida); }
      if (op === 'recarregar') { e.carregando = !!extra.carregando; saida.valor = janela.reload(); }
      if (op === 'vencer') { const p = e.pendentes.get(extra.n); if (p?.vencer) p.vencer(); }
      if (op === 'responder') { const p = e.pendentes.get(extra.n); e.pendentes.delete(extra.n); extra.falha ? p.falha(Error('x')) : p.ok(p.tipo === 'inserirCss' ? 'css' + extra.n : extra.v); }
    } catch (x) { saida.erro = x.message; }
    e.carregando = false;
    await assentar();
    const consultas = {};
    for (const [tipo, url] of [['mainFrame', e.url], ['image', 'https://a.jtvnw.net/x.png'], ['media', 'https://a.ttvnw.net/x'], ['xhr', 'https://web.kick.com/a']]) e.antes({ webContentsId: 1, resourceType: tipo, url }, r => { consultas[tipo] = r.cancel; });
    e.passos.push({ op, ...copia(extra), ...copia(saida), efeitos: copia(e.efeitos), pronta: janela.isReady(), pid: janela.pid(), cancela: consultas });
  };
  e.bloqueia = (nome, url, isMainFrame) => { let b = false; e.wc.emit(nome, { url, isMainFrame, preventDefault() { b = true; } }); return b; };
  e.inicio = inicio;
  return e;
}
const tw = { platform: 'twitch', channel: 'abc' }, kick = { platform: 'kick', channel: 'ab-c' };
const roteiros = [];
const novo = (...a) => { const e = roteiro(...a); roteiros.push({ inicio: e.inicio, passos: e.passos }); return e; };
const ultima = (e, tipo) => [...e.pendentes].filter(([, p]) => p.tipo === tipo).at(-1)?.[0];
async function carregar(e, alvo, mudou = false) {
  const url = endereco(alvo) || e.destino;
  await e.passo('navegou', { url });
  await e.passo('terminou');
  await e.passo('responder', { n: ultima(e, 'carregar') });
  if (!alvo.channel) return;
  await e.passo('responder', { n: ultima(e, 'executar'), v: mudou });
  if (mudou === true) { await e.passo('navegou', { url }); await e.passo('terminou'); await e.passo('responder', { n: ultima(e, 'carregar') }); }
}

(async () => {
  for (const alvo of [{}, { platform: 'x' }, { platform: 'x', channel: 'abc' }, { platform: 'twitch', channel: 'a' }, { platform: 'kick', channel: 'a b' }, { platform: 'twitch', channel: '' }, { platform: 'kick' }, { platform: 'twitch', channel: 'ABC' }]) novo(alvo, true, undefined);
  // Login: sem prazo, sem script, título do host, fecha se sair do destino.
  for (const alvo of [{ platform: 'kick' }, { platform: 'twitch' }]) for (const fim of ['fora', 'falha', 'travou', 'caiu', 'fechada', 'destruir']) {
    const e = novo(alvo, true, { hideChat: true, saveData: true });
    await carregar(e, alvo);
    await e.passo('navegou', { url: alvo.platform === 'kick' ? 'https://kick.com/a' : 'https://passport.twitch.tv/x' });
    for (const [op, x] of [['ler'], ['recompensa', { acao: 'autoBau', follow: false }], ['recarregar'], ['opcoes', { v: { hideChat: false, saveData: true } }]]) await e.passo(op, x);
    if (fim === 'fora') await e.passo('navegou', { url: 'https://evil.test/', interna: true });
    else if (fim !== 'falha') await e.passo(fim);
    await e.passo('destruir');
  }
  { const e = novo({ platform: 'kick' }, false); await e.passo('responder', { n: 1, falha: true }); }
  // Live: cada etapa da carga com sucesso, falha, prazo vencido e página trocada.
  for (const alvo of [tw, kick]) for (const etapa of [0, 1, 2]) for (const modo of ['falha', 'vence', 'fora', 'fechada', 'travou', 'caiu', 'destruir']) {
    const e = novo(alvo, true, { hideChat: etapa === 1 });
    const url = endereco(alvo);
    await e.passo('navegou', { url });
    if (etapa > 0) await e.passo('responder', { n: ultima(e, 'carregar') });
    if (etapa > 1) await e.passo('responder', { n: ultima(e, 'executar'), v: true });
    const n = Math.max(...[...e.pendentes].filter(([, p]) => p.tipo !== 'inserirCss').map(([k]) => k));
    if (modo === 'falha') await e.passo('responder', { n, falha: true });
    else if (modo === 'vence') await e.passo('vencer', { n });
    else if (modo === 'fora') { await e.passo('url', { url: 'https://kick.com/outra' }); await e.passo('responder', { n, v: true }); await e.passo('navegou', { url: 'https://kick.com/outra' }); }
    else await e.passo(modo);
    if (e.pendentes.has(n)) await e.passo('responder', { n, v: false });
    await e.passo('ler'); await e.passo('destruir');
  }
  // Pronta: leituras, recompensas, recarga, prazos e fechamento com pedidos em curso.
  for (const alvo of [tw, kick]) for (const mudou of [false, true, 1, 'true', undefined]) {
    const e = novo(alvo, false, {});
    await e.passo('ler'); await e.passo('recompensa', { acao: 'autoBau', follow: false }); await e.passo('recarregar');
    await carregar(e, alvo, mudou);
    for (const acao of [...actions, 'outra']) for (const follow of [false, true]) await e.passo('recompensa', { acao, follow });
    await e.passo('recompensa', { acao: 'autoBau', follow: false, carregando: true });
    await e.passo('recarregar', { carregando: true }); await e.passo('recarregar');
    await e.passo('ler');
    for (const [n, p] of [...e.pendentes].slice(0, 3)) await e.passo('responder', p.tipo === 'executar' && n % 2 ? { n, falha: true } : { n, v: 'tocando' });
    await e.passo('url', { url: 'https://kick.com/outra' });
    await e.passo('ler'); await e.passo('recompensa', { acao: 'autoBau', follow: false }); await e.passo('recarregar');
    await e.passo('url', { url: endereco(alvo) });
    await e.passo('ler');
    await e.passo('vencer', { n: ultima(e, 'executar') });
    await e.passo('ler'); await e.passo('recarregar');
  }
  // Chat reexibido com a página fora do destino: a folha só sai na troca seguinte, mesmo com valor que não é booleano.
  for (const hideChat of [1, undefined, false]) {
    const e = novo(kick, false, { hideChat: true });
    await carregar(e, kick);
    await e.passo('responder', { n: ultima(e, 'inserirCss') });
    await e.passo('url', { url: 'https://kick.com/outra' });
    await e.passo('opcoes', { v: { hideChat: false } });
    await e.passo('url', { url: endereco(kick) });
    await e.passo('opcoes', { v: { hideChat } });
  }
  // Chat escondido: trocas no meio das folhas, falhas e páginas novas.
  for (let semente = 1; semente <= 80; semente++) {
    const r = sorteio(semente), alvo = r.um([tw, kick]), e = novo(alvo, r.chance(0.3), { hideChat: r.chance(0.7), saveData: r.chance(0.5) });
    if (r.chance(0.8)) await carregar(e, alvo, r.chance(0.3));
    for (let k = 0; k < 30; k++) {
      const n = e.pendentes.size ? r.um([...e.pendentes.keys()]) : 0, x = r.proximo();
      if (n && x < 0.5) await e.passo('responder', r.chance(0.12) && e.pendentes.get(n).tipo !== 'carregar' ? { n, falha: true } : { n, v: r.um([true, false, 'tocando']) });
      else if (x < 0.7) await e.passo('opcoes', { v: r.um([{ hideChat: true, saveData: true }, { hideChat: true }, { hideChat: false, saveData: false }, { hideChat: false, saveData: 1 }, { hideChat: 1 }, {}]) });
      else if (x < 0.8) await e.passo('terminou');
      else if (x < 0.85) await e.passo('ler');
      else if (x < 0.89) await e.passo('recompensa', { acao: r.um(actions), follow: r.chance(0.5) });
      else if (x < 0.93) await e.passo('navegou', { url: endereco(alvo) });
      else if (x < 0.95) await e.passo('recarregar');
      else if (x < 0.96 && n) await e.passo('vencer', { n });
      else if (x < 0.975) await e.passo('url', { url: r.um(['https://kick.com/x', endereco(alvo)]) });
      else if (x < 0.98) await e.passo(r.um(['travou', 'caiu', 'fechada', 'destruir']));
    }
  }
  const nav = [];
  const urls = ['https://www.twitch.tv/abc', 'https://www.twitch.tv/abc/', 'https://www.twitch.tv/login', 'https://id.twitch.tv/x', 'https://a.ttvnw.net/', 'https://kick.com/ab-c', 'https://kick.com/', 'https://web.kick.com/x', 'https://a.playback.live-video.net/', 'https://evil.test/', 'about:blank', ''];
  for (const alvo of [tw, kick, { platform: 'twitch' }, { platform: 'kick' }]) for (const evento of ['will-navigate', 'will-redirect', 'will-frame-navigate']) for (const url of urls) for (const principal of [true, false, undefined]) {
    nav.push({ alvo, url, principal, saida: roteiro(alvo, false, {}).bloqueia(evento, url, principal) });
  }
  const limpezas = [];
  for (const r of [[true, true, true], [true, false, true], [false, false, false]]) {
    const f = i => async () => { if (!r[i]) throw Error('x'); };
    let erro = null;
    try { await clearLives({ fromPartition: () => ({ clearStorageData: f(0), clearCache: f(1), clearAuthCache: f(2) }) }); } catch (x) { erro = x.message; }
    limpezas.push({ r, erro });
  }
  gravar('lives_view', { roteiros, nav, limpezas });
})();
