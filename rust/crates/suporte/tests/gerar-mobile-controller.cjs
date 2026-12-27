// Gera fixtures/mobile_controller.json rodando src/mobile-controller.js com o servidor, a autenticação,
// a auditoria, as ações e os eventos originais. Relógio, sorteio e a porta são controlados: nada escuta.
'use strict';
const path = require('node:path');
const crypto = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { sorteio, gravar } = require('./gerar-comum.cjs');
let mundo; // o do roteiro atual
Date.now = () => mundo.t;
performance.now = () => mundo.t - 1.8e12;
crypto.randomInt = () => ++mundo.n * 7919;
crypto.randomBytes = n => Buffer.alloc(n, ++mundo.n);
global.setInterval = fn => { mundo.minuto = fn; return {}; };
const { createMobileController } = require('../../../../src/mobile-controller');
const { createMobileServer } = require('../../../../src/mobile-server');

const O = 'https://pc.rede.ts.net', O2 = 'https://novo.rede.ts.net:8443';
// Chaves públicas de teste, geradas uma vez e congeladas aqui (as privadas foram descartadas).
const CHAVES = require('./fixtures/mobile_chaves.json').chaves;
const assentar = async () => { for (let i = 0; i < 6; i++) await new Promise(ok => setImmediate(ok)); };

function criar({ versao = '1.4.0-beta.1', pacote = true, origem = O, senha = true } = {}) {
  const m = mundo = { t: 1.8e12, n: 0, locked: false, senha, epoch: 0, closing: false, trusted: true, disco: true, criaServidor: true,
    fim: [], dialogos: [], logs: [], serves: [], perguntas: [], servidores: [], consultas: [], cmds: 0 };
  m.config = { mobileAccess: { enabled: true, origin: origem }, accountCount: 2, enabled: [true, true, false, false], accountAlerts: { remote: [true, true, true, true] }, remote: { types: { shiny: true, drop: true, quedas: false } }, privateAlerts: false };
  const log = nivel => (o, t) => m.logs.push([nivel, o, t]);
  m.c = createMobileController({ version: versao, packaged: pacote, config: m.config, gate: { get locked() { return m.locked; }, state: () => ({ enabled: m.senha }) }, epoch: () => m.epoch, closing: () => m.closing,
    save() { if (!m.disco) throw Error('disco SECRETO'); }, appLog: { info: log('info'), warn: log('warn') }, sources: {}, actionCheck: () => true,
    confirm: (mensagem, detalhe) => new Promise((ok, falha) => { if (mensagem === 'Permitir ação pelo celular?') return; m.dialogos.push([mensagem, detalhe]); m.perguntas.push({ ok, falha }); }),
    inspectServe: ({ origin, port }) => new Promise((ok, falha) => { m.serves.push([origin, port]); m.consultas.push({ ok, falha }); }),
    makeServer(deps) {
      if (!m.criaServidor) throw Error('SECRETO');
      const s = { deps };
      m.servidores.push(s);
      s.server = createMobileServer({ ...deps, listen: http => { s.http = http; } });
      return s.server;
    } });
  return m;
}

const fazer = {
  cmd: (m, p) => { const k = m.cmds++; m.c.command(p.nome, p.v, () => m.trusted).then(v => m.fim.push([k, 'ok', v]), e => m.fim.push([k, 'erro', e.message])); },
  responder: (m, p) => { const q = m.perguntas[p.i]; p.r === 'erro' ? q.falha(Error('SECRETO')) : q.ok(p.r); },
  porta: (m, p) => { const s = m.servidores[p.i], h = s.http; if (p.porta === null) return h.emit('error', Error('SECRETO')); s.ok = true; h.address = () => ({ port: p.porta }); h.emit('listening'); },
  consulta: (m, p) => { const q = m.consultas[p.i]; p.r === null ? q.falha(Error('Operação cancelada.')) : q.ok({ checkedAt: p.r }); },
  cair: m => m.servidores.at(-1).http.emit('error', Error('SECRETO')),
  minuto: m => m.minuto(),
  env: (m, p) => { m[p.campo] = p.v; },
  bloquear: m => { m.locked = true; m.epoch++; m.c.stop(); }, // o que o app faz ao bloquear
  origem: (m, p) => { m.config.mobileAccess.origin = p.v; },
  tempo: (m, p) => { m.t += p.ms; },
  stop: m => m.c.stop(),
  summary: m => m.c.summary(),
  forward: (m, p) => { m.c.forward({ account: p.conta, type: p.tipo, at: m.t + p.dif, text: 'SECRETO' }); },
  // Daqui em diante, o que o servidor faz num pedido do celular: `sync()` antes de tudo.
  par: (m, p) => { const s = m.servidores.at(-1); return s.server.sync() && s.deps.auth.pair(s.deps.origin, { code: p.codigo, publicKey: CHAVES[p.chave] }).status; },
  acesso: (m, p) => { const s = m.servidores.at(-1); if (!s.server.sync()) return null; const d = s.deps.auth.list()[p.i]; if (d) s.deps.audit.record('access', d.deviceId); return !!d; },
  recusa: m => { const s = m.servidores.at(-1); if (!s.server.sync()) return null; s.deps.audit.record('refused'); return true; },
  acao: (m, p) => { const s = m.servidores.at(-1); if (!s.server.sync()) return null; const d = s.deps.auth.list()[p.i]; return d ? s.deps.actions.intent({ action: 'alerts.mute', account: p.conta, deviceId: d.deviceId }).status : false; },
  snapshot: m => { const s = m.servidores.at(-1); return s.server.sync() && s.deps.snapshot(); }
};

async function rodar(opcoes, proximo, passos) {
  const m = criar(opcoes), saida = [];
  for (let n = 0; n < passos; n++) {
    const p = proximo(m, n);
    if (!p) break;
    const valor = fazer[p.op](m, p);
    await assentar();
    const passo = { ...p };
    if (['par', 'acesso', 'recusa', 'acao', 'snapshot', 'summary'].includes(p.op)) passo.valor = valor ?? null;
    for (const k of ['fim', 'dialogos', 'logs', 'serves']) { if (m[k].length) passo[k] = m[k]; m[k] = []; }
    for (const [, ok, v] of passo.fim ?? []) if (ok === 'ok' && 'pair' in v) m.status = v;
    passo.cfg = [m.config.mobileAccess.enabled, m.config.mobileAccess.origin, m.config.mobileActionsEnabled ?? null, m.config.mobileActionsEnabled !== undefined];
    saida.push(passo);
  }
  m.c.stop();
  return { opcoes, passos: saida };
}

const cmd = (nome, v) => ({ op: 'cmd', nome: 'mobile-' + nome, ...(v === undefined ? {} : { v }) });
// Um uso inteiro, sem sorteio: ligar, parear, agir, revogar, desligar.
const uso = acoes => [acoes && cmd('actions-opt-in', true), acoes && { op: 'responder', i: 0, r: true }, cmd('start'), m => ({ op: 'responder', i: m.perguntas.length - 1, r: true }), { op: 'porta', i: 0, porta: 50000 }, cmd('pair-open'), m => ({ op: 'responder', i: m.perguntas.length - 1, r: true }),
  m => ({ op: 'par', codigo: m.status.pair.code, chave: 0 }), cmd('status'), m => cmd('pair-approve', { id: m.status.pair.id, fingerprint: m.status.pair.fingerprint, approve: true }), m => ({ op: 'responder', i: m.perguntas.length - 1, r: true }), { op: 'acesso', i: 0 }, { op: 'acesso', i: 0 }, { op: 'recusa' }, { op: 'acao', i: 0, conta: 1 }, { op: 'minuto' },
  { op: 'forward', conta: 0, tipo: 'shiny', dif: 0 }, { op: 'forward', conta: 1, tipo: 'quedas', dif: 0 }, { op: 'snapshot' }, m => cmd('revoke', m.status.devices[0].id), cmd('stop'), cmd('status')].filter(Boolean);
const disco = v => ({ op: 'env', campo: 'disco', v }), ultima = r => m => ({ op: 'responder', i: m.perguntas.length - 1, r });
const abrir = [{ op: 'env', campo: 'locked', v: false }, cmd('status')];
const fixos = [
  // Disco falhando: a escolha volta ao que era, inclusive ausente.
  [disco(false), cmd('actions-opt-in', true), ultima(true), disco(true), cmd('actions-opt-in', true), ultima(true), disco(false), cmd('actions-opt-in', false), cmd('set-origin', O2), cmd('set-origin', O), disco(true), cmd('set-origin', O2), cmd('actions-opt-in', false), disco(false), cmd('actions-opt-in', true), ultima(true), cmd('status')],
  // Ligado e o disco falha ao trocar a origem: a origem volta, o acesso fica desligado.
  [cmd('start'), ultima(true), { op: 'porta', i: 0, porta: 50000 }, disco(false), cmd('set-origin', O2), cmd('status')],
  // Bloqueio com cada espera em voo; desbloquear não revive nada.
  [cmd('start'), { op: 'bloquear' }, ...abrir, ultima(true), cmd('status')],
  [cmd('start'), ultima(true), { op: 'bloquear' }, ...abrir, cmd('start'), ultima(true), { op: 'porta', i: 1, porta: 50001 }, cmd('status')],
  [cmd('serve-check'), cmd('serve-check'), { op: 'bloquear' }, ...abrir, { op: 'consulta', i: 0, r: 1 }, cmd('serve-check'), { op: 'consulta', i: 1, r: 2 }],
  [...uso(true).slice(0, 10), { op: 'bloquear' }, ...abrir, ultima(true), cmd('status')],
  // A época muda, ou a origem é trocada por fora, no meio de cada espera.
  [cmd('start'), { op: 'env', campo: 'epoch', v: 1 }, ultima(true), cmd('actions-opt-in', true), { op: 'env', campo: 'epoch', v: 2 }, ultima(true), cmd('status')],
  [cmd('start'), { op: 'origem', v: O2 }, ultima(true), cmd('status')],
  [cmd('start'), ultima(true), { op: 'origem', v: O2 }, { op: 'porta', i: 0, porta: 50000 }, cmd('status')],
  [cmd('start'), ultima(true), { op: 'env', campo: 'epoch', v: 1 }, { op: 'recusa' }, cmd('status')],
  // Servidor sobe depois de um comando novo; cai depois de ligado; consulta com a porta trocada.
  [cmd('start'), ultima(true), cmd('start'), { op: 'porta', i: 0, porta: 50000 }, cmd('status')],
  [...uso(true).slice(0, 15), { op: 'cair' }, { op: 'acesso', i: 0 }, { op: 'minuto' }, { op: 'summary' }, cmd('start')],
  [cmd('serve-check'), cmd('start'), ultima(true), { op: 'porta', i: 0, porta: 50000 }, { op: 'consulta', i: 0, r: 1 }, cmd('serve-check'), { op: 'consulta', i: 1, r: 2 }, cmd('serve-check'), { op: 'env', campo: 'epoch', v: 9 }, { op: 'consulta', i: 2, r: 3 }, { op: 'summary' }]
];
const roteiro = lista => (m, n) => typeof lista[n] === 'function' ? lista[n](m) : lista[n];

function sortear(r, calmo = false) {
  const abertas = { responder: new Set(), consulta: new Set() };
  let vistasP = 0, vistasC = 0;
  let jaEram = false;
  return m => {
    if (calmo && !jaEram) { jaEram = true; vistasP = m.perguntas.length; }
    while (vistasP < m.perguntas.length) abertas.responder.add(vistasP++);
    while (vistasC < m.consultas.length) abertas.consulta.add(vistasC++);
    const s = m.servidores.at(-1), i = m.servidores.length - 1;
    if (abertas.responder.size && r.chance(0.6)) { const k = r.chance(0.85) ? [...abertas.responder].at(-1) : [...abertas.responder][0]; abertas.responder.delete(k); return { op: 'responder', i: k, r: r.um([true, true, true, true, true, true, false, 'erro', 'sim']) }; }
    if (s && !s.ok && !s.falhou && s.http && r.chance(0.6)) { const bem = r.chance(0.85); if (!bem) s.falhou = true; return { op: 'porta', i, porta: bem ? 50000 + i : null }; }
    if (abertas.consulta.size && r.chance(0.4)) { const k = [...abertas.consulta][0]; abertas.consulta.delete(k); return { op: 'consulta', i: k, r: r.um([1, 2, null]) }; }
    // Voltar ao normal logo, senão tudo é recusado.
    for (const [campo, bom] of [['locked', false], ['closing', false], ['trusted', true], ['senha', true], ['disco', true], ['criaServidor', true]]) if (m[campo] !== bom && r.chance(0.5)) return { op: 'env', campo, v: bom };
    if (r.chance(calmo ? 0.03 : 0.07)) { const campo = r.um(['locked', 'closing', 'trusted', 'senha', 'disco', 'criaServidor', 'epoch']); return { op: 'env', campo, v: campo === 'epoch' ? m.epoch + 1 : !['trusted', 'senha', 'disco', 'criaServidor'].includes(campo) }; }
    if (r.chance(calmo ? 0.015 : 0.03)) return r.um([{ op: 'bloquear' }, { op: 'stop' }, { op: 'origem', v: r.um([O, O2, '']) }]);
    const ligado = m.config.mobileAccess.enabled, st = m.status;
    if (!ligado && r.chance(0.5)) return cmd('start');
    if (!ligado && m.config.mobileAccess.origin === '' && r.chance(0.5)) return cmd('set-origin', O);
    if (ligado && s?.ok) {
      if (st?.pair?.code && r.chance(0.6)) return { op: 'par', codigo: r.chance(0.8) ? st.pair.code : '00000000', chave: r.inteiro(0, CHAVES.length - 1) };
      if (st?.pair?.id && r.chance(0.6)) return cmd('pair-approve', { id: st.pair.id, fingerprint: r.chance(0.9) ? st.pair.fingerprint : '0000-0000-0000-0000', approve: r.chance(0.8) });
      if (r.chance(0.15)) return cmd('pair-open');
      if (r.chance(calmo ? 0.8 : 0.5)) return r.um([{ op: 'acesso', i: r.inteiro(0, 2) }, { op: 'recusa' }, { op: 'acao', i: r.inteiro(0, 1), conta: r.inteiro(0, 3) }, { op: 'snapshot' }, { op: 'minuto' }, { op: 'forward', conta: r.inteiro(0, 3), tipo: r.um(['shiny', 'drop', 'quedas', 'estoque', 'kick', 'toString']), dif: r.um([0, 0, 0, -5000, 5]) }, { op: 'tempo', ms: r.um([1000, 1000, 29000, 61000, 95000, 31 * 60000]) }, st?.devices?.length ? cmd('revoke', r.um(st.devices).id) : cmd('status')]);
      if (r.chance(0.05)) return { op: 'cair' };
    }
    return r.um([cmd('status'), cmd('status'), cmd('status'), { op: 'summary' }, cmd('stop'), cmd('serve-check'), cmd('serve-check'), cmd('start'), cmd('pair-open'), cmd('revoke-all'), cmd('revoke', 'AAAAAAAAAAAA'), cmd('actions-opt-in', true), cmd('actions-opt-in', true), cmd('actions-opt-in', false),
      cmd('set-origin', r.um([O, O2])), cmd('set-origin', 'https://mal.example'), cmd('pair-approve', { id: 'AAAAAAAAAAAA', fingerprint: 'ABCD-1234-5678-ABCD', approve: true }), cmd('status', null), cmd('inventado')]);
  };
}

(async () => {
  const roteiros = [await rodar({}, roteiro(uso(false)), 50), await rodar({}, roteiro(uso(true)), 50)];
  for (const f of fixos) roteiros.push(await rodar({}, roteiro(f), 50));
  const r = sorteio(1989);
  for (const opcoes of [{ versao: '1.3.0' }, { pacote: false }, { senha: false }, { origem: '' }]) roteiros.push(await rodar(opcoes, sortear(r), 40));
  for (let i = 0; i < 80; i++) {
    // Metade começa com um celular já aprovado, para o sorteio chegar às ações, contagens e revogações.
    const inicio = i % 2 ? uso(i % 4 === 1).slice(0, i % 4 === 1 ? 11 : 9) : [], livre = sortear(r, i % 2 === 1);
    roteiros.push(await rodar({}, (m, n) => n < inicio.length ? roteiro(inicio)(m, n) : livre(m), 45));
  }
  gravar(path.join(__dirname, 'fixtures'), 'mobile_controller', { roteiros });
  process.exit(0);
})();
