// Gera fixtures/twitch_runner.json: roteiros de src/twitch-runner.js (com o twitch-farm original)
// num ambiente simulado. Cada passo faz uma coisa, espera as promessas e guarda os efeitos.
'use strict';
const { createTwitchFarm, READ_SCRIPT } = require('../../../../src/twitch-farm');
const { createTwitchRunner } = require('../../../../src/twitch-runner');
const { sorteio, assentar, copia, gravar } = require('./gerar-comum.cjs');

function ambiente() {
  const e = { efeitos: [], passos: [], pendentes: new Map(), janelas: [], relogios: [], n: 0, amb: null };
  const anotar = (...x) => e.efeitos.push(copia(x));
  const pedido = (lanca, tipo) => {
    const n = ++e.n;
    return { n, promessa: () => {
      if (lanca) throw Error('lançou');
      return new Promise((ok, falha) => e.pendentes.set(n, { ok, falha, tipo }));
    } };
  };
  const farm = createTwitchFarm({ now: () => e.amb.agora, onChange: s => anotar('mudou', s) });
  const runner = createTwitchRunner({
    farm, now: () => e.amb.mono, log: c => anotar('log', c),
    hasAuthCookie() { const p = pedido(e.amb.cookieLanca, 'cookie'); anotar('cookie', p.n); return p.promessa(); },
    openWindow(url, fechou) {
      const i = e.janelas.length;
      anotar('abrir', url, i);
      e.janelas.push(fechou);
      const modo = e.amb.abrir ?? 'ok';
      if (modo.includes('fecha')) fechou();
      if (modo.includes('lanca')) throw Error('lançou');
      return {
        url() { if (e.amb.url === undefined) throw Error('lançou'); return e.amb.url; },
        read(script) { const tipo = script === READ_SCRIPT ? 'Leitura' : 'Resgate', p = pedido(e.amb.lerLanca, tipo); anotar('ler', i, tipo, p.n); return p.promessa(); },
        destroy() { anotar('destruir', i); }
      };
    },
    setTimer(f, ms) { if (ms !== 15000) throw Error('intervalo'); const i = e.janelas.length - 1; e.relogios[i] = f; anotar('relogio', i); return { i }; },
    clearTimer(t) { anotar('desligar', t.i); }
  });
  e.passo = async (op, extra = {}, amb = {}) => {
    const anterior = e.amb ?? { agora: 1000, mono: 0, url: 'https://www.twitch.tv/canal' };
    e.amb = { agora: anterior.agora, mono: anterior.mono, url: anterior.url, ...amb };
    if ('url' in amb && amb.url === undefined) delete e.amb.url;
    e.efeitos = [];
    if (op === 'configure') farm.configure(extra.v);
    if (op === 'conectar') farm.setConnected(extra.v);
    if (op === 'start') void runner.start();
    if (op === 'stop') runner.stop();
    if (op === 'refresh') void runner.refreshAuth().then(v => anotar('conferido', v));
    if (op === 'tique') void e.relogios[extra.i]();
    if (op === 'fechou') e.janelas[extra.i]();
    if (op === 'responder') { const p = e.pendentes.get(extra.n); e.pendentes.delete(extra.n); extra.falha ? p.falha(Error('x')) : p.ok(extra.v); }
    await assentar();
    e.passos.push({ op, ...copia(extra), amb: copia(e.amb), efeitos: e.efeitos, estado: copia(farm.state()) });
  };
  return e;
}

const ligado = { acceptedRisk: true, enabled: true, autoClaim: true, channel: 'canal' };
const sinais = { playing: true, points: 10, claimable: true };
async function dirigidos() {
  const lista = [];
  const novo = async (config = ligado) => { const e = ambiente(); lista.push(e.passos); await e.passo('configure', { v: config }); return e; };
  const ultimo = e => Math.max(...e.pendentes.keys());
  const responder = (e, v, amb) => e.passo('responder', { n: ultimo(e), v }, amb);
  const abrir = async (config, amb) => { const e = await novo(config); await e.passo('start'); await responder(e, true, amb); return e; };
  // Resgate completo, espera de 30 s e novo resgate.
  let e = await abrir();
  for (const mono of [0, 29999, 30000, 70000]) {
    await e.passo('tique', { i: 0 }, { mono });
    await e.passo('tique', { i: 0 }); // ocupado
    await responder(e, true);
    await responder(e, sinais);
    if (e.pendentes.size) await responder(e, true);
  }
  // URL errada em cada conferência; URL que lança em cada conferência.
  const ruins = ['https://player.twitch.tv/canal', 'https://www.twitch.tv/outro', 'https://www.twitch.tv/canal/', 'http://www.twitch.tv/canal', 'https://twitch.tv/canal', 'x', 5, undefined];
  const boas = ['https://www.twitch.tv/CaNaL', 'https://www.twitch.tv/canal?x=1#y', 'https://www.twitch.tv/a/../canal', 'https://www.twitch.tv:443/%2e/canal', 'https://www.twitch.tv/%63anal'];
  for (const url of [...ruins, ...boas]) for (const etapa of [0, 1, 2]) {
    e = await abrir();
    const bom = { url: 'https://www.twitch.tv/canal' };
    await e.passo('tique', { i: 0 }, bom);
    await responder(e, true, etapa === 0 ? { url } : bom);
    if (e.pendentes.size) await responder(e, sinais, etapa === 1 ? { url } : bom);
    if (e.pendentes.size) await responder(e, true, etapa === 2 ? { url } : bom);
    await e.passo('tique', { i: 0 }, bom);
  }
  // Falhas ao abrir, fechamento antes de devolver, chamadas que lançam na hora e promessas rejeitadas.
  for (const modo of ['lanca', 'fecha', 'fecha+lanca']) {
    e = await abrir(ligado, { abrir: modo });
    if (e.relogios[0]) await e.passo('tique', { i: 0 });
    await e.passo('start');
    await responder(e, true);
    await e.passo('fechou', { i: 0 });
    await e.passo('stop');
  }
  for (const quando of [0, 1, 2, 3]) for (const jeito of ['lanca', 'rejeita']) {
    e = await abrir();
    const chamadas = [() => e.passo('tique', { i: 0 }, quando === 0 && jeito === 'lanca' ? { cookieLanca: true } : {}),
      () => responder(e, true, quando === 1 && jeito === 'lanca' ? { lerLanca: true } : {}),
      () => responder(e, sinais, quando === 2 && jeito === 'lanca' ? { lerLanca: true } : {}),
      () => responder(e, true)];
    for (let k = 0; k < 4 && (k === 0 || e.pendentes.size); k++) {
      if (jeito === 'rejeita' && k === quando + 1) await e.passo('responder', { n: ultimo(e), falha: true });
      else await chamadas[k]();
    }
    await e.passo('tique', { i: 0 }, { mono: 5 });
    if (e.pendentes.size) await responder(e, true);
    if (e.pendentes.size) await responder(e, sinais);
  }
  // Trocas no meio: canal, desligar, parar, fechar, reabrir e conferir o cookie por fora.
  for (const troca of ['canal', 'desligar', 'parar', 'fechar', 'reabrir', 'refresh', 'sem-cookie', 'sem-resgate']) for (const etapa of [0, 1, 2]) {
    e = await abrir();
    await e.passo('tique', { i: 0 });
    if (etapa > 0) await responder(e, true);
    if (etapa > 1) await responder(e, sinais);
    const n = ultimo(e);
    if (troca === 'canal') await e.passo('configure', { v: { ...ligado, channel: 'outro' } });
    if (troca === 'desligar') await e.passo('configure', { v: { ...ligado, enabled: false } });
    if (troca === 'sem-resgate') await e.passo('configure', { v: { ...ligado, autoClaim: false } });
    if (troca === 'parar') await e.passo('stop');
    if (troca === 'fechar') await e.passo('fechou', { i: 0 });
    if (troca === 'reabrir') { await e.passo('start'); await responder(e, true); }
    if (troca === 'refresh') { await e.passo('refresh'); await responder(e, true); }
    if (troca === 'sem-cookie') { await e.passo('refresh'); await responder(e, r => r); }
    await e.passo('responder', { n, v: etapa === 1 ? sinais : true });
    while (e.pendentes.size) await responder(e, true);
    await e.passo('tique', { i: 0 });
    if (e.relogios[1]) await e.passo('tique', { i: 1 });
  }
  // Reabrir com um resgate sem resposta: o ciclo novo espera o antigo terminar e depois os 30 s.
  e = await abrir();
  await e.passo('tique', { i: 0 }); await responder(e, true); await responder(e, sinais);
  const antigo = ultimo(e);
  await e.passo('start'); await responder(e, true);
  await e.passo('tique', { i: 1 }); await responder(e, true); await responder(e, sinais);
  await e.passo('responder', { n: antigo, v: true }, { mono: 100 });
  for (const mono of [30099, 30100]) { await e.passo('tique', { i: 1 }, { mono }); await responder(e, true); await responder(e, sinais); }
  for (const c of [{ ...ligado, channel: '' }, { ...ligado, enabled: false }, {}]) { e = await novo(c); await e.passo('conectar', { v: true }); await e.passo('start'); }
  for (const v of [false, 'true', 1, null, undefined]) { e = await novo(); await e.passo('start'); await responder(e, v); }
  e = await novo(); await e.passo('start'); await e.passo('start'); await e.passo('responder', { n: 1, v: true }); await e.passo('responder', { n: 2, v: true });
  e = await novo(); await e.passo('start', {}, { cookieLanca: true }); await e.passo('refresh', {}, { cookieLanca: true });
  return lista;
}

async function sorteados() {
  const lista = [];
  for (let semente = 1; semente <= 90; semente++) {
    const r = sorteio(semente), e = ambiente();
    lista.push(e.passos);
    let agora = 1000;
    await e.passo('configure', { v: ligado });
    for (let k = 0; k < 45; k++) {
      agora += r.um([0, 5000, 15000, 31000]);
      const amb = { agora, mono: agora - 1000, url: r.chance(0.95) ? 'https://www.twitch.tv/' + (r.chance(0.95) ? r.um(['canal', 'Canal']) : 'outro') : r.um([undefined, 'https://id.twitch.tv/canal', '']) };
      if (r.chance(0.04)) amb.cookieLanca = true;
      if (r.chance(0.04)) amb.lerLanca = true;
      if (r.chance(0.08)) amb.abrir = r.um(['lanca', 'fecha', 'fecha+lanca']);
      const vivos = e.relogios.map((f, i) => i).filter(i => e.relogios[i]);
      if (e.pendentes.size && r.chance(0.6)) {
        const n = r.um([...e.pendentes.keys()]);
        await e.passo('responder', r.chance(0.08) ? { n, falha: true } : { n, v: r.chance(0.1) ? r.um([false, null, 1, 'true', {}]) : e.pendentes.get(n).tipo === 'Leitura' ? { ...sinais, claimable: r.chance(0.8), points: k } : true }, amb);
      } else if (vivos.length && r.chance(0.8)) await e.passo('tique', { i: r.chance(0.85) ? vivos.at(-1) : r.um(vivos) }, amb);
      else {
        const op = r.um(['start', 'start', 'start', 'refresh', 'stop', 'configure', 'fechou', 'conectar']);
        if (op === 'fechou' && !e.janelas.length) continue;
        await e.passo(op, op === 'configure' ? { v: { ...ligado, enabled: r.chance(0.85), autoClaim: r.chance(0.8), channel: r.um(['canal', 'canal', 'outro']) } }
          : op === 'fechou' ? { i: r.inteiro(0, e.janelas.length - 1) } : op === 'conectar' ? { v: r.chance(0.7) } : {}, amb);
      }
    }
  }
  return lista;
}
(async () => gravar('twitch_runner', { dirigidos: await dirigidos(), sorteados: await sorteados() }))();
