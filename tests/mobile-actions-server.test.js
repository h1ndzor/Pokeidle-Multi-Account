'use strict';

// POST /api/v1/action e /api/v1/action/confirm no servidor real: mesma
// autenticação por aparelho, assinatura ligada à ação e à conta, confirmação
// no PC, uso único e recusa por padrão.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const { createMobileServer } = require('../src/mobile-server');
const { createMobileAudit } = require('../src/mobile-audit');
const { createMobileAuth } = require('../src/mobile-auth');
const { createMobileActions, intentOp, confirmOp } = require('../src/mobile-actions');

const host = 'pc.example:8443';
const origin = 'https://' + host;
const headers = { Host: host, Origin: origin, 'Content-Type': 'application/json' };
const denied = '{"error":"denied"}';
const ACTION = '/api/v1/action';
const CONFIRM = '/api/v1/action/confirm';

async function setup(t, { enabled = true, applyAdvance = 0 } = {}) {
  const logs = [], dialogs = [], applied = [];
  let wall = 0, mono = 0, enabledNow = enabled, resolveDialog = null;
  const audit = createMobileAudit({ appLog: { info: (...a) => logs.push(a), warn: (...a) => logs.push(a) } });
  const gate = { locked: false, generation: 0 };
  let actions = null;
  const auth = createMobileAuth({ origin, now: () => wall, monotonic: () => mono, audit,
    onDeviceLost: id => actions?.cancelForDevice(id) });
  actions = createMobileActions({
    enabled: () => enabledNow,
    active: () => true,
    check: () => true,
    apply: (action, account) => {
      applied.push([action, account]);
      wall += applyAdvance;
      mono += applyAdvance;
      return true;
    },
    confirm: (message, detail) => { dialogs.push([message, detail]); return new Promise(resolve => { resolveDialog = resolve; }); },
    audit, now: () => wall, monotonic: () => mono, randomBytes: () => Buffer.from('0123456789abcdef')
  });
  const server = createMobileServer({ origin, audit, auth, actions, monotonic: () => mono,
    state: () => gate, snapshot: () => ({ locked: false, asOf: 1, accounts: [], events: [] }) });
  t.after(async () => { await server.close(); assert.ok(logs.every(([source]) => source === 'celular')); });
  const port = await server.start();
  function call(path, body, method = body === undefined ? 'GET' : 'POST') {
    return new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, path, method, agent: false, headers }, res => {
        let text = ''; res.setEncoding('utf8');
        res.on('data', chunk => { text += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, text }));
      });
      req.on('error', reject);
      req.end(body === undefined ? undefined : JSON.stringify(body));
    });
  }
  async function phone() {
    const keys = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const publicKey = keys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url');
    const { code } = auth.openPair();
    const paired = await call('/api/v1/pair', { code, publicKey });
    assert.equal(paired.status, 202);
    const { deviceId } = JSON.parse(paired.text);
    assert.equal(auth.decide(deviceId, true), true);
    async function proof(op, extra = {}) {
      const challenge = await call('/api/v1/challenge', { deviceId, op });
      if (challenge.status !== 200) return { challenge, body: null };
      const { nonce } = JSON.parse(challenge.text);
      const message = ['pokeidle-mobile-v1', origin, deviceId, op, nonce].join('\n');
      const signature = crypto.sign('sha256', Buffer.from(message),
        { key: keys.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
      return { challenge, body: { deviceId, nonce, signature, ...extra } };
    }
    return { deviceId, keys, publicKey, proof };
  }
  return { call, phone, audit, actions, logs, dialogs, applied, auth, server,
    setEnabled: v => { enabledNow = v; },
    advance: ms => { wall += ms; mono += ms; },
    advanceWall: ms => { wall += ms; }, advanceMono: ms => { mono += ms; },
    answer: yes => { const r = resolveDialog; resolveDialog = null; assert.ok(r, 'o diálogo do PC abriu'); r(yes); },
    get resolveDialog() { return resolveDialog; } };
}

const flush = () => new Promise(resolve => setImmediate(resolve));

async function pendingAction(f, p) {
  const signed = await p.proof(intentOp('alerts.mute', 0), { action: 'alerts.mute', account: '0' });
  const created = await f.call(ACTION, signed.body);
  assert.equal(created.status, 202);
  const ticket = JSON.parse(created.text);
  await flush();
  assert.equal(f.dialogs.length, 1);
  return ticket;
}

test('ações: sem actions no servidor, rota responde 403 e não existe efeito', async t => {
  const logs = [];
  const audit = createMobileAudit({ appLog: { info: (...a) => logs.push(a), warn: (...a) => logs.push(a) } });
  let time = 0;
  const auth = createMobileAuth({ origin, now: () => time, monotonic: () => time, audit });
  const server = createMobileServer({ origin, audit, auth, monotonic: () => time, state: () => ({ locked: false, generation: 0 }), snapshot: () => ({}) });
  t.after(() => server.close());
  const port = await server.start();
  const result = await new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: ACTION, method: 'POST', agent: false, headers }, res => {
      let text = ''; res.on('data', c => { text += c; }); res.on('end', () => resolve({ status: res.statusCode, text }));
    });
    req.on('error', reject); req.end('{}');
  });
  assert.equal(result.status, 403);
  assert.equal(result.text, denied);
});

test('ações: opt-in desligado, aparelho não autenticado, ação fora da lista e GET são recusados sem efeito', async t => {
  const f = await setup(t, { enabled: false });
  const p = await f.phone();
  // Opt-in desligado: o pedido assinado chega, mas não cria diálogo nem ação.
  const off = await p.proof(intentOp('hunt.pause', 0), { action: 'hunt.pause', account: '0' });
  assert.equal(off.challenge.status, 200);
  const offRes = await f.call(ACTION, off.body);
  assert.equal(offRes.status, 403); assert.equal(offRes.text, denied);
  assert.equal(f.dialogs.length + f.applied.length, 0);
  // Aparelho que não está pareado (id válido, sem estado): desafio é descartado e a prova falha.
  const stranger = 'AAAAAAAAAAAAAAAAAAAAAA';
  const strangerBody = { deviceId: stranger, nonce: 'A'.repeat(43), signature: 'A'.repeat(86), action: 'hunt.pause', account: '0' };
  const strangerRes = await f.call(ACTION, strangerBody);
  assert.equal(strangerRes.status, 401); assert.equal(strangerRes.text, denied);
  // Ação fora da lista nem ganha desafio; trocar a ação depois do desafio não aproveita a assinatura.
  const badChallenge = await f.call('/api/v1/challenge', { deviceId: p.deviceId, op: 'acao-intencao/hunt.stop/0' });
  assert.equal(badChallenge.status, 400);
  const signed = await p.proof(intentOp('hunt.pause', 0));
  const switched = await f.call(ACTION, { ...signed.body, action: 'hunt.stop', account: '0' });
  assert.equal(switched.status, 403);
  // Assinatura de snapshot não serve para ação, nem a de ação para snapshot.
  const snap = await p.proof('snapshot');
  const wrong = await f.call(ACTION, { ...snap.body, action: 'hunt.pause', account: '0' });
  assert.equal(wrong.status, 401);
  // Só POST na rota de ação.
  const get = await f.call(ACTION);
  assert.equal(get.status, 405);
  assert.equal(f.dialogs.length + f.applied.length, 0);
});

test('ações: pedido assinado, confirmação no PC, uso único, auditoria e limites de tempo', async t => {
  const f = await setup(t);
  const p = await f.phone();
  const { deviceId } = p;
  // 1. Pedido de pausa.
  const intent = await p.proof(intentOp('hunt.pause', 1), { action: 'hunt.pause', account: '1' });
  const created = await f.call(ACTION, intent.body);
  assert.equal(created.status, 202);
  const ticket = JSON.parse(created.text);
  assert.deepEqual(ticket, { id: 'MDEyMzQ1Njc4OWFiY2RlZg', action: 'hunt.pause', account: 1,
    summary: 'Pausar hunt automática da conta 2', expiresIn: 30 });
  await flush();
  assert.equal(f.dialogs.length, 1);
  assert.match(f.dialogs[0][1], /Pausar hunt automática da conta 2/);
  assert.deepEqual(f.applied, []);
  // 2. Ainda sem resposta do PC: 202 pendente (não age).
  const pending = await p.proof(confirmOp(ticket.id), { id: ticket.id });
  const waiting = await f.call(CONFIRM, pending.body);
  assert.equal(waiting.status, 202);
  assert.deepEqual(JSON.parse(waiting.text), { state: 'pending', expiresIn: 30 });
  assert.deepEqual(f.applied, []);
  // 3. Outro aparelho não confirma o pedido.
  const other = await f.phone();
  const stolen = await other.proof(confirmOp(ticket.id), { id: ticket.id });
  const stolenRes = await f.call(CONFIRM, stolen.body);
  assert.equal(stolenRes.status, 409);
  assert.deepEqual(f.applied, []);
  // 4. PC aprova; a confirmação do dono aplica uma única vez.
  f.answer(true);
  await flush();
  assert.deepEqual(f.applied, []);
  const done = await p.proof(confirmOp(ticket.id), { id: ticket.id });
  const applied = await f.call(CONFIRM, done.body);
  assert.equal(applied.status, 200);
  assert.deepEqual(JSON.parse(applied.text), { state: 'done', action: 'hunt.pause', account: 1 });
  assert.deepEqual(f.applied, [['hunt.pause', 1]]);
  // 5. Repetir a confirmação (novo desafio e prova válidos) não repete a ação.
  const again = await p.proof(confirmOp(ticket.id), { id: ticket.id });
  const repeated = await f.call(CONFIRM, again.body);
  assert.equal(repeated.status, 409);
  assert.deepEqual(f.applied, [['hunt.pause', 1]]);
  // 6. Auditoria registra nomes fixos, sem id do pedido, aparelho nem assinatura.
  const audit = JSON.stringify(f.logs);
  assert.match(audit, /Ação pedida · aparelho 1: Pausar hunt automática da conta 2/);
  assert.match(audit, /Ação aplicada · aparelho 1: Pausar hunt automática da conta 2/);
  assert.ok(!audit.includes(ticket.id));
  assert.ok(!audit.includes(deviceId));
  for (const secret of [deviceId, p.publicKey, done.body.signature])
    assert.ok(!JSON.stringify([created.text, waiting.text, applied.text, repeated.text]).includes(secret));
});

test('ações: PC nega e pedido vence em 30 s — nada é aplicado; falha na assinatura não consome efeito', async t => {
  const f = await setup(t);
  const p = await f.phone();
  const intent = await p.proof(intentOp('alerts.mute', 0), { action: 'alerts.mute', account: '0' });
  const created = await f.call(ACTION, intent.body);
  assert.equal(created.status, 202);
  const ticket = JSON.parse(created.text);
  await flush();
  f.answer(false);
  await flush();
  const deniedConfirm = await p.proof(confirmOp(ticket.id), { id: ticket.id });
  const deniedRes = await f.call(CONFIRM, deniedConfirm.body);
  assert.equal(deniedRes.status, 403);
  assert.deepEqual(f.applied, []);
  // Pedido novo, agora expirado antes da confirmação.
  const second = await p.proof(intentOp('alerts.mute', 0), { action: 'alerts.mute', account: '0' });
  const created2 = await f.call(ACTION, second.body);
  assert.equal(created2.status, 202);
  const ticket2 = JSON.parse(created2.text);
  await flush();
  f.answer(true);
  await flush();
  f.advance(30_000);
  const old = await p.proof(confirmOp(ticket2.id), { id: ticket2.id });
  const oldRes = await f.call(CONFIRM, old.body);
  assert.equal(oldRes.status, 409);
  assert.deepEqual(f.applied, []);
  const audit = JSON.stringify(f.logs);
  assert.match(audit, /Ação negada/);
  assert.match(audit, /Ação expirada/);
  assert.ok(!audit.includes(ticket.id) && !audit.includes(ticket2.id));
});

test('ações: relógio monotônico expira a intenção mesmo com prova de confirmação nova', async t => {
  const f = await setup(t);
  const p = await f.phone();
  async function requestAndApprove() {
    const intent = await p.proof(intentOp('alerts.mute', 0), { action: 'alerts.mute', account: '0' });
    const created = await f.call(ACTION, intent.body);
    assert.equal(created.status, 202);
    const ticket = JSON.parse(created.text);
    await flush();
    f.answer(true);
    await flush();
    return ticket;
  }
  // Monotônico passa de 30 s; civil fica em 29 s. Prova nova é gerada depois.
  const first = await requestAndApprove();
  f.advanceWall(29_000);
  f.advanceMono(31_000);
  const fresh = await p.proof(confirmOp(first.id), { id: first.id });
  const refused = await f.call(CONFIRM, fresh.body);
  assert.equal(refused.status, 409);
  assert.equal(refused.text, denied);
  assert.deepEqual(f.applied, []);
  // Civil passa de 30 s; monotônico fica em 29 s.
  const second = await requestAndApprove();
  f.advanceWall(31_000);
  f.advanceMono(29_000);
  const fresh2 = await p.proof(confirmOp(second.id), { id: second.id });
  const refused2 = await f.call(CONFIRM, fresh2.body);
  assert.equal(refused2.status, 409);
  assert.equal(refused2.text, denied);
  assert.deepEqual(f.applied, []);
  assert.match(JSON.stringify(f.logs), /Ação expirada/);
});

test('ações: autorização vence durante a aplicação — efeito único sem 401 de recusa e sem resposta ao aparelho vencido', async t => {
  const f = await setup(t, { applyAdvance: 2 });
  const p = await f.phone();
  const { deviceId } = p;
  const DAY = 24 * 60 * 60_000, STEP = 15 * 60_000;
  // Mantém o aparelho ativo com leituras a cada 15 min durante quase 24 h.
  for (let i = 0; i < 95; i++) {
    f.advance(STEP);
    const read = await p.proof('snapshot');
    const res = await f.call('/api/v1/snapshot', read.body);
    assert.equal(res.status, 200);
  }
  // Falta 1 ms para as 24 h da emissão; a última leitura foi há menos de 15 min.
  assert.equal(DAY - 1 - 95 * STEP, 899_999);
  f.advance(DAY - 1 - 95 * STEP);
  // Pede e confirma alerts.mute na conta 0; a aplicação avança 2 ms e vence o aparelho.
  const intent = await p.proof(intentOp('alerts.mute', 0), { action: 'alerts.mute', account: '0' });
  const created = await f.call(ACTION, intent.body);
  assert.equal(created.status, 202);
  const ticket = JSON.parse(created.text);
  await flush();
  f.answer(true);
  await flush();
  const signed = await p.proof(confirmOp(ticket.id), { id: ticket.id });
  // Sem resposta HTTP: nem 200 nem 401 com corpo de recusa.
  await assert.rejects(f.call(CONFIRM, signed.body));
  // O efeito aconteceu uma única vez e foi auditado; o aparelho vencido não recebe recusa.
  assert.deepEqual(f.applied, [['alerts.mute', 0]]);
  f.audit.flush();
  const log = JSON.stringify(f.logs);
  assert.match(log, /Ação aplicada · aparelho 1: Silenciar avisos da conta 1/);
  assert.doesNotMatch(log, /Ação negada/);
  assert.doesNotMatch(log, /Recusas no período/);
  assert.equal(log.includes(ticket.id), false);
  assert.equal(log.includes(deviceId), false);
});

test('ações: fechar o servidor cancela o pendente e audita uma vez; resposta tardia não aplica', async t => {
  const f = await setup(t);
  const p = await f.phone();
  const intent = await p.proof(intentOp('alerts.mute', 0), { action: 'alerts.mute', account: '0' });
  const created = await f.call(ACTION, intent.body);
  assert.equal(created.status, 202);
  await flush();
  assert.equal(f.dialogs.length, 1);
  await f.server.close();
  let log = JSON.stringify(f.logs);
  assert.match(log, /Ação cancelada · aparelho 1: Silenciar avisos da conta 1/);
  assert.equal((log.match(/Ação cancelada/g) || []).length, 1);
  f.answer(true);
  await flush();
  assert.deepEqual(f.applied, []);
  log = JSON.stringify(f.logs);
  assert.doesNotMatch(log, /Ação aplicada/);
  assert.doesNotMatch(log, /Ação negada/);
});

test('ações: revogar o aparelho dono encerra o pedido pendente uma vez antes de perder o ordinal', async t => {
  const f = await setup(t);
  const p = await f.phone();
  const ticket = await pendingAction(f, p);
  assert.equal(f.auth.revoke(p.deviceId), true);
  // Resposta positiva tardia do diálogo não aplica depois de o aparelho sair.
  f.answer(true);
  await flush();
  assert.deepEqual(f.applied, []);
  await f.server.close();
  const log = JSON.stringify(f.logs);
  const asked = log.indexOf('Ação pedida');
  const cancelled = log.indexOf('Ação cancelada');
  const revoked = log.indexOf('Autorização revogada');
  assert.ok(asked >= 0 && cancelled > asked && revoked > cancelled, log);
  assert.equal((log.match(/Ação cancelada/g) || []).length, 1);
  assert.doesNotMatch(log, /Ação aplicada|Ação negada|Ação expirada/);
  assert.equal(log.includes(ticket.id), false);
  assert.equal(log.includes(p.deviceId), false);
});

test('ações: revogar todos encerra o pendente uma vez antes da revogação', async t => {
  const f = await setup(t);
  const p = await f.phone();
  const ticket = await pendingAction(f, p);
  f.auth.revokeAll();
  await f.server.close();
  const log = JSON.stringify(f.logs);
  const asked = log.indexOf('Ação pedida');
  const cancelled = log.indexOf('Ação cancelada');
  const revoked = log.indexOf('Autorização revogada');
  assert.ok(asked >= 0 && cancelled > asked && revoked > cancelled, log);
  assert.equal((log.match(/Ação cancelada/g) || []).length, 1);
  assert.equal((log.match(/Autorização revogada/g) || []).length, 1);
  assert.doesNotMatch(log, /Ação aplicada|Ação negada|Ação expirada/);
  assert.equal(log.includes(ticket.id), false);
});

test('ações: expirar o aparelho encerra o pendente uma vez antes da expiração', async t => {
  const f = await setup(t);
  const p = await f.phone();
  const ticket = await pendingAction(f, p);
  f.advance(1_800_000); // 30 min sem uso: a autorização vence
  assert.deepEqual(f.auth.list(), []); // detecta o vencimento (sob demanda)
  f.answer(true);
  await flush();
  assert.deepEqual(f.applied, []);
  await f.server.close();
  const log = JSON.stringify(f.logs);
  const asked = log.indexOf('Ação pedida');
  const cancelled = log.indexOf('Ação cancelada');
  const expired = log.indexOf('Autorização expirada');
  assert.ok(asked >= 0 && cancelled > asked && expired > cancelled, log);
  assert.equal((log.match(/Ação cancelada/g) || []).length, 1);
  assert.equal((log.match(/Autorização expirada/g) || []).length, 1);
  assert.doesNotMatch(log, /Ação aplicada|Ação negada|Autorização revogada/);
  assert.equal(log.includes(ticket.id), false);
});

test('ações: revogar outro aparelho não cancela a intenção pendente do primeiro', async t => {
  const f = await setup(t);
  const p = await f.phone();
  const other = await f.phone();
  const ticket = await pendingAction(f, p);
  assert.equal(f.auth.revoke(other.deviceId), true);
  // O pedido do aparelho 1 continua pendente e ainda pode ser confirmado depois do PC.
  const status = await p.proof(confirmOp(ticket.id), { id: ticket.id });
  const waiting = await f.call(CONFIRM, status.body);
  assert.equal(waiting.status, 202);
  assert.deepEqual(JSON.parse(waiting.text), { state: 'pending', expiresIn: 30 });
  let log = JSON.stringify(f.logs);
  assert.match(log, /Autorização revogada · aparelho 2/);
  assert.doesNotMatch(log, /Ação cancelada|Ação negada|Ação aplicada/);
  f.answer(true);
  await flush();
  const signed = await p.proof(confirmOp(ticket.id), { id: ticket.id });
  const done = await f.call(CONFIRM, signed.body);
  assert.equal(done.status, 200);
  assert.deepEqual(f.applied, [['alerts.mute', 0]]);
  log = JSON.stringify(f.logs);
  assert.match(log, /Ação aplicada · aparelho 1: Silenciar avisos da conta 1/);
});
