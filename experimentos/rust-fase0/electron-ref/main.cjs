'use strict';
// Referência Electron da prova fase 0: MESMO roteiro, página, extensão e tempos de ../prova-tauri/src/main.rs,
// com as escolhas do app real (src/main.js): uma janela, 4 WebContentsView com partition persist:, sandbox,
// backgroundThrottling false (economia desligada, o padrão), session.extensions.loadExtension antes de navegar,
// webContents.debugger com Network.enable e executeJavaScript(código, true). Só páginas sintéticas em 127.0.0.1.
const { app, BrowserWindow, WebContentsView, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const env = (k, padrao) => process.env[k] ?? padrao;
const cfg = {
  url: env('FASE0_URL', 'http://127.0.0.1:47800'),
  saida: env('FASE0_SAIDA', path.join(process.cwd(), 'saida')),
  dados: env('FASE0_DADOS', path.join(process.cwd(), 'dados')),
  ext: env('FASE0_EXT', path.join(__dirname, '..', 'extensao', 'fase0-sintetica')),
  modo: env('FASE0_MODO', 'oculta'),
  segundosOculta: Number(env('FASE0_SEGUNDOS_OCULTA', '60')) || 60,
  rodada: Number(env('FASE0_RODADA', '1')) || 1,
  medir: env('FASE0_MEDIR', '0') === '1',
  nonce: env('FASE0_NONCE', '') || crypto.randomUUID().replace(/-/g, '')
};
fs.mkdirSync(cfg.saida, { recursive: true });
fs.mkdirSync(cfg.dados, { recursive: true });
app.setPath('userData', cfg.dados); // pasta própria: nunca a do app real

const INJETADO = 'window.__fase0Injetado = { em: Date.now(), principal: window === window.top };';
// Mesma expressão do Tauri: a promessa resolve depois de um setTimeout real; o gesto é lido antes da espera.
const RELATORIO = "(async () => { const gesto = navigator.userActivation ? navigator.userActivation.isActive : null; const t0 = performance.now(); await new Promise(ok => setTimeout(ok, 200)); const r = typeof window.__fase0Relatorio === 'function' ? window.__fase0Relatorio() : null; return { relatorio: r, gesto, esperouMs: performance.now() - t0 }; })()";
const GESTO = 'navigator.userActivation ? navigator.userActivation.isActive : null';
const PRONTA = "document.readyState === 'complete' && typeof window.__fase0Relatorio === 'function'";
const COCKPIT_PRONTO = "document.readyState === 'complete' && typeof chrome !== 'undefined' && !!(chrome.storage && chrome.storage.local)";
const COCKPIT_LER = "new Promise((ok, falha) => chrome.storage.local.get(['conta', 'nonce', 'em'], r => chrome.runtime.lastError ? falha(new Error(chrome.runtime.lastError.message)) : ok({ valor: r, id: chrome.runtime.id, url: location.href })))";

const dormir = ms => new Promise(ok => setTimeout(ok, ms));
const comPrazo = (p, ms, texto) => Promise.race([p, dormir(ms).then(() => { throw new Error(texto); })]);
const marcar = nome => fs.writeFileSync(path.join(cfg.saida, nome), String(process.pid));
const particao = i => `persist:fase0-conta-${i + 1}`;
const extensoes = ses => ses.extensions || ses; // Electron 36+: session.extensions

// Vigia: se algo travar, encerra com código 3 para a CI não ficar presa.
setTimeout(() => { try { marcar('vigia-estourou'); } catch { /* ignora */ } process.exit(3); }, (cfg.segundosOculta + 300) * 1000).unref();

async function avaliar(wc, codigo, ms = 15000, gesto = false) {
  return comPrazo(wc.executeJavaScript(codigo, gesto), ms, 'tempo esgotado');
}
async function esperar(wc, condicao, ms) {
  const fim = Date.now() + ms;
  let ultimo = 'nunca avaliou';
  while (Date.now() < fim) {
    try { if (await avaliar(wc, condicao, 5000, false) === true) return; ultimo = 'condição ainda falsa'; }
    catch (e) { ultimo = String(e.message || e); }
    await dormir(500);
  }
  throw new Error(`tempo esgotado (${ultimo})`);
}

function novoCdp() { return { criados: 0, recebidos: 0, recebidosJogo: 0, enviados: 0, enviadosJogo: 0, fora: 0, duplicados: 0, fechados: 0, sockets: new Map(), amostra: null, janelas: {} }; }
const JANELA_MS = 10000; // atividade por janela de 10 s do relógio monotônico do host
const cdpJson = c => ({ criados: c.criados, recebidos: c.recebidos, recebidosJogo: c.recebidosJogo, enviados: c.enviados, enviadosJogo: c.enviadosJogo,
  fora: c.fora, duplicados: c.duplicados, fechados: c.fechados, socketsConta: c.sockets.size, amostra: c.amostra, janelas: structuredClone(c.janelas), agoraMs: Date.now(), monoMs: performance.now() });

// Mesma regra do Tauri (registrar): só o socket /ws?n=RODADA&c=N da conta; quadro de outra conta ou fora do formato vira
// "fora"; sequência que não avança vira "duplicados".
function registrar(cdp, conta, metodo, p) {
  if (metodo === 'Network.webSocketCreated') { cdp.criados++; if (String(p?.url).endsWith(`/ws?n=${cfg.nonce}&c=${conta}`)) cdp.sockets.set(p.requestId, { tick: 0, ping: 0 }); return; }
  if (metodo === 'Network.webSocketClosed') { cdp.fechados++; return; }
  const recebido = metodo === 'Network.webSocketFrameReceived';
  if (!recebido && metodo !== 'Network.webSocketFrameSent') return;
  if (recebido) cdp.recebidos++; else cdp.enviados++;
  const seq = cdp.sockets.get(p?.requestId);
  if (!seq) return;
  const carga = String(p?.response?.payloadData ?? '');
  let q = null;
  try { q = JSON.parse(carga); } catch { /* fora do formato */ }
  const n = recebido ? (q?.t === 'tick' ? q.n : undefined) : q?.ping;
  if (!Number.isInteger(n) || typeof q?.c !== 'string' || q.c !== conta) { cdp.fora++; return; }
  const chave = recebido ? 'tick' : 'ping';
  if (n <= seq[chave]) { cdp.duplicados++; return; }
  seq[chave] = n;
  const k = Math.floor(performance.now() / JANELA_MS);
  const j = cdp.janelas[k] ??= { r: 0, e: 0 };
  j[recebido ? 'r' : 'e']++;
  if (recebido) { cdp.recebidosJogo++; if (!cdp.amostra) cdp.amostra = carga.slice(0, 60); } else cdp.enviadosJogo++;
}

// Uma WebContentsView que nunca navegou não tem renderer: no Electron 44 o debugger.sendCommand fica sem resposta para
// sempre (o roteiro parava em Network.enable da conta 1 e só o vigia encerrava, com código 3). Por isso a view carrega
// about:blank antes (sem rede, sem script da conta) e todo comando CDP tem prazo: se falhar, vira erro registrado na conta.
const CDP_MS = 10000;
const cdpComando = (dbg, metodo, p) => comPrazo(dbg.sendCommand(metodo, p), CDP_MS, `${metodo} sem resposta em ${CDP_MS / 1000} s`);
async function preparar(wc, cdp, conta) {
  await comPrazo(wc.loadURL('about:blank'), CDP_MS, 'about:blank não carregou');
  const dbg = wc.debugger;
  dbg.attach('1.3');
  dbg.on('message', (_e, metodo, p) => registrar(cdp, conta, metodo, p));
  await cdpComando(dbg, 'Network.enable', { maxTotalBufferSize: 1048576, maxResourceBufferSize: 262144, maxPostDataSize: 0 });
  await cdpComando(dbg, 'Page.enable');
  await cdpComando(dbg, 'Page.addScriptToEvaluateOnNewDocument', { source: INJETADO });
}

async function cockpit(i, id) {
  const win = new BrowserWindow({ show: false, width: 800, height: 600,
    webPreferences: { session: session.fromPartition(particao(i)), nodeIntegration: false, contextIsolation: true, sandbox: true, spellcheck: false } });
  try {
    await comPrazo(win.loadURL(`chrome-extension://${id}/cockpit.html`), 15000, 'o cockpit não carregou');
    await esperar(win.webContents, COCKPIT_PRONTO, 20000);
    return { ok: true, leitura: await avaliar(win.webContents, COCKPIT_LER, 10000) };
  } catch (e) { return { ok: false, erro: String(e.message || e) }; }
  finally { if (!win.isDestroyed()) win.destroy(); }
}

async function foto(views, cdps, porConta, nome) {
  for (let i = 0; i < views.length; i++) {
    let pagina;
    try { pagina = await avaliar(views[i].webContents, RELATORIO, 15000, true); } catch (e) { pagina = { erro: String(e.message || e) }; }
    porConta[i][nome] = { hostMs: Date.now(), pagina };
    porConta[i].cdp[nome] = cdpJson(cdps[i]);
  }
}

// Processos que o Electron diz usar (app.getAppMetrics): o PowerShell confere se todos entraram na medição.
function gravarProcessos(fase) {
  const pids = app.getAppMetrics().map(m => ({ pid: m.pid, tipo: m.type }));
  fs.writeFileSync(path.join(cfg.saida, `processos-${fase}.json`), JSON.stringify({ fonte: 'app.getAppMetrics', hostPid: process.pid, pids, erros: [] }, null, 2));
}
// Estado segundo o Electron (diagnóstico; o veredito usa o que o PowerShell lê do Windows).
const estadoJanela = win => ({ visivel: win.isVisible(), minimizada: win.isMinimized(), monoMs: performance.now() });

async function principal() {
  const erros = [];
  const inicio = Date.now();
  const win = new BrowserWindow({ width: 1280, height: 800, show: true, title: 'Prova fase 0 (sintética) — Electron' });
  const views = [], cdps = [], porConta = [];
  for (let i = 0; i < 4; i++) {
    const view = new WebContentsView({ webPreferences: { partition: particao(i), nodeIntegration: false, contextIsolation: true,
      sandbox: true, spellcheck: false, backgroundThrottling: false } });
    win.contentView.addChildView(view);
    view.setBounds({ x: (i % 2) * 640, y: Math.floor(i / 2) * 400, width: 640, height: 400 });
    views.push(view); cdps.push(novoCdp());
    porConta.push({ conta: i + 1, cdp: {}, motor: { versao: process.versions.chrome, electron: process.versions.electron } });
  }
  for (let i = 0; i < 4; i++) {
    const wc = views[i].webContents;
    try { await preparar(wc, cdps[i], String(i + 1)); porConta[i].networkEnable = { ok: true }; }
    catch (e) { porConta[i].networkEnable = { ok: false, erro: String(e.message || e) }; }
    try {
      const api = extensoes(session.fromPartition(particao(i)));
      const ja = api.getAllExtensions?.().find(e => e.name === 'PokeIdle Fase0 Sintetica');
      const ext = ja || await comPrazo(api.loadExtension(cfg.ext, { allowFileAccess: false }), 8000, 'tempo esgotado ao carregar a extensão');
      porConta[i].extensao = { ok: true, id: ext.id, nome: ext.name, via: ja ? 'getAllExtensions' : 'loadExtension' };
    } catch (e) { porConta[i].extensao = { ok: false, erro: String(e.message || e) }; }
  }
  for (let i = 0; i < 4; i++) views[i].webContents.loadURL(`${cfg.url}/conta.html?c=${i + 1}&n=${cfg.nonce}`).catch(e => erros.push(`conta ${i + 1}: navegar: ${e.message}`));
  for (let i = 0; i < 4; i++) {
    try { await esperar(views[i].webContents, PRONTA, 40000); } catch (e) { erros.push(`conta ${i + 1}: página não ficou pronta: ${e.message}`); }
  }
  await dormir(12000);
  // Controle negativo do gesto: sem userGesture a página não pode ver ativação.
  for (let i = 0; i < 4; i++) {
    try { porConta[i].controleGesto = await avaliar(views[i].webContents, GESTO, 10000, false); } catch (e) { porConta[i].controleGesto = { erro: String(e.message || e) }; }
  }
  await foto(views, cdps, porConta, 'visivel');
  for (let i = 0; i < 4; i++) porConta[i].cockpit = porConta[i].extensao?.id ? await cockpit(i, porConta[i].extensao.id) : { ok: false, erro: 'sem ID da extensão' };
  await dormir(3000);
  if (cfg.medir) { gravarProcessos('visivel'); marcar('medir-visivel'); await dormir(15000); }
  await foto(views, cdps, porConta, 'antesOcultar');
  const ocultou = Date.now();
  try { if (cfg.modo === 'minimizada') win.minimize(); else win.hide(); } catch (e) { erros.push(`ocultar: ${e.message}`); }
  marcar('ocultou');
  await dormir(1000);
  const janelaAposOcultar = estadoJanela(win);
  const total = cfg.segundosOculta - 1;
  if (cfg.medir && total > 30) { await dormir((total - 25) * 1000); gravarProcessos('oculta'); marcar('medir-oculta'); await dormir(25000); }
  else await dormir(total * 1000);
  await foto(views, cdps, porConta, 'oculta');
  const janelaAntesReexibir = estadoJanela(win);
  marcar('reexibir'); // dá tempo para o PowerShell ver o marcador antes de a janela voltar
  await dormir(2000);
  win.restore(); win.show();
  const resultado = { app: 'electron', electron: process.versions.electron, isolamento: 'particao', modo: cfg.modo, semThrottle: false,
    backgroundThrottling: false, segundosOculta: cfg.segundosOculta, rodada: cfg.rodada, nonce: cfg.nonce, pid: process.pid, inicioMs: inicio,
    ocultouMs: ocultou, fimMs: Date.now(), janelaElectron: { aposOcultar: janelaAposOcultar, antesReexibir: janelaAntesReexibir }, contas: porConta, erros };
  fs.writeFileSync(path.join(cfg.saida, 'resultado.json'), JSON.stringify(resultado, null, 2));
  marcar('fim');
  // Grava cookies/armazenamento antes de sair (a rodada 2 confere a persistência).
  await Promise.allSettled([0, 1, 2, 3].map(i => session.fromPartition(particao(i)).cookies.flushStore()));
  app.exit(0);
}

app.whenReady().then(principal).catch(e => {
  try { fs.writeFileSync(path.join(cfg.saida, 'erro-electron.txt'), String(e && e.stack || e)); } catch { /* ignora */ }
  app.exit(4);
});
