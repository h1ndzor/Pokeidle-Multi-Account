'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { subtle } = crypto.webcrypto;
const { createMobileAuth } = require('../src/mobile-auth');

const origin = 'https://pc.example:8443';
const other = 'https://pc.example';
const min = 60_000;
const b64 = bytes => Buffer.from(bytes).toString('base64url');
const denied = { status: 401, body: { error: 'denied' } };
const unknown = b64(Buffer.alloc(16, 255));
const challenge = (a, deviceId) => a.challenge(origin, { deviceId, op: 'snapshot' });
const message = (deviceId, nonce, from = origin, op = 'snapshot') =>
  new TextEncoder().encode(`pokeidle-mobile-v1\n${from}\n${deviceId}\n${op}\n${nonce}`);

function setup() {
  let wall = 1_800_000_000_000, mono = 0, counter = 0;
  const devices = new Map();
  const a = createMobileAuth({
    origin, devices, now: () => wall, monotonic: () => mono,
    randomInt: max => { assert.equal(max, 1e8); return counter++; },
    randomBytes: n => Buffer.alloc(n, ++counter)
  });
  return { a, devices, advance(ms, elapsed = ms) { wall += ms; mono += elapsed; } };
}

function phone(a) {
  const keys = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const publicKey = b64(keys.publicKey.export({ format: 'der', type: 'spki' }));
  function pair(code = a.openPair().code) {
    return a.pair(origin, { code, publicKey });
  }
  function enroll() {
    const { deviceId } = pair().body;
    assert.equal(a.decide(deviceId, true), true);
    return deviceId;
  }
  function proof(deviceId, nonce = challenge(a, deviceId).body.nonce, from, op) {
    const signature = b64(crypto.sign('sha256', message(deviceId, nonce, from, op),
      { key: keys.privateKey, dsaEncoding: 'ieee-p1363' }));
    return { deviceId, nonce, signature };
  }
  return { pair, enroll, proof, publicKey };
}

test('mobile auth: WebCrypto não exportável → SPKI, impressão e assinatura P1363 no Node', async () => {
  const a = createMobileAuth({ origin });
  const keys = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
  assert.equal(keys.privateKey.extractable, false);
  const der = await subtle.exportKey('spki', keys.publicKey);
  const code = a.openPair().code;
  const result = a.pair(origin, { code, publicKey: b64(der) });
  assert.equal(result.status, 202);
  const { deviceId } = result.body;
  const hash = Buffer.from(await subtle.digest('SHA-256', der));
  const fingerprint = hash.toString('hex', 0, 8).toUpperCase().match(/.{4}/g).join('-');
  assert.deepEqual(a.approval(), { deviceId, fingerprint });
  assert.ok(a.decide(deviceId, true));
  const { nonce } = challenge(a, deviceId).body;
  const signature = b64(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' },
    keys.privateKey, message(deviceId, nonce)));
  assert.equal(signature.length, 86);
  const proof = { deviceId, nonce, signature };
  const responses = await Promise.all([1, 2].map(() => Promise.resolve().then(() => a.verify(origin, proof))));
  assert.deepEqual(responses.map(r => r.status), [200, 401]);
  assert.equal(responses[0].locked, false);
  assert.ok(responses[0].current());
});

test('mobile auth: código com zeros, substituição, prazo exato e consumo antes de decidir', () => {
  const { a, advance } = setup();
  const p = phone(a);
  assert.deepEqual(a.openPair(), { code: '00000000', expiresIn: 90 });
  const next = a.openPair().code;
  assert.deepEqual(p.pair('00000000'), denied);
  advance(90_000);
  assert.deepEqual(p.pair(next), denied);
  const code = a.openPair().code;
  const { deviceId } = p.pair(code).body;
  assert.deepEqual(p.pair(code), denied);
  const fresh = p.pair().body.deviceId;
  assert.equal(a.decide(deviceId, true), false);
  assert.equal(a.decide(fresh, false), false);
  assert.equal(a.approval(), null);
  assert.equal(a.decide(fresh, true), false);
  const late = p.pair().body.deviceId;
  advance(min);
  assert.equal(a.decide(late, true), false);
  assert.deepEqual(a.list(), []);
});

test('mobile auth: cinco falhas globais, lock não zera espera exponencial limitada a 5 min', () => {
  const { a, advance } = setup();
  const phones = [phone(a), phone(a)];
  for (const seconds of [30, 60, 120, 240, 300, 300]) {
    const { code } = a.openPair();
    for (let i = 0; i < 5; i++) assert.deepEqual(phones[i % 2].pair('99999999'), denied);
    assert.deepEqual(phones[0].pair(code), denied);
    a.setLocked(true);
    a.setLocked(false);
    advance(seconds * 1000 - 1);
    assert.equal(a.openPair(), null);
    advance(1);
  }
  phones[0].enroll();
  a.openPair();
  for (let i = 0; i < 5; i++) phones[1].pair('99999999');
  advance(30_000);
  assert.ok(a.openPair());
});

test('mobile auth: SPKI estrita, ponto inválido, bits residuais, código string e forma exata', () => {
  const { a } = setup();
  const { publicKey } = phone(a);
  const { code } = a.openPair();
  const point = Buffer.from(publicKey, 'base64url');
  point.fill(0, 27);
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const alias = publicKey.slice(0, -1) + alphabet[alphabet.indexOf(publicKey.at(-1)) + 1];
  assert.deepEqual(Buffer.from(alias, 'base64url'), Buffer.from(publicKey, 'base64url'));
  const wrongCurve = crypto.generateKeyPairSync('ec', { namedCurve: 'secp384r1' }).publicKey;
  for (const value of [publicKey + '=', publicKey + ' ', alias, b64(point), null,
    b64(wrongCurve.export({ type: 'spki', format: 'der' }))]) {
    assert.equal(a.pair(origin, { code, publicKey: value }).status, 400);
  }
  for (const body of [null, [], { code: 0, publicKey }, { code, publicKey, scopes: ['admin'] }]) {
    assert.equal(a.pair(origin, body).status, 400);
  }
  assert.equal(a.pair(other, { code, publicKey }).status, 403);
  assert.equal(a.pair(origin, { code, publicKey }).status, 202);
});

test('mobile auth: quatro aparelhos; revogação libera vaga e invalida provas em curso', () => {
  const { a } = setup();
  const p = phone(a);
  const id = p.enroll();
  const proof = a.verify(origin, p.proof(id));
  const waiting = p.proof(id);
  for (let i = 0; i < 3; i++) phone(a).enroll();
  assert.equal(a.list().length, 4);
  assert.equal(a.openPair(), null);
  assert.deepEqual(phone(a).pair('12345678'), denied);
  assert.ok(a.revoke(id));
  assert.equal(proof.current(), false);
  assert.deepEqual(a.verify(origin, waiting), denied);
  assert.ok(phone(a).enroll());
  a.revokeAll();
  assert.deepEqual(a.list(), []);
});

test('mobile auth: desconhecido, pendente, negado e revogado têm desafios descartáveis e mesmo erro', () => {
  const { a, devices } = setup();
  const p = phone(a);
  const pending = p.pair().body.deviceId;
  function check(id) {
    const result = challenge(a, id);
    assert.equal(result.status, 200);
    assert.deepEqual(Object.keys(result.body).sort(), ['expiresIn', 'nonce']);
    assert.equal(result.body.expiresIn, 30);
    assert.equal(Buffer.from(result.body.nonce, 'base64url').length, 32);
    assert.deepEqual(a.verify(origin, p.proof(id, result.body.nonce)), denied);
  }
  check(unknown);
  check(pending);
  a.decide(pending, false);
  check(pending);
  const id = p.pair().body.deviceId;
  const old = p.proof(id);
  a.decide(id, true);
  assert.deepEqual(a.verify(origin, old), denied);
  a.revoke(id);
  check(id);
  assert.equal(devices.size, 0);
});

test('mobile auth: origem, operação, chave, nonce, aparelho e formato vinculados', () => {
  const { a, advance } = setup();
  const p = phone(a), q = phone(a);
  const id = p.enroll(), second = q.enroll();
  assert.equal(a.challenge(other, { deviceId: id, op: 'snapshot' }).status, 403);
  assert.equal(a.challenge(origin, { deviceId: id, op: 'read' }).status, 400);
  assert.equal(challenge(a, id + '=').status, 400);
  assert.deepEqual(a.verify(origin, p.proof(id, undefined, other)), denied);
  assert.deepEqual(a.verify(origin, p.proof(id, undefined, origin, 'write')), denied);
  const proof = p.proof(id);
  assert.equal(a.verify(other, proof).status, 403);
  assert.deepEqual(a.verify(origin, q.proof(second, proof.nonce)), denied);
  assert.deepEqual(a.verify(origin, q.proof(id, proof.nonce)), denied);
  assert.deepEqual(a.verify(origin, proof), denied);
  const malformed = p.proof(id);
  assert.equal(a.verify(origin, { ...malformed, signature: malformed.signature + '=' }).status, 400);
  assert.deepEqual(a.verify(origin, malformed), denied);
  const expired = p.proof(id);
  advance(30_000);
  assert.deepEqual(a.verify(origin, expired), denied);
});

test('mobile auth: no máximo dois pendentes e 24 pedidos em janela móvel por aparelho', () => {
  const { a, advance } = setup();
  const p = phone(a), id = p.enroll(), second = phone(a).enroll();
  const first = p.proof(id), next = p.proof(id);
  const excess = challenge(a, id);
  assert.equal(excess.status, 200);
  assert.deepEqual(a.verify(origin, p.proof(id, excess.body.nonce)), denied);
  assert.equal(a.verify(origin, first).status, 200);
  assert.equal(a.verify(origin, next).status, 200);
  for (let i = 0; i < 8; i++) assert.equal(a.verify(origin, p.proof(id)).status, 200);
  assert.deepEqual(a.verify(origin, first), denied); // pedido 23
  const last = p.proof(id);
  assert.deepEqual(a.verify(origin, last), denied);
  assert.equal(challenge(a, second).status, 200);
  advance(min - 1);
  const discarded = p.proof(id);
  advance(1);
  assert.deepEqual(a.verify(origin, discarded), denied);
  assert.equal(a.verify(origin, p.proof(id)).status, 200);
});

test('mobile auth: somente prova válida renova ociosidade; prazo absoluto prevalece', () => {
  const { a, advance } = setup();
  const p = phone(a);
  const idle = p.enroll();
  advance(30 * min - 1);
  const proof = p.proof(idle);
  advance(1);
  assert.deepEqual(a.verify(origin, proof), denied);
  const id = p.enroll();
  const start = a.list()[0].issuedAt;
  for (let i = 1; i < 72; i++) {
    advance(20 * min);
    assert.equal(a.verify(origin, p.proof(id)).status, 200);
    assert.equal(a.list()[0].lastUsedAt, start + i * 20 * min);
  }
  assert.equal(a.list()[0].expiresAt, start + 24 * 60 * min);
  advance(20 * min);
  assert.deepEqual(a.list(), []);
});

test('mobile auth: lock/unlock invalida aprovação, código, desafios e respostas em trânsito', () => {
  const { a } = setup();
  const p = phone(a), id = p.enroll();
  const result = a.verify(origin, p.proof(id));
  const old = p.proof(id);
  const pending = phone(a).pair().body.deviceId;
  a.setLocked(true);
  assert.equal(a.openPair(), null);
  assert.equal(a.approval(), null);
  assert.deepEqual(a.verify(origin, old), denied);
  const locked = a.verify(origin, p.proof(id));
  assert.equal(locked.locked, true);
  assert.ok(locked.current());
  const during = p.proof(id);
  a.setLocked(false);
  assert.equal(locked.current(), false);
  assert.equal(result.current(), false);
  assert.equal(a.decide(pending, true), false);
  assert.deepEqual(a.verify(origin, during), denied);
  const code = a.openPair().code;
  a.setLocked(true);
  a.setLocked(false);
  assert.deepEqual(p.pair(code), denied);
});

test('mobile auth: parada/troca de senha/revogação total e falhas de relógio fecham acesso', () => {
  for (const action of ['disable', 'passwordChanged', 'revokeAll', 'wall', 'mono']) {
    const { a, advance } = setup();
    const p = phone(a), id = p.enroll();
    const result = a.verify(origin, p.proof(id));
    const proof = p.proof(id);
    if (action === 'wall') advance(-1, 1);
    else if (action === 'mono') advance(1, -1);
    else a[action]();
    assert.equal(result.current(), false);
    assert.deepEqual(a.verify(origin, proof), denied);
    assert.deepEqual(a.list(), []);
    assert.equal(!!a.openPair(), action === 'revokeAll');
  }
});

test('mobile auth: TTL vence também com relógio civil ou monotônico parado', () => {
  for (const delta of [[0, 30_000], [30_000, 0]]) {
    const { a, advance } = setup();
    const p = phone(a), id = p.enroll();
    const proof = p.proof(id);
    advance(...delta);
    assert.deepEqual(a.verify(origin, proof), denied);
  }
});

test('mobile auth: só SPKI P-256 e assinatura P1363 válida; recusa também consome o desafio', () => {
  const { a } = setup();
  const keys = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const der = keys.publicKey.export({ format: 'der', type: 'spki' });
  const wrongParams = Buffer.from(der);
  wrongParams[22] ^= 1;
  const { code } = a.openPair();
  assert.equal(a.pair(origin, { code, publicKey: b64(wrongParams) }).status, 400);
  const { deviceId } = a.pair(origin, { code, publicKey: b64(der) }).body;
  assert.ok(a.decide(deviceId, true));
  const order = Buffer.from('ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551', 'hex');
  for (const invalid of [Buffer.alloc(63), Buffer.alloc(65), Buffer.alloc(64),
    Buffer.concat([order, order]), null]) {
    const { nonce } = challenge(a, deviceId).body;
    const msg = message(deviceId, nonce);
    const bytes = invalid ?? crypto.sign('sha256', msg, keys.privateKey);
    const verify = sig => a.verify(origin, { deviceId, nonce, signature: b64(sig) });
    assert.equal(verify(bytes).status, bytes.length === 64 ? 401 : 400);
    assert.deepEqual(verify(crypto.sign('sha256', msg, { key: keys.privateKey, dsaEncoding: 'ieee-p1363' })), denied);
  }
});

test('mobile auth: pedidos sem aprovação não acumulam aparelho nem substituem pendência', () => {
  const { a, devices } = setup();
  const p = phone(a);
  const { code } = a.openPair();
  const { deviceId } = p.pair(code).body;
  for (let i = 0; i < 512; i++) {
    const id = Buffer.alloc(16);
    id.writeUInt32BE(i);
    assert.equal(challenge(a, b64(id)).status, 200);
    assert.deepEqual(p.pair(code), denied);
  }
  assert.equal(devices.size, 0);
  assert.equal(a.approval().deviceId, deviceId);
  assert.ok(a.decide(deviceId, true));
  assert.equal(devices.get(deviceId).nonces.size, 0);
});
