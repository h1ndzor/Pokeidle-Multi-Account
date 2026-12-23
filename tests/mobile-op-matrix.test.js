'use strict';

// Matriz de operações assinadas x rotas: cada rota só aceita a operação exata
// que lhe pertence; toda divergência é recusada antes do provedor de snapshot
// ou do motor de ações.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const { createMobileServer } = require('../src/mobile-server');
const { createMobileAudit } = require('../src/mobile-audit');
const { createMobileAuth } = require('../src/mobile-auth');
const { intentOp, confirmOp } = require('../src/mobile-actions');

const host = 'pc.example:8443';
const origin = 'https://' + host;
const headers = { Host: host, Origin: origin, 'Content-Type': 'application/json' };
const ID = 'MDEyMzQ1Njc4OWFiY2RlZg';
const denied = '{"error":"denied"}';

test('matriz: snapshot só aceita snapshot; ação e confirmação só aceitam o op exato', async t => {
  const logs = [], snapshotCalls = [], intents = [], confirms = [];
  let time = 0;
  const audit = createMobileAudit({ appLog: { info: (...a) => logs.push(a), warn: (...a) => logs.push(a) } });
  const auth = createMobileAuth({ origin, now: () => time, monotonic: () => time, audit });
  const actions = {
    intent: args => { intents.push(args); return { ok: true, status: 202,
      body: { id: ID, action: args.action, account: args.account, summary: 'x', expiresIn: 30 } }; },
    confirm: args => { confirms.push(args); return { ok: true, status: 200,
      body: { state: 'done', action: 'hunt.pause', account: 0 } }; }
  };
  const server = createMobileServer({ origin, audit, auth, actions, monotonic: () => time,
    state: () => ({ locked: false, generation: 0 }),
    snapshot: () => {
      snapshotCalls.push(1);
      return { locked: false, asOf: 1, accounts: [], events: [] };
    } });
  t.after(async () => { await server.close(); assert.ok(logs.every(([source]) => source === 'celular')); });
  const port = await server.start();

  function call(path, body) {
    return new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, path, method: 'POST', agent: false, headers }, res => {
        let text = ''; res.setEncoding('utf8');
        res.on('data', chunk => { text += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, text }));
      });
      req.on('error', reject); req.end(JSON.stringify(body));
    });
  }

  const keys = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const publicKey = keys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url');
  const { code } = auth.openPair();
  const paired = await call('/api/v1/pair', { code, publicKey });
  assert.equal(paired.status, 202);
  const { deviceId } = JSON.parse(paired.text);
  assert.equal(auth.decide(deviceId, true), true);

  async function signed(op, extra) {
    const challenge = await call('/api/v1/challenge', { deviceId, op });
    assert.equal(challenge.status, 200, op);
    const { nonce } = JSON.parse(challenge.text);
    const message = ['pokeidle-mobile-v1', origin, deviceId, op, nonce].join('\n');
    const signature = crypto.sign('sha256', Buffer.from(message),
      { key: keys.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
    return { deviceId, nonce, signature, ...extra };
  }

  const ops = [
    { name: 'snapshot', op: 'snapshot' },
    { name: 'intenção pausa 0', op: intentOp('hunt.pause', 0) },
    { name: 'intenção silêncio 1', op: intentOp('alerts.mute', 1) },
    { name: 'confirmação', op: confirmOp(ID) }
  ];
  const routes = [
    { name: 'snapshot', path: '/api/v1/snapshot', extra: {}, accept: op => op === 'snapshot', status: 200 },
    { name: 'ação', path: '/api/v1/action', extra: { action: 'hunt.pause', account: '0' },
      accept: op => op === intentOp('hunt.pause', 0), status: 202 },
    { name: 'confirmação', path: '/api/v1/action/confirm', extra: { id: ID },
      accept: op => op === confirmOp(ID), status: 200 }
  ];

  for (const route of routes) {
    for (const entry of ops) {
      const before = [snapshotCalls.length, intents.length, confirms.length];
      const body = await signed(entry.op, route.extra);
      const result = await call(route.path, body);
      const after = [snapshotCalls.length, intents.length, confirms.length];
      if (route.accept(entry.op)) {
        assert.equal(result.status, route.status, route.name + ' com ' + entry.name);
        if (route.name === 'snapshot') assert.equal(after[0] - before[0], 1);
        else if (route.name === 'ação') assert.deepEqual([after[0] - before[0], after[1] - before[1], after[2] - before[2]], [0, 1, 0]);
        else assert.deepEqual([after[0] - before[0], after[1] - before[1], after[2] - before[2]], [0, 0, 1]);
      } else {
        assert.equal(result.status, 401, route.name + ' deve recusar ' + entry.name);
        assert.equal(result.text, denied);
        assert.deepEqual(after, before, route.name + ' não pode chamar o provedor nem o efeito com ' + entry.name);
      }
    }
  }
});
