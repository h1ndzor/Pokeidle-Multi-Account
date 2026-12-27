// Gera fixtures/lives_runner.json: roteiros de src/lives-runner.js (com política, memória e recompensas
// originais) num ambiente simulado. Cada passo faz uma coisa, espera as promessas e guarda os efeitos.
'use strict';
// A única diferença de propósito: no Daily do app em Rust só pegar o prêmio zera as falhas, e um painel aberto sem o botão
// conta como uma (ver `finish` em lives_recompensas.rs). O src/ não muda; a troca vale só nesta geração.
const recompensas = require('../../../../src/lives-recompensas');
const original = recompensas.finish;
recompensas.finish = (acao, trava, resultado, agora) => {
  const fim = original(acao, trava, resultado, agora);
  if (acao !== 'dailyKick' || resultado === 'clicked') return fim;
  if (resultado === 'missing' && trava.follow) return { ...fim, failures: trava.failures + 1 };
  return { ...fim, failures: Math.max(fim.failures, trava.failures) };
};
const { createLivesRunner } = require('../../../../src/lives-runner');
const { sorteio, assentar, copia, gravar } = require('./gerar-comum.cjs');

function ambiente() {
  const e = { efeitos: [], passos: [], pendentes: new Map(), janelas: [], n: 0, amb: {}, tick: null, saidas: [], estado: null };
  const anotar = (...x) => e.efeitos.push(copia(x));
  const falhar = v => { if (v === 'lanca') throw Error('lançou'); return v; };
  const pedir = (lanca, tipo) => { const n = ++e.n; return { n, promessa: () => { falhar(lanca && 'lanca'); return new Promise((ok, falha) => e.pendentes.set(n, { ok, falha, tipo })); } }; };
  let aberturas = 0;
  const runner = createLivesRunner({
    now: () => e.amb.agora, rewardError: m => anotar('erro', m), official: () => e.amb.oficiais,
    changed: () => anotar('mudou', runner.state()),
    memory: { platform: 'linux', now: () => e.amb.agora, warn: m => anotar('aviso', m),
      os: { totalmem: () => falhar(e.amb.so).total, freemem: () => e.amb.so.livre },
      metrics: () => falhar(e.amb.metricas).map(([pid, mb]) => ({ pid, memory: { workingSetSize: mb * 1024 } })) },
    openWindow(alvo, quality160, fechou, opcoes) {
      const i = e.janelas.length, modo = e.amb.abrir?.[aberturas++] ?? {};
      e.janelas.push({ fechou, alvo });
      anotar('abrir', i, alvo, quality160, opcoes ?? null);
      for (const f of modo.fecha ?? []) fechou(f.failed, f);
      if (modo.lanca) throw Error('lançou');
      return {
        setOptions: o => anotar('opcoes', i, o), isReady: () => !e.amb.carregando?.includes(i),
        destroy() { anotar('destruir', i); fechou(false, { ready: true, stalled: false }); },
        pid: () => falhar(e.amb.pids?.[i] ?? 100 + i),
        reload() { anotar('recarregar', i); return !e.amb.semRecarga; },
        read() { const p = pedir(e.amb.lerLanca, 'ler'); anotar('ler', i, p.n); return p.promessa(); },
        reward(acao, follow) { const p = pedir(e.amb.premioLanca, acao); anotar('recompensa', i, acao, follow, p.n); return p.promessa(); }
      };
    },
    setTimer(f, ms) { if (ms !== 5000 || e.tick) throw Error('relógio'); e.tick = f; anotar('relogio'); return 1; },
    clearTimer(t) { if (t !== 1 || !e.tick) throw Error('relógio'); e.tick = null; anotar('desligar'); }
  });
  e.estadoAtual = () => runner.state();
  e.passo = async (op, extra = {}, amb = {}) => {
    const { agora = 1798167600000, oficiais = [] } = e.amb;
    e.amb = { agora, oficiais, so: { total: 1000, livre: 900 }, metricas: [], ...amb };
    e.efeitos = [];
    aberturas = 0;
    let lancou = false;
    if (op === 'comando') try { runner.command('lives-app-' + extra.nome, extra.valor); } catch (x) { if (!(x instanceof TypeError)) throw x; lancou = true; }
    if (op === 'stop') runner.stop();
    if (op === 'tick') e.tick();
    if (op === 'fechou') e.janelas[extra.i].fechou(extra.f.failed, extra.f);
    if (op === 'responder') { const p = e.pendentes.get(extra.n); e.pendentes.delete(extra.n); extra.falha ? p.falha(Error('x')) : p.ok(extra.v); }
    if (op === 'sair') void runner.logout(() => { anotar('confirmar'); return extra.sim; }, () => { anotar('limpar'); if (extra.lanca) throw Error('x'); return new Promise((ok, falha) => e.saidas.push({ ok, falha })); });
    if (op === 'limpou') { const p = e.saidas.shift(); extra.ok ? p.ok() : p.falha(Error('x')); }
    await assentar();
    const estado = copia(runner.state()), texto = JSON.stringify(estado);
    // '=' é "igual ao estado do fim do passo"; estado ausente é "igual ao do passo anterior".
    const efeitos = e.efeitos.map(x => (x[0] === 'mudou' && JSON.stringify(x[1]) === texto ? ['mudou', '='] : x));
    const p = { op, ...copia(extra), amb: copia(e.amb), efeitos };
    if (lancou) p.lancou = true;
    if (texto !== e.estado) p.estado = estado;
    e.estado = texto;
    e.passos.push(p);
  };
  return e;
}

const cheia = { acceptedRisk: true, enabled: true, autoBau: true, mostrarPontos: true, dailyKick: true, quality160: false, saveData: false, hideChat: false, memoryGuard: true, maxTwitch: 2, maxKick: 2 };
const T = (channel, viewers) => ({ platform: 'twitch', channel, viewers }), K = (channel, viewers) => ({ platform: 'kick', channel, viewers });
const quatro = [T('aaa', 10), T('bbb', 20), K('ccc', 30), K('ddd', 5), T('eee', 1)];
const M = 60000;

async function dirigidos() {
  const lista = [];
  const novo = async (valor = cheia, oficiais = quatro) => { const e = ambiente(); lista.push(e.passos); await e.passo('comando', { nome: 'config', valor }, { oficiais }); return e; };
  const cmd = (e, nome, valor, amb) => e.passo('comando', { nome, valor }, amb);
  const abrir = async (valor, oficiais) => { const e = await novo(valor, oficiais); await cmd(e, 'open'); return e; };
  const pend = (e, tipo) => [...e.pendentes].filter(([, p]) => p.tipo === tipo).map(([n]) => n);
  const responder = async (e, tipo, v, falha) => { for (const n of pend(e, tipo)) await e.passo('responder', falha ? { n, falha } : { n, v }); };
  let agora;
  const tick = (e, passa, amb = {}) => e.passo('tick', {}, { agora: agora += passa, ...amb });
  const inicio = () => { agora = 1798167600000; };

  // Comandos fora de hora, formatos legados e valores ausentes.
  for (const valor of [undefined, null, {}, 'x', [], { ...cheia, max: 1 }, { ...cheia, max: 2 }, { acceptedRisk: true, enabled: true, quality160: true, max: 1 }, { ...cheia, maxTwitch: 0, maxKick: 0 }, { ...cheia, acceptedRisk: false }]) {
    const e = await abrir(valor);
    await cmd(e, 'config', { ...cheia, max: 1 });
    await cmd(e, 'open');
    await cmd(e, 'config', valor);
  }
  for (const [nome, valor] of [['close', undefined], ['reload', null], ['close', 'x'], ['close', {}], ['reload', { platform: 'x', channel: 'aaa' }], ['close', { platform: 'twitch', channel: 'BBB' }], ['reload', { platform: 'kick', channel: 'CCC' }], ['reload', { platform: 'kick', channel: 'zz' }], ['outro', 1], ['login', 'kick'], ['login', undefined]]) {
    const e = await novo({});
    await cmd(e, nome, valor);
    await cmd(e, 'config', cheia); await cmd(e, 'open'); await cmd(e, nome, valor); await cmd(e, nome, valor);
    await cmd(e, nome, valor, { oficiais: [] });
  }
  // Nada para abrir.
  let e = await novo(cheia, []); await cmd(e, 'open');
  e = await novo({ ...cheia, maxTwitch: 0 }, [T('aaa', 1)]); await cmd(e, 'open');
  // Sequência completa de cada resultado para cada ação, passando pelos limites de tempo.
  const resultados = { autoBau: ['clicked', 'idle', 'missing', undefined, 7], mostrarPontos: [150, null, '7', undefined, 1.5], dailyKick: ['tracker', 'clicked', 'idle', 'missing', undefined] };
  for (const acao of Object.keys(resultados)) for (const a of resultados[acao]) for (const b of resultados[acao]) {
    inicio();
    e = await abrir({ ...cheia, autoBau: false, mostrarPontos: false, dailyKick: false, [acao]: true }, [K('ccc', 1), K('ddd', 1)]);
    for (const v of [a, a, b, b, b, a]) {
      await tick(e, 5000);
      await tick(e, acao === 'dailyKick' ? 10 * M : M);
      await responder(e, 'ler', 'tocando');
      await responder(e, acao, v);
    }
    await tick(e, 21 * 60 * M);
  }
  // O que acontece com um pedido em curso quando algo muda no meio.
  for (const antes of ['tracker', undefined]) for (const troca of ['fechar', 'recarregar', 'desligar-acao', 'parar', 'sumir', 'desligar-e-ligar']) {
    inicio();
    e = await abrir(cheia, [K('ccc', 1)]);
    await tick(e, 5000);
    if (antes) { await responder(e, 'dailyKick', antes); await tick(e, 5000); }
    if (troca === 'fechar') await cmd(e, 'close', { platform: 'kick', channel: 'ccc' });
    if (troca === 'recarregar') await cmd(e, 'reload', { platform: 'kick', channel: 'ccc' });
    if (troca.startsWith('desligar')) await cmd(e, 'config', { ...cheia, dailyKick: false, autoBau: false });
    if (troca === 'desligar-e-ligar') await cmd(e, 'config', cheia);
    if (troca === 'parar') await e.passo('stop');
    if (troca === 'sumir') await tick(e, 5000, { oficiais: [] });
    for (const [tipo, v] of [['dailyKick', 'clicked'], ['autoBau', 'clicked'], ['mostrarPontos', 9], ['ler', 'pausado']]) await responder(e, tipo, v);
    await cmd(e, 'config', cheia, { oficiais: [K('ccc', 1)] });
    await cmd(e, 'open');
    if (e.tick) for (const p of [5000, 10 * M]) await tick(e, p);
  }
  // Painel do Daily aberto e ação desligada antes da confirmação: só tenta de novo depois do intervalo inteiro.
  inicio(); e = await abrir(cheia, [K('ccc', 1)]);
  await tick(e, 5000); await responder(e, 'dailyKick', 'tracker');
  await cmd(e, 'config', { ...cheia, dailyKick: false }); await cmd(e, 'config', cheia);
  for (const p of [5000, 10 * M - 5001, 1]) await tick(e, p);
  // Desligar a ação zera o aviso de botão ausente e a pausa por falhas.
  for (const v of ['missing', undefined]) {
    inicio(); e = await abrir(cheia, [K('ccc', 1)]);
    for (let k = 0; k < 4; k++) { await tick(e, 11 * M); for (const a of ['dailyKick', 'autoBau']) await responder(e, a, v); }
    await cmd(e, 'config', { ...cheia, dailyKick: false, autoBau: false }); await cmd(e, 'config', cheia);
    await tick(e, 11 * M);
  }
  // A primeira janela abriu e travou; a segunda nem abriu: a mensagem lembra que a live já tinha aberto.
  for (const ready of [true, false]) {
    e = await abrir(cheia, [K('ccc', 1)]);
    await e.passo('fechou', { i: 0, f: { failed: true, ready, stalled: true } });
    await e.passo('fechou', { i: 1, f: { failed: true, ready: false, stalled: false } });
  }
  // Leituras, chamadas que lançam na hora e janela ainda carregando.
  inicio(); e = await abrir();
  for (const v of ['tocando', 'pausado', 'mudo-no-player', 'outro', 5, null, undefined]) { await tick(e, 5000); await tick(e, 5000); await responder(e, 'ler', v); }
  await tick(e, 5000); await responder(e, 'ler', 0, true);
  for (let k = 0; k < 5; k++) await tick(e, M, { lerLanca: true, premioLanca: true, carregando: k === 0 ? [0, 2] : [] });
  for (let k = 0; k < 4; k++) await tick(e, 11 * M, { premioLanca: true });
  // Fechamentos: todas as combinações, antes e depois de devolver a janela, com e sem nova tentativa.
  const fins = []; for (const failed of [false, true]) for (const ready of [false, true]) for (const stalled of [false, true]) fins.push({ failed, ready, stalled });
  for (const f of fins) for (const oficiais of [[K('ccc', 1)], []]) {
    e = await abrir(cheia, [K('ccc', 1)]);
    await e.passo('fechou', { i: 0, f }, { oficiais });
    await e.passo('fechou', { i: 0, f }, { oficiais });
    if (e.janelas[1]) { await e.passo('fechou', { i: 1, f }, { oficiais: [K('ccc', 1)] }); await cmd(e, 'open'); }
    if (e.janelas.length > 2) await e.passo('fechou', { i: 2, f }, { oficiais: [K('ccc', 1)] });
    for (const lanca of [false, true]) for (const segunda of [{}, { fecha: [f], lanca: true }]) {
      e = await novo(cheia, [K('ccc', 1), T('aaa', 9)]);
      await cmd(e, 'open', undefined, { abrir: [{ fecha: [f], lanca }, segunda, {}, { lanca }] });
      if (e.tick) await e.passo('tick');
      await cmd(e, 'login', 'kick', { abrir: [{ fecha: [f], lanca }] });
      await cmd(e, 'login', 'twitch');
      await e.passo('fechou', { i: e.janelas.length - 1, f });
      await cmd(e, 'login', 'twitch'); await e.passo('stop');
    }
  }
  // Sair e limpar a sessão.
  for (const [sim, lanca, ok] of [[false], [true, true], [true, false, true], [true, false, false]]) {
    e = await abrir(); await cmd(e, 'login', 'kick');
    await e.passo('sair', { sim, lanca: !!lanca });
    await e.passo('sair', { sim: true, lanca: true });
    await cmd(e, 'config', cheia); await cmd(e, 'open');
    if (e.saidas.length) await e.passo('limpou', { ok });
    await cmd(e, 'open'); await cmd(e, 'config', cheia);
  }
  // Vigia de memória dentro do runner.
  inicio(); e = await abrir();
  const cheio = { so: { total: 1000, livre: 10 }, metricas: [[100, 501], [101, 500], [102, 900]] };
  await tick(e, 5000, cheio);
  for (const p of [25000, 30000, 600000, 30000]) await tick(e, p, cheio);
  await tick(e, 30000, { ...cheio, semRecarga: true, metricas: 'lanca' });
  await tick(e, 30000, { so: 'lanca' });
  await cmd(e, 'config', { ...cheia, memoryGuard: false }); await tick(e, M, cheio);
  await cmd(e, 'config', cheia); await tick(e, 30000, cheio); await tick(e, 600000, { ...cheio, pids: { 0: 'lanca', 1: null } });
  return lista;
}

async function sorteados() {
  const lista = [];
  for (let semente = 1; semente <= 70; semente++) {
    const r = sorteio(semente), e = ambiente();
    lista.push(e.passos);
    let agora = 1798167600000, oficiais = quatro;
    const config = () => ({ ...cheia, enabled: r.chance(0.95), autoBau: r.chance(0.85), mostrarPontos: r.chance(0.85), dailyKick: r.chance(0.85), quality160: r.chance(0.1), hideChat: r.chance(0.5),
      memoryGuard: r.chance(0.8), maxTwitch: r.inteiro(0, 2), maxKick: r.inteiro(1, 4), ...(r.chance(0.1) ? { max: r.inteiro(1, 2) } : {}) });
    const fim = () => ({ failed: r.chance(0.5), ready: r.chance(0.5), stalled: r.chance(0.5) });
    await e.passo('comando', { nome: 'config', valor: cheia }, { agora, oficiais });
    await e.passo('comando', { nome: 'open' });
    for (let k = 0; k < 45; k++) {
      agora += r.um([0, 5000, 5000, 30000, 60000, 600000]);
      if (r.chance(0.08)) oficiais = quatro.filter(() => r.chance(0.75)).map(l => ({ ...l, viewers: r.inteiro(0, 5) }));
      const amb = { agora, oficiais };
      if (r.chance(0.04)) amb.lerLanca = true;
      if (r.chance(0.04)) amb.premioLanca = true;
      if (r.chance(0.1)) amb.carregando = [r.inteiro(0, 6)];
      if (r.chance(0.2)) amb.abrir = [0, 1, 2].map(() => ({ ...(r.chance(0.3) ? { fecha: [fim()] } : {}), ...(r.chance(0.3) ? { lanca: true } : {}) }));
      if (r.chance(0.3)) { amb.so = { total: 1000, livre: r.um([10, 500]) }; amb.metricas = [100, 101, 102, 103].map(p => [p, r.um([400, 600])]); }
      const sorte = r.proximo();
      if (e.pendentes.size && sorte < 0.55) {
        const n = r.um([...e.pendentes.keys()]), tipo = e.pendentes.get(n).tipo;
        const v = tipo === 'ler' ? r.um(['tocando', 'tocando', 'pausado', 'x']) : tipo === 'mostrarPontos' ? r.um([k, 100, null, 'x']) : r.um(['clicked', 'idle', 'missing', 'missing', 'tracker', undefined]);
        await e.passo('responder', r.chance(0.06) ? { n, falha: true } : { n, v }, amb);
      } else if (e.tick && sorte < 0.85) await e.passo('tick', {}, amb);
      else {
        const op = r.um(['open', 'open', 'open', 'config', 'config', 'close', 'reload', 'login', 'fechou', 'fechou', 'sair', 'stop']);
        const live = r.um(quatro), valor = { platform: live.platform, channel: live.channel };
        if (e.saidas.length) await e.passo('limpou', { ok: r.chance(0.7) }, amb);
        else if (op === 'fechou') await e.passo('fechou', { i: Math.max(0, e.janelas.length - 1 - r.inteiro(0, 3)), f: fim() }, amb);
        else if (op === 'sair') await e.passo('sair', { sim: r.chance(0.5), lanca: r.chance(0.2) }, amb);
        else if (op === 'stop') { await e.passo('stop', {}, amb); await e.passo('comando', { nome: 'config', valor: cheia }); await e.passo('comando', { nome: 'open' }); }
        else await e.passo('comando', { nome: op, ...(op === 'config' ? { valor: config() } : op === 'login' ? { valor: r.um(['kick', 'twitch']) } : op === 'open' ? {} : { valor }) }, amb);
      }
    }
  }
  return lista;
}
(async () => gravar('lives_runner', { dirigidos: await dirigidos(), sorteados: await sorteados() }))();
