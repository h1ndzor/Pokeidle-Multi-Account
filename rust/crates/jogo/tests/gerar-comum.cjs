'use strict';
// Mundo simulado que roda o JS ORIGINAL de src/ com relógio, disco, temporizadores e páginas falsos.
// Cada roteiro é uma lista de passos; para cada passo fica gravado o que o original fez (registro,
// em ordem) e como ficou. O teste em Rust repete os mesmos passos. Dados todos inventados.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');

const reais = { setTimeout: global.setTimeout, clearTimeout: global.clearTimeout, setImmediate };
const vazar = () => new Promise(r => reais.setImmediate(() => reais.setImmediate(r)));
// O original deixa rejeições soltas quando a leitura falha antes da limpeza: não faz nada, e é isso que se grava.
process.on('unhandledRejection', e => { if (e?.message !== 'segredo') throw e; });
const INICIO = Date.parse('2026-12-05T13:00:00Z');
const clonar = v => JSON.parse(JSON.stringify(v ?? null));

// Sorteio com semente (mulberry32): o gerador sempre produz o mesmo arquivo.
function sorteio(semente) {
  let a = semente >>> 0;
  const f = () => { a = a + 0x6D2B79F5 >>> 0; let t = a; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  return { ate: n => Math.floor(f() * n), chance: p => f() < p, de: lista => lista[Math.floor(f() * lista.length)] };
}

function relogio(h) {
  h.alarmes = [];
  h.agendar = (fn, ms, ...args) => { const a = { fn, args, em: h.at + ms, unref() {} }; h.alarmes.push(a); h.log.push(['alarme', ms]); return a; };
  h.cancelar = a => { const i = h.alarmes.indexOf(a); if (i >= 0) h.alarmes.splice(i, 1); };
  h.vencer = async () => {
    const vencidos = h.alarmes.filter(a => a.em <= h.at);
    h.alarmes = h.alarmes.filter(a => a.em > h.at);
    for (const a of vencidos) { a.fn(...a.args); await vazar(); }
  };
}

// Mundo da caça: hunt-executor + hunt-leitor + hunt-v2 de verdade.
function mundoCaca(def) {
  const { createExecutor } = require('../../../../src/hunt-executor');
  const v2 = require('../../../../src/hunt-v2');
  const { ler: ler1 } = require('../../../../src/hunt-leitor');
  const h = { at: INICIO, log: [], leituras: 0, sobre: [], scripts: [], navs: [], carimbos: 0, disco: true };
  relogio(h);
  crypto.randomUUID = () => 'carimbo-' + ++h.carimbos;
  const paginas = {};
  const nova = id => paginas[id] ??= (p => ({
    p, toJSON: () => id,
    get mainFrame() { return p.quadro; },
    isDestroyed: () => p.destruida,
    getURL() { if (p.destruida) throw Error('segredo'); return p.url; },
    isLoadingMainFrame() { if (p.destruida) throw Error('segredo'); return p.carregando; },
    loadURL(url) {
      h.log.push(['navegar', id, url]);
      if (p.navegarLanca) throw Error('segredo');
      const nav = Promise.withResolvers(); h.navs.push(nav); return nav.promise;
    },
    executeJavaScriptInIsolatedWorld(mundo, [{ code }]) {
      if (mundo !== 1) throw Error('mundo errado');
      let m;
      if ((m = /^globalThis\.__huntDoc = ("[^"]*")$/.exec(code))) h.log.push(['script', id, 'marcar', JSON.parse(m[1])]);
      else if ((m = /^globalThis\.__huntDoc === ("[^"]*") && location\.href === ("[^"]*") && \(\(\) => \{ if \(!/.exec(code)))
        h.log.push(['script', id, 'limpar', JSON.parse(m[1]), JSON.parse(m[2])]);
      else if (code.startsWith('(function coletar(')) h.log.push(['script', id, 'coletar']);
      else throw Error('script desconhecido');
      if (p.scriptLanca) throw Error('segredo');
      const s = Promise.withResolvers(); s.leitura = code.startsWith('(function coletar('); h.scripts.push(s); return s.promise;
    }
  }))({ url: 'https://pokeidle.io/', quadro: 'q0', carregando: false, destruida: false, navegarLanca: false, scriptLanca: false });
  const contas = def.contas.map((c, i) => ({
    enabled: true, active: true, inSchedule: true, online: true, welcomed: true, place: 'centro', placeFor: 300000,
    enteredAt: 0, slug: 'rota-' + i, base: 'https://pokeidle.io/', wc: 'w' + i, document: 'd' + i, connection: 'c' + i,
    attempts: [], graceMs: 1000, xp: 10, readAt: h.at, frameAt: h.at, ...c
  }));
  const linhas = v2.carregar(def.linhas);
  const dono = id => h.ex.busy(id);
  const ler = id => {
    const n = ++h.leituras, o = h.sobre.find(o => o.n === n);
    if (o?.falha) throw Error('segredo');
    const x = { ...contas[id], ...o?.campos };
    for (const k of Object.keys(x)) if (x[k] === null && ['wc', 'document', 'connection'].includes(k)) delete x[k];
    if (x.wc) x.wc = nova(x.wc);
    if (def.trocaPelaPreferencia) x.switchEnabled = !!x.enabled && linhas[id].pref.sugerirHunt && linhas[id].pref.modo === 'trocar';
    if (x.wc && !dono(id) && !x.wc.isDestroyed() && x.wc.isLoadingMainFrame()) x.busy = true;
    return x;
  };
  const gravar = item => { h.log.push(item); if (!h.disco && (!h.so || h.so === item[0])) throw Error('segredo'); };
  h.ex = createExecutor({
    read: ler, now: () => h.at, later: h.agendar,
    persist(id, v) { gravar(['tentativas', id, clonar(v)]); contas[id].attempts = v; },
    note: (id, t) => h.log.push(['nota', id, t]), paused: (id, t) => h.log.push(['pausa', id, t])
  });
  const motor = v2.criar({
    rows: linhas, read: ler, executor: h.ex, now: () => h.at,
    save: () => gravar(['linhas', clonar(linhas)]),
    alert: (id, t) => h.log.push(['alerta', id, t]),
    diagnose: (id, tipo, n) => h.log.push(n === undefined ? ['diag', id, tipo] : ['diag', id, tipo, n])
  });
  const ids = contas.map((_, i) => i);
  h.estado = () => ({
    ocupado: h.ex.busy(), ocupadas: ids.map(i => h.ex.busy(i)), livres: ids.map(i => h.ex.available(i)),
    pausas: ids.map(i => h.ex.pauseReason(i) ?? null),
    ...(def.motor ? { motor: ids.map(i => motor.estado(i)) } : {})
  });
  const passos = {
    conta: p => { Object.assign(contas[p.id], p.campos); },
    pagina: p => { Object.assign(nova(p.wc).p, p.campos); },
    async tempo(p) {
      h.at += p.ms;
      for (const i of p.vivas ?? ids) contas[i].readAt = contas[i].frameAt = h.at;
      await h.vencer();
    },
    sobrepor: p => { h.sobre = p.em.map(o => ({ ...o, n: h.leituras + o.n })); },
    disco: p => { h.disco = p.ok; h.so = p.so; }, // so: só esta gravação falha
    observar(p) {
      let n = 0;
      const pedido = p.pedido && {
        slug: p.pedido.slug,
        valid: () => p.pedido.valido?.[n++] ?? true,
        accepted(t) { h.log.push(['aceito', t]); if (p.pedido.falha) throw Error('segredo'); }
      };
      return h.ex.observe(p.id, !!p.manual, pedido ?? null);
    },
    documento: p => { contas[p.id].document = p.documento; h.ex.committed(nova(contas[p.id].wc), p.documento); },
    navegou: p => { const n = h.navs.splice(p.indice ?? 0, 1)[0]; if (n) p.ok ? n.resolve() : n.reject(Error('segredo')); },
    parou: p => h.ex.stopped(nova(p.wc)),
    recarregar: p => h.ex.refresh(p.id, nova(p.wc)),
    responder: p => { const s = h.scripts.splice(p.indice ?? 0, 1)[0]; if (s) p.falha ? s.reject(Error('segredo')) : s.resolve(clonar(p.valor)); },
    ler: p => { ler1({ wc: p.wc && nova(p.wc), base: p.base ?? 'https://pokeidle.io/', document: p.documento }).then(v => h.log.push(['lido', p.nome, v])); },
    tique: p => { motor.tick(p.id).catch(() => h.log.push(['tiqueFalhou', p.id])); },
    configurar: p => motor.configurar(p.id, clonar(p.pref)),
    // O que o main.js faz ao desligar o Auto-hunt da conta.
    revogar: p => { linhas[p.id].pref = { ...linhas[p.id].pref, modo: 'sugerir' }; motor.interromper(p.id); },
    interromper: p => motor.interromper(p.id)
  };
  h.passo = p => passos[p.op](p);
  return h;
}

// Roda um roteiro. `passos` é lista, ou função(h, i) que devolve o próximo passo (sorteado) ou null.
async function rodar(nome, def, passos, criar = mundoCaca) {
  const h = criar(def), saida = [];
  global.setTimeout = (fn, ms, ...a) => h.agendar(fn, ms, ...a);
  global.clearTimeout = a => h.cancelar(a);
  let antes = null, lidas = 0;
  try {
    for (let i = 0; ; i++) {
      let p = typeof passos === 'function' ? passos(h, i) : passos[i];
      if (typeof p === 'function') p = p(h); // passo que depende da hora do mundo
      if (!p) break;
      h.log = [];
      let ret;
      try { ret = clonar(await h.passo(p)); } catch { ret = 'ERRO'; }
      await vazar();
      const linha = { p: clonar(p) };
      if (ret !== null) linha.ret = ret;
      // Leituras da conta neste passo: o Rust precisa ler o mesmo tanto, na mesma ordem.
      if (h.leituras > lidas) linha.n = h.leituras - lidas;
      lidas = h.leituras ?? 0;
      if (h.log.length) linha.log = clonar(h.log);
      const depois = clonar(h.estado());
      if (JSON.stringify(depois) !== antes) { linha.estado = depois; antes = JSON.stringify(depois); }
      saida.push(linha);
    }
  } finally { Object.assign(global, { setTimeout: reais.setTimeout, clearTimeout: reais.clearTimeout }); }
  if (/segredo/.test(JSON.stringify(saida))) throw Error('texto de erro vazou em ' + nome);
  return { nome, def, passos: saida };
}

function gravar(arquivo, dados) {
  const destino = path.join(__dirname, 'fixtures', arquivo);
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  const corpo = Object.entries(dados).map(([k, v]) => JSON.stringify(k) + ':' +
    (Array.isArray(v) ? '[\n' + v.map(x => JSON.stringify(x)).join(',\n') + '\n]' : JSON.stringify(v)));
  fs.writeFileSync(destino, '{\n' + corpo.join(',\n') + '\n}\n');
  const n = Object.values(dados).filter(Array.isArray).flat();
  console.log(arquivo, n.length, 'casos,', n.reduce((s, r) => s + (r.passos?.length ?? 1), 0), 'passos,', fs.statSync(destino).size, 'bytes');
}

module.exports = { INICIO, sorteio, rodar, gravar, vazar, clonar, relogio, mundoCaca };
