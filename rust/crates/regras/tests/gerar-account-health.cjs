// Gera tests/fixtures/account_health.json rodando o JS original. Entradas sinteticas.
const fs = require('node:fs');
const path = require('node:path');
const { createHealth } = require('../../../../src/account-health');
const realDateNow = Date.now;
const cenarios = [
  { nome: 'falha-recupera',
    ops: [
      { op: 'opcoes', alerts: true, autoRecover: true },
      { op: 'relogio', t: 1000 },
      { op: 'fail', mensagem: 'Página saiu do ar', recuperavel: true, detalhe: 'ERR_INTERNET' },
      { op: 'fogo', id: 0 },
      { op: 'relogio', t: 20000 },
      { op: 'fogo', id: 1 },
      { op: 'online', valor: false },
      { op: 'relogio', t: 60000 },
      { op: 'fogo', id: 2 },
      { op: 'online', valor: true },
      { op: 'fogo', id: 3 },
      { op: 'relogio', t: 90000 },
      { op: 'fogo', id: 4 },
      { op: 'loaded' }
    ] },
  { nome: 'falha-nao-recupera',
    ops: [
      { op: 'opcoes', alerts: true, autoRecover: true },
      { op: 'relogio', t: 0 },
      { op: 'fail', mensagem: 'Sem conexão', recuperavel: false },
      { op: 'loaded' }
    ] },
  { nome: 'sem-avisos-e-sem-recuperacao',
    ops: [
      { op: 'opcoes', alerts: false, autoRecover: false },
      { op: 'relogio', t: 0 },
      { op: 'fail', mensagem: 'Travou', recuperavel: true },
      { op: 'configure' },
      { op: 'loaded' }
    ] },
  { nome: 'tres-tentativas-e-cansa',
    ops: [
      { op: 'opcoes', alerts: true, autoRecover: true },
      { op: 'relogio', t: 0 },
      { op: 'fail', mensagem: 'Caiu', recuperavel: true },
      { op: 'fogo', id: 0 },
      { op: 'relogio', t: 15000 },
      { op: 'fogo', id: 1 },
      { op: 'relogio', t: 45000 },
      { op: 'fogo', id: 2 },
      { op: 'relogio', t: 105000 },
      { op: 'fogo', id: 3 },
      { op: 'configure' }
    ] },
  { nome: 'estavel-e-volta',
    ops: [
      { op: 'opcoes', alerts: true, autoRecover: true },
      { op: 'relogio', t: 0 },
      { op: 'fail', mensagem: 'Problema A', recuperavel: true },
      { op: 'loaded' },
      { op: 'fail', mensagem: 'Problema A', recuperavel: true },
      { op: 'loaded' },
      { op: 'relogio', t: 61000 },
      { op: 'fogo', id: 1 },
      { op: 'fail', mensagem: 'Problema A', recuperavel: true }
    ] },
  { nome: 'manual-e-stop',
    ops: [
      { op: 'opcoes', alerts: true, autoRecover: true },
      { op: 'relogio', t: 0 },
      { op: 'fail', mensagem: 'Caiu 2', recuperavel: true },
      { op: 'manual' },
      { op: 'fail', mensagem: 'Caiu 3', recuperavel: true },
      { op: 'stop' },
      { op: 'fogo', id: 1 },
      { op: 'loaded' },
      { op: 'fail', mensagem: 'Depois do stop', recuperavel: true }
    ] },
  { nome: 'problema-muda-de-motivo',
    ops: [
      { op: 'opcoes', alerts: true, autoRecover: true },
      { op: 'relogio', t: 0 },
      { op: 'fail', mensagem: 'Motivo 1', recuperavel: true },
      { op: 'relogio', t: 100 },
      { op: 'fail', mensagem: 'Motivo 1', recuperavel: true, detalhe: 'mesmo' },
      { op: 'fail', mensagem: 'Motivo 2', recuperavel: true },
      { op: 'loaded' },
      { op: 'fail', mensagem: 'Motivo 2', recuperavel: true }
    ] }
];
const casos = cenarios.map(c => {
  let agora = 0;
  Date.now = () => agora;
  let proximoId = 1; // como setTimeout do Node, ids começam em 1 (id 0 é falsy no if (timer))
  const timers = new Map();
  const registro = { log: [], notify: [], reload: 0, mudou: 0, estados: [], timers: [] };
  const opcoes = { alerts: false, autoRecover: false };
  let online = true;
  const later = (fn, delay) => { const id = proximoId++; timers.set(id, fn); registro.timers.push({ id, at: agora + delay }); return id; };
  const cancel = (id) => { timers.delete(id); };
  const saude = createHealth({
    options: () => ({ alerts: opcoes.alerts, autoRecover: opcoes.autoRecover }),
    online: () => online,
    reload: () => { registro.reload++; },
    notify: (m) => { registro.notify.push(m); },
    changed: () => { registro.mudou++; },
    later, cancel,
    log: (tipo, mensagem, detalhe) => { registro.log.push({ tipo, mensagem, detalhe: detalhe === undefined ? '__ausente__' : detalhe }); }
  });
  const foto = (passo) => {
    const s = saude.state();
    registro.estados.push({ passo, problem: s.problem, message: s.message, attempts: s.attempts, nextRetry: s.nextRetry, timers: [...timers.keys()] });
  };
  foto('inicio');
  for (const passo of c.ops) {
    if (passo.op === 'relogio') { agora = passo.t; }
    else if (passo.op === 'opcoes') { opcoes.alerts = passo.alerts; opcoes.autoRecover = passo.autoRecover; }
    else if (passo.op === 'online') { online = passo.valor; }
    else if (passo.op === 'fail') { passo.detalhe === undefined ? saude.fail(passo.mensagem, passo.recuperavel) : saude.fail(passo.mensagem, passo.recuperavel, passo.detalhe); }
    else if (passo.op === 'loaded') saude.loaded();
    else if (passo.op === 'manual') saude.manual();
    else if (passo.op === 'configure') saude.configure();
    else if (passo.op === 'stop') saude.stop();
    else if (passo.op === 'fogo') { const fn = timers.get(passo.id); if (fn) { timers.delete(passo.id); fn(); } }
    foto(passo.op + ':' + (passo.mensagem || '') + ':' + (passo.id !== undefined ? passo.id : ''));
  }
  Date.now = realDateNow;
  return { nome: c.nome, ops: c.ops, registro };
});
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures/account_health.json'), JSON.stringify({ casos }) + '\n');
console.log(casos.length + ' cenarios');
