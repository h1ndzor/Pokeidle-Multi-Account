'use strict';
// Testes locais da prova fase 0 (rodam fora do Windows): servidor sintético, página da conta, extensão
// e avaliador. O que só o WebView2/Electron no Windows mostra fica para a CI (ver README).
// Rodar: node --test experimentos/rust-fase0/testes/*.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { iniciar, quadro, lerQuadros } = require('../comum/servidor.cjs');

const RAIZ = path.join(__dirname, '..');
const dormir = ms => new Promise(ok => setTimeout(ok, ms));

test('quadros: ida e volta com máscara e tamanho de 16 bits', () => {
  const texto = 'x'.repeat(200);
  const servidor = quadro(texto);
  assert.equal(servidor[0], 0x81);
  assert.equal(servidor[1], 126);
  // Cliente mascara: monta um quadro mascarado e confere a leitura.
  const carga = Buffer.from(JSON.stringify({ ping: 1 }));
  const chave = Buffer.from([1, 2, 3, 4]);
  const mascarada = Buffer.from(carga.map((b, i) => b ^ chave[i % 4]));
  const cliente = Buffer.concat([Buffer.from([0x81, 0x80 | carga.length]), chave, mascarada]);
  const [lidos, resto] = lerQuadros(Buffer.concat([cliente, cliente.subarray(0, 3)]));
  assert.equal(lidos.length, 1);
  assert.equal(lidos[0].carga.toString(), '{"ping":1}');
  assert.equal(resto.length, 3); // quadro incompleto fica para a próxima leitura
});

// Ambiente mínimo de navegador para rodar o <script> de conta.html em vm, com o WebSocket real do Node.
function criarPagina({ conta, porta, armazenamento, nonce = 'nonce-teste', injetar = true }) {
  const timers = new Set(), sockets = new Set();
  let ativo = true;
  const jarra = armazenamento.cookies;
  const raiz = { dataset: {} };
  class WS extends WebSocket { constructor(...a) { super(...a); sockets.add(this); } }
  const ctx = {
    location: { search: `?c=${conta}&n=${nonce}`, host: `127.0.0.1:${porta}` },
    localStorage: { getItem: k => armazenamento.ls.has(k) ? armazenamento.ls.get(k) : null, setItem: (k, v) => armazenamento.ls.set(k, String(v)) },
    document: {
      get cookie() { return [...jarra].map(([k, v]) => `${k}=${v}`).join('; '); },
      set cookie(texto) { const [par] = texto.split(';'); const i = par.indexOf('='); jarra.set(par.slice(0, i).trim(), par.slice(i + 1)); },
      visibilityState: 'visible', documentElement: raiz, getElementById: () => ({ textContent: '' })
    },
    WebSocket: WS, URLSearchParams, JSON, Date, Math, performance, encodeURIComponent, decodeURIComponent,
    setInterval: (f, ms) => { const t = setInterval(f, ms); timers.add(t); return t; },
    setTimeout: (f, ms) => ativo ? setTimeout(f, ms) : null
  };
  ctx.window = ctx;
  if (injetar) ctx.__fase0Injetado = { em: Date.now(), principal: true }; // o host injeta antes da página
  const html = fs.readFileSync(path.join(RAIZ, 'comum', 'conta.html'), 'utf8');
  const codigo = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  vm.runInNewContext(codigo, ctx);
  return { ctx, raiz, fechar: () => { ativo = false; for (const t of timers) clearInterval(t); for (const s of sockets) s.close(); } };
}

// Extensão com chrome.* simulado: content script + service worker + chrome.storage.local da conta.
function rodarExtensao(raiz, conta, storageDaConta, nonce = 'nonce-teste') {
  const ouvintes = [];
  const chromeSw = {
    runtime: { onMessage: { addListener: f => ouvintes.push(f) }, lastError: undefined },
    storage: { local: { set: (obj, cb) => { Object.assign(storageDaConta, obj); setImmediate(cb); } } }
  };
  vm.runInNewContext(fs.readFileSync(path.join(RAIZ, 'extensao', 'fase0-sintetica', 'sw.js'), 'utf8'), { chrome: chromeSw, Date, String });
  const chromeCs = {
    runtime: {
      id: 'abcdefghijklmnopabcdefghijklmnop', lastError: undefined,
      getManifest: () => JSON.parse(fs.readFileSync(path.join(RAIZ, 'extensao', 'fase0-sintetica', 'manifest.json'), 'utf8')),
      // Como no Chrome: sem `return true` do ouvinte, a porta fecha e a resposta tardia é descartada.
      sendMessage: (msg, cb) => {
        let aberta = true;
        const responder = v => { if (aberta) { aberta = false; cb(v); } };
        let assincrono = false;
        for (const f of ouvintes) if (f(msg, {}, responder) === true) assincrono = true;
        if (!assincrono && aberta) {
          aberta = false;
          chromeCs.runtime.lastError = { message: 'The message port closed before a response was received.' };
          cb(undefined);
          chromeCs.runtime.lastError = undefined;
        }
      }
    }
  };
  vm.runInNewContext(fs.readFileSync(path.join(RAIZ, 'extensao', 'fase0-sintetica', 'contexto.js'), 'utf8'),
    { chrome: chromeCs, document: { documentElement: raiz }, location: { search: `?c=${conta}&n=${nonce}` }, URLSearchParams, JSON, String });
}

test('servidor: página, saúde e WebSocket com ticks e contagem de pings', async () => {
  const srv = await iniciar({ porta: 0, intervaloMs: 100 });
  try {
    const pagina = await (await fetch(`http://127.0.0.1:${srv.porta}/conta.html`)).text();
    assert.match(pagina, /__fase0Relatorio/);
    assert.equal(await (await fetch(`http://127.0.0.1:${srv.porta}/saude`)).text(), 'ok');
    assert.equal((await fetch(`http://127.0.0.1:${srv.porta}/outra`)).status, 404);
    const ws = new WebSocket(`ws://127.0.0.1:${srv.porta}/ws?n=r1&c=7`);
    const recebidos = [];
    ws.onmessage = e => recebidos.push(JSON.parse(e.data));
    await new Promise(ok => { ws.onopen = ok; });
    for (let i = 0; i < 3; i++) ws.send(JSON.stringify({ ping: i }));
    await dormir(450);
    ws.close();
    assert.ok(recebidos.length >= 3, `recebeu ${recebidos.length}`);
    assert.deepEqual(Object.keys(recebidos[0]), ['t', 'n', 'c']);
    assert.equal(recebidos[0].t, 'tick');
    assert.equal(recebidos[0].c, '7');
    assert.equal(srv.estado.rodadas.r1['7'].recebidos, 3);
    assert.ok(srv.estado.rodadas.r1['7'].enviados >= recebidos.length);
    // A mesma conta em outra rodada começa do zero: o acumulado não encobre quadro que faltou.
    const outra = new WebSocket(`ws://127.0.0.1:${srv.porta}/ws?n=r2&c=7`);
    await new Promise(ok => { outra.onopen = ok; });
    outra.send(JSON.stringify({ ping: 1 }));
    await dormir(100);
    outra.close();
    assert.equal(srv.estado.rodadas.r2['7'].recebidos, 1);
    assert.equal(srv.estado.rodadas.r1['7'].recebidos, 3);
  } finally { await srv.fechar(); }
});

async function rodarContas({ compartilhado, segundos = 2.5, injetar = true, storages = [] }) {
  const srv = await iniciar({ porta: 0, intervaloMs: 200 });
  const unico = { ls: new Map(), cookies: new Map() };
  const paginas = [];
  try {
    for (let c = 1; c <= 4; c++) {
      const armazenamento = compartilhado ? unico : { ls: new Map(), cookies: new Map() };
      const p = criarPagina({ conta: String(c), porta: srv.porta, armazenamento, nonce: `n${c}`, injetar });
      storages[c - 1] = {};
      rodarExtensao(p.raiz, String(c), storages[c - 1], `n${c}`);
      paginas.push(p);
    }
    await dormir(segundos * 1000);
    const rels = paginas.map(p => JSON.parse(JSON.stringify(p.ctx.__fase0Relatorio()))); // tira do contexto vm
    await dormir(50); // quadros em trânsito
    return Object.assign(rels, { servidor: JSON.parse(JSON.stringify(srv.estado)) });
  } finally { for (const p of paginas) p.fechar(); await srv.fechar(); }
}

test('página real: 4 contas isoladas, WebSocket, timers e extensão MV3 respondendo', async () => {
  const storages = [];
  const rels = await rodarContas({ compartilhado: false, storages });
  for (const [i, r] of rels.entries()) {
    const c = String(i + 1);
    assert.deepEqual(r.antes, { ls: null, cookie: null });
    assert.deepEqual(r.agora, { ls: c, cookie: c });
    assert.equal(r.nonce, `n${c}`);
    assert.equal(r.injetado.principal, true);
    assert.equal(r.injetado.noInicio, true);
    assert.equal(r.est.wsContaErrada, 0);
    assert.ok(r.monoMs > 0);
    // Janelas de 10 s do relógio monotônico somam os totais.
    const soma = campo => Object.values(r.est.janelas).reduce((s, j) => s + j[campo], 0);
    assert.equal(soma('t'), r.est.ticks);
    assert.equal(soma('r'), r.est.wsRecebidos);
    assert.equal(soma('e'), r.est.wsEnviados);
    assert.equal(storages[i].conta, c);
    assert.equal(storages[i].nonce, `n${c}`); // o storage guarda o nonce desta rodada
    assert.ok(r.est.ticks >= 15, `ticks ${r.est.ticks}`);
    assert.ok(r.est.wsRecebidos >= 6, `ws recebidos ${r.est.wsRecebidos}`);
    assert.ok(r.est.wsEnviados >= 1, `ws enviados ${r.est.wsEnviados}`);
    // O servidor atribui os quadros à rodada e à conta certas, no total que a página relatou.
    const srv = rels.servidor.rodadas[`n${c}`][c];
    assert.ok(srv.recebidos >= r.est.wsEnviados && srv.recebidos <= r.est.wsEnviados + 1, `servidor ${srv.recebidos}, página ${r.est.wsEnviados}`);
    assert.ok(srv.enviados >= r.est.wsRecebidos);
    assert.equal(r.ext.mv, '3');
    assert.equal(r.ext.id.length, 32);
    assert.deepEqual(r.ext.sw, { sw: true, conta: c, nonce: `n${c}`, gravou: true, erro: null });
  }
});

test('página real: sem o script do host antes da página, o marcador de injeção fica nulo', async () => {
  const rels = await rodarContas({ compartilhado: false, segundos: 0.3, injetar: false });
  for (const r of rels) assert.equal(r.injetado, null);
});

test('página real: armazenamento compartilhado é detectado (a conta vê o valor da outra)', async () => {
  const rels = await rodarContas({ compartilhado: true, segundos: 0.3 });
  assert.equal(rels[1].antes.ls, '1');
  assert.equal(rels[0].agora.ls, '4'); // a última conta sobrescreveu as outras
});

// Os testes do avaliador (veredito da CI) estão em veredito.test.cjs.
