'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const net = require('node:net');
const http = require('node:http');
const { once } = require('node:events');
const { createMobileServer } = require('../src/mobile-server');
const { createMobileAudit } = require('../src/mobile-audit');
const { createMobileAuth } = require('../src/mobile-auth');

const host = 'pc.example:8443';
const origin = 'https://' + host;
const secret = 'CANARIO-NAO-VAZAR';
const local = '127.0.0.1';
const empty = require('./fixtures/mobile/empty.json');
const challenge = '/api/v1/challenge';
const read = '/api/v1/snapshot';
const pair = '/api/v1/pair';
const headers = { Host: host, Origin: origin, 'Content-Type': 'application/json' };
const denied = '{"error":"denied"}';

async function setup(t, overrides = {}) {
  const logs = [];
  const log = (...args) => logs.push(args);
  const audit = createMobileAudit({ appLog: { info: log, warn: log } });
  const gate = { locked: false, generation: 0 };
  let time = 0;
  const now = () => time;
  const auth = createMobileAuth({ origin, now, monotonic: now, audit });
  const server = createMobileServer({
    origin, audit, auth, monotonic: now, state: () => gate, snapshot: () => empty, ...overrides
  });
  t.after(async () => {
    await server.close();
    assert.ok(logs.every(([source]) => source === 'celular'));
    assert.ok(!JSON.stringify(logs).includes(secret));
  });
  const port = await server.start();
  function call(path, body, extra = {}, method = body === undefined ? 'GET' : 'POST') {
    return new Promise((resolve, reject) => {
      const req = http.request({
        host: local, port, path, method, agent: false, headers: { ...headers, ...extra }
      }, res => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', chunk => { text += chunk; });
        res.on('error', reject);
        res.on('end', () => resolve({ status: res.statusCode, text, headers: res.headers }));
      });
      req.on('error', reject);
      if (Array.isArray(body)) {
        for (const chunk of body) req.write(chunk);
        req.end();
      } else req.end(typeof body === 'string' ? body : JSON.stringify(body));
    });
  }
  function raw(request) {
    return new Promise((resolve, reject) => {
      const socket = net.connect(port, local, () => socket.write(request));
      let text = '';
      socket.on('data', bytes => { text += bytes; });
      socket.on('error', reject);
      socket.on('close', () => resolve(text));
    });
  }
  return { server, port, call, raw, gate, auth, logs, audit, advance: ms => { time += ms; } };
}

async function phone({ auth, call, logs }, approve = true) {
  const keys = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const publicKey = keys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url');
  const { code } = auth.openPair();
  const result = await call(pair, { code, publicKey });
  assert.equal(result.status, 202);
  const { deviceId } = JSON.parse(result.text);
  assert.deepEqual(JSON.parse(result.text), { deviceId });
  assert.equal(auth.decide(deviceId, approve), approve);
  const request = { deviceId, op: 'snapshot' };
  async function proof() {
    const response = await call(challenge, request);
    assert.equal(response.status, 200);
    const { nonce, expiresIn } = JSON.parse(response.text);
    assert.equal(expiresIn, 30);
    const message = ['pokeidle-mobile-v1', origin, deviceId, 'snapshot', nonce].join('\n');
    const signature = crypto.sign('sha256', Buffer.from(message),
      { key: keys.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
    return { deviceId, nonce, signature };
  }
  function checkLogs() {
    for (const value of [deviceId, publicKey, code, host, local])
      assert.ok(!JSON.stringify(logs).includes(value));
  }
  return { deviceId, request, proof, checkLogs };
}

async function error(response, status) {
  const result = await response;
  assert.equal(result.status, status);
  assert.equal(result.text, denied);
}

test('móvel: assets da lista fechada, MIME e políticas exatas', async t => {
  const { call } = await setup(t);
  for (const [file, type] of Object.entries({
    '/': 'text/html; charset=utf-8', '/app.js': 'text/javascript; charset=utf-8',
    '/styles.css': 'text/css; charset=utf-8', '/manifest.webmanifest': 'application/manifest+json',
    '/icon.svg': 'image/svg+xml', '/icon-192.png': 'image/png', '/icon-512.png': 'image/png'
  })) {
    const { headers: h, status, text } = await call(file);
    assert.equal(status, 200);
    assert.ok(text.length);
    assert.equal(h['content-type'], type);
    assert.equal(h['content-security-policy'], "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; manifest-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    assert.equal(h['referrer-policy'], 'no-referrer');
    assert.equal(h['cache-control'], 'no-store');
    assert.equal(h['x-content-type-options'], 'nosniff');
    assert.ok(!Object.keys(h).some(k => /^(set-cookie|location|access-control-)/.test(k)));
  }
  for (const path of ['/index.html', '/src/', '/api/v1/status', '/api/v1/unlock', '/api/v1/pair/status'])
    await error(call(path), 404);
  await error(call(read), 405);
  await error(call('/', {}), 405);
  await error(call(read, undefined, {}, 'OPTIONS'), 405);
});

test('móvel: Host e Origin únicos, porta exata, sem confiar em proxy', async t => {
  const { call, raw } = await setup(t);
  for (const h of ['pc.example', 'PC.example:8443', local])
    await error(call(pair, {}, { Host: h, 'X-Forwarded-Host': host }), 421);
  for (const value of ['null', 'https://pc.example', 'http://' + host, origin + '/', secret])
    await error(call(pair, {}, { Origin: value }), 403);
  await error(call(read, {}, { 'Sec-Fetch-Site': 'cross-site' }), 403);
  for (const [lines, status] of [
    ['', 421], ['Host: ' + host, 403], ['Host: ' + host + '\r\nHost: ' + host, 421],
    ['Host: ' + host + '\r\nOrigin: ' + origin + '\r\nOrigin: ' + origin, 403]
  ]) {
    const reply = await raw('POST ' + pair + ' HTTP/1.1\r\nContent-Length: 0\r\n' + lines + '\r\n\r\n');
    assert.ok(reply.startsWith('HTTP/1.1 ' + status), reply);
  }
});

test('móvel: alvo canônico, cabeçalho e JSON estritos', async t => {
  const { call, raw } = await setup(t);
  for (const path of [origin + '/', '/..', '//', '/./app.js', '/a%2Fb', '/?'+secret, '/#x'])
    await error(call(path), 400);
  for (const value of ['text/plain', 'application/json; charset=utf-8', 'application/jsonx'])
    await error(call(pair, {}, { 'Content-Type': value }), 415);
  await error(call(pair, {}, { 'Content-Encoding': 'gzip' }), 415);
  const request = { deviceId: Buffer.alloc(16).toString('base64url'), op: 'snapshot' };
  const valid = JSON.stringify(request);
  await error(call(challenge, '{"\\u006fp":"bad",' + valid.slice(1)), 400);
  await error(call(challenge, secret), 400);
  const result = await call(challenge, [valid.slice(0, 3), valid.slice(3).padEnd(4093)]);
  assert.equal(result.status, 200);
  await error(call(challenge, [valid, ' '.repeat(4097 - valid.length)]), 413);
  await error(call(challenge, 'x'.repeat(4097)), 413);
  const overflow = await raw('GET / HTTP/1.1\r\nHost: ' + host + '\r\nX: ' + secret.repeat(600) + '\r\n\r\n');
  assert.match(overflow, /^HTTP\/1.1 400 /);
  assert.ok(!overflow.includes(secret));
});

test('móvel: autenticação real, lock invalida desafio e par; somente prova nova vê lock', async t => {
  let calls = 0;
  const ctx = await setup(t, { snapshot: () => { calls++; return empty; } });
  const { call, auth, server, gate } = ctx;
  const p = await phone(ctx);
  assert.deepEqual(JSON.parse((await call(read, await p.proof())).text), empty);
  const old = await p.proof();
  auth.openPair();
  gate.locked = true;
  gate.generation++;
  server.sync();
  assert.equal(auth.openPair(), null);
  await error(call(read, old), 401);
  const proof = await p.proof();
  assert.equal((await call(read, proof)).text, '{"locked":true}');
  await error(call(read, proof), 401);
  assert.equal(calls, 1);
  gate.locked = false;
  gate.generation++;
  server.sync();
  assert.equal((await call(read, await p.proof())).status, 200);
  await server.close();
  p.checkLogs();
});

for (const action of ['lock', 'lock→unlock', 'revogar', 'expirar', 'close']) {
  test('móvel: resposta em voo interrompida por ' + action, async t => {
    const entered = Promise.withResolvers(), pending = Promise.withResolvers();
    const ctx = await setup(t, { snapshot: () => { entered.resolve(); return pending.promise; } });
    const { call, gate, server, auth, advance } = ctx;
    const p = await phone(ctx);
    const reply = call(read, await p.proof()).catch(e => e.code);
    await entered.promise;
    if (action === 'lock') {
      gate.locked = true;
      gate.generation++;
      server.sync();
    } else if (action === 'lock→unlock') gate.generation += 2; // sem aviso intermediário
    else if (action === 'revogar') auth.revoke(p.deviceId);
    else if (action === 'expirar') advance(30 * 60_000);
    else await server.close();
    if (action === 'lock' || action === 'close') assert.equal(await reply, 'ECONNRESET');
    pending.resolve({ ...empty, events: [secret] });
    if (action === 'revogar' || action === 'expirar') await error(reply, 401);
    else assert.equal(await reply, 'ECONNRESET');
  });
}

test('móvel: cota móvel global inclui inválidos; recusa agregada', async t => {
  const { call, advance, audit, logs } = await setup(t);
  for (let i = 0; i < 120; i++) await error(call(pair, secret), 400);
  advance(59_999);
  await error(call(challenge, {}), 429);
  assert.equal(logs.length, 1);
  audit.flush();
  assert.deepEqual(logs[1], ['celular', 'Recusas no período: 121']);
  advance(1);
  await error(call(challenge, {}), 400);
});

test('móvel: 24/min por aparelho; desafio descartável sem denunciar saturação', async t => {
  const ctx = await setup(t);
  const p = await phone(ctx);
  for (let i = 0; i < 12; i++) assert.equal((await ctx.call(read, await p.proof())).status, 200);
  await error(ctx.call(read, await p.proof()), 401);
  ctx.advance(60_000);
  assert.equal((await ctx.call(read, await p.proof())).status, 200);
});

test('móvel: auditoria por ordinal sem canários ou exceções', async t => {
  let n = 0;
  const ctx = await setup(t, { snapshot() { if (++n === 3) throw Error(secret); return empty; } });
  const { call, auth, server, logs, audit, advance } = ctx;
  audit.record(secret, secret);
  auth.openPair();
  advance(90_000);
  await phone(ctx, false);
  const p = await phone(ctx);
  for (let i = 0; i < 2; i++) await call(read, await p.proof(), { 'Tailscale-User-Login': secret });
  await error(call(read, await p.proof()), 400);
  audit.flush();
  auth.revoke(p.deviceId);
  await phone(ctx);
  advance(30 * 60_000);
  auth.list();
  await server.close();
  p.checkLogs();
  assert.deepEqual(logs.map(([, message]) => message), [
    'Servidor ligado', 'Pareamento aberto', 'Pareamento expirado', 'Pareamento aberto',
    'Pareamento negado', 'Pareamento aberto', 'Pareamento aprovado · aparelho 1',
    'Primeiro acesso · aparelho 1', 'Acessos no período · aparelho 1: 2',
    'Recusas no período: 1', 'Autorização revogada · aparelho 1',
    'Pareamento aberto', 'Pareamento aprovado · aparelho 2',
    'Autorização expirada · aparelho 2', 'Servidor desligado'
  ]);
});

test('móvel: porta ocupada falha sem fallback', async t => {
  const { port } = await setup(t);
  await assert.rejects(setup(t, { listen: s => s.listen(port, local) }), /^Error: Servidor móvel indisponível$/);
});

test('móvel: 16 conexões e close encerra inclusive cabeçalhos incompletos', async t => {
  const { port, server } = await setup(t);
  const clients = [];
  for (let i = 0; i < 16; i++) {
    const s = net.connect(port, local);
    await once(s, 'connect');
    clients.push(once(s, 'close'));
  }
  await once(net.connect(port, local), 'close');
  await server.close();
  await Promise.all(clients);
});

test('móvel: prazo absoluto de cabeçalho e corpo lentos', { timeout: 16_000 }, async t => {
  const { raw } = await setup(t);
  const start = Date.now();
  const elapsed = () => Date.now() - start;
  const [head, body] = await Promise.all([
    raw('GET / HTTP/1.1\r\nHost: ').then(elapsed),
    raw('POST ' + read + ' HTTP/1.1\r\nHost: ' + host + '\r\nOrigin: ' + origin +
      '\r\nContent-Type: application/json\r\nContent-Length: 10\r\n\r\n{').then(elapsed)
  ]);
  assert.ok(head >= 4800 && head < 8000, head);
  assert.ok(body >= 9800 && body < 14000, body);
});

test('móvel: revalida autorização após serializar e não transmite resposta revogada', async t => {
  let deviceId;
  const ctx = await setup(t, {
    snapshot: () => ({
      ...empty,
      events: [{ toJSON() { ctx.auth.revoke(deviceId); return secret; } }]
    })
  });
  const p = await phone(ctx);
  deviceId = p.deviceId;
  await error(ctx.call(read, await p.proof()), 401);
});

test('móvel: troca de geração durante o corpo cancela aprovação e desafio, mesmo já desbloqueado', async t => {
  const ctx = await setup(t);
  const p = await phone(ctx);
  const proof = await p.proof();
  const keys = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const publicKey = keys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url');
  const { code } = ctx.auth.openPair();
  assert.equal((await ctx.call(pair, { code, publicKey })).status, 202);
  assert.ok(ctx.auth.approval());
  const socket = net.connect(ctx.port, local);
  await once(socket, 'connect');
  const closed = new Promise(resolve => socket.once('close', resolve));
  socket.on('error', err => assert.equal(err.code, 'ECONNRESET'));
  socket.resume();
  socket.write('POST ' + read + ' HTTP/1.1\r\nHost: ' + host + '\r\nOrigin: ' + origin +
    '\r\nContent-Type: application/json\r\nContent-Length: 10\r\n\r\n{');
  assert.equal((await ctx.call('/')).status, 200);
  ctx.gate.generation += 2;
  ctx.server.sync();
  await closed;
  assert.equal(socket.bytesRead, 0);
  assert.equal(ctx.auth.approval(), null);
  await error(ctx.call(read, proof), 401);
});

test('móvel: estado inconsistente encerra sessão e não reabre listener', async t => {
  const ctx = await setup(t);
  await phone(ctx);
  ctx.gate.locked = undefined;
  assert.equal(ctx.server.sync(), null);
  await ctx.server.close();
  assert.deepEqual(ctx.auth.list(), []);
  await assert.rejects(ctx.server.start());
  await assert.rejects(ctx.call('/'), { code: 'ECONNREFUSED' });
});

test('móvel: PWA assinada exige e serve somente o cliente fixo adicional', async t => {
  const fs = require('node:fs'), path = require('node:path');
  const read = fs.readFileSync;
  const mock = t.mock.method(fs, 'readFileSync', (file, ...args) => {
    if (path.basename(file) === 'index.html') return Buffer.from('<script src="client.js"></script>');
    if (path.basename(file) === 'client.js') return Buffer.from('/* cliente */');
    return read(file, ...args);
  });
  const { call } = await setup(t);
  mock.mock.restore();
  const response = await call('/client.js');
  assert.equal(response.status, 200);
  assert.equal(response.text, '/* cliente */');
  assert.equal(response.headers['content-type'], 'text/javascript; charset=utf-8');
  await error(call('/client.js.map'), 404);
});

test('móvel: políticas também nas recusas HTTP e no erro do parser', async t => {
  const { call, raw } = await setup(t);
  const names = ['content-security-policy', 'cache-control', 'x-content-type-options', 'referrer-policy'];
  const base = (await call('/')).headers;
  for (const response of [await call('/', {}, { Origin: 'null' }), await call('/missing'), await call(read),
    await call(pair, 'x'.repeat(4097)), await call(challenge, {}, { 'Content-Type': 'Application/JSON' })]) {
    assert.ok(response.status >= 400);
    for (const name of names) assert.equal(response.headers[name], base[name]);
  }
  for (const fields of ['Content-Length: 0\r\nContent-Length: 0', 'Transfer-Encoding: chunked\r\nContent-Length: 0']) {
    const result = await raw('POST ' + pair + ' HTTP/1.1\r\nHost: ' + host + '\r\n' + fields + '\r\n\r\n');
    assert.match(result, /^HTTP\/1.1 400 /);
    for (const name of names) assert.ok(result.toLowerCase().split('\r\n').includes(name + ': ' + base[name]), name);
  }
});

test('móvel: somente origem e caminhos literais; campos de proxy não têm autoridade', async t => {
  const { call } = await setup(t);
  const proxy = { 'X-Forwarded-Host': host, 'X-Forwarded-Proto': 'https', 'X-Forwarded-Port': '8443' };
  for (const value of ['pc.example.:8443', 'user@' + host, 'xn--bcher-kva.example:8443', 'PC.example:8443', 'pc.example:08443']) {
    await error(call(pair, {}, { ...proxy, Host: value }), 421);
    await error(call(pair, {}, { ...proxy, Origin: 'https://' + value }), 403);
  }
  assert.equal((await call('/', undefined, { 'X-Forwarded-Host': 'ignored.invalid' })).status, 200);
  for (const path of ['/%2e%2e/app.js', '/%5capp.js', '/..;/app.js', '/app.js%00', '/%252e%252e/app.js'])
    await error(call(path), 400);
  await error(call('/app.js/'), 404);
  await error(call(read + '/', {}), 404);
  for (const method of ['PUT', 'DELETE', 'PATCH']) await error(call(read, {}, {}, method), 405);
});

test('móvel: JSON plano, sem campos especiais, cabeçalhos ambíguos ou chunks inválidos', async t => {
  const { call, raw } = await setup(t);
  const valid = JSON.stringify({ deviceId: Buffer.alloc(16).toString('base64url'), op: 'snapshot' });
  for (const extra of ['"__proto__":"x"', '"constructor":"x"', '"x":' + '['.repeat(1500) + '0' + ']'.repeat(1500)])
    await error(call(challenge, valid.slice(0, -1) + ',' + extra + '}'), 400);
  await error(call(challenge, valid, { 'Content-Type': ['application/json', 'application/json'] }), 415);
  await error(call(challenge, valid, { 'Sec-Fetch-Site': ['same-origin', 'same-site'] }), 403);
  const reply = await raw('POST ' + challenge + ' HTTP/1.1\r\nHost: ' + host + '\r\nOrigin: ' + origin +
    '\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\nZ\r\n');
  assert.ok(!reply || reply.startsWith('HTTP/1.1 400 '));
});

test('móvel: IDs distintos também consomem a mesma janela global', async t => {
  const { call } = await setup(t);
  for (let i = 0; i <= 120; i++) {
    const body = { deviceId: Buffer.alloc(16, i).toString('base64url'), op: 'snapshot' };
    assert.equal((await call(challenge, body)).status, i < 120 ? 200 : 429);
  }
});
