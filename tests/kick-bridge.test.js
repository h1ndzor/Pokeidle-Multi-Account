const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const { createKickBridge, SCRIPT_NAME } = require('../src/kick-bridge');

const TOKEN = 'ab'.repeat(16);

function request(port, { method = 'GET', path = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    // agent: false: o caminho local não pode passar pelo agente global, que segue HTTP_PROXY
    // quando NODE_USE_ENV_PROXY=1 (Node 24) e responde no lugar da ponte (ex.: 407 em vez de 400).
    const req = http.request({ host: '127.0.0.1', port, method, path, agent: false, headers: { Host: `127.0.0.1:${port}`, ...headers } }, res => {
      let data = ''; res.on('data', c => { data += c; }); res.on('end', () => resolve({ status: res.statusCode, body: data, type: res.headers['content-type'] }));
    });
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

// Use a raw loopback connection so Node's HTTP client cannot reject the Host first.
function requestWithForeignHost(port) {
  return new Promise((resolve, reject) => {
    let response = '';
    const socket = net.createConnection({ host: '127.0.0.1', port }, () => {
      socket.write([
        'POST /kick/status HTTP/1.1',
        'Host: evil.example',
        'Content-Type: application/json',
        `X-PokeIdle-Token: ${TOKEN}`,
        'Content-Length: 2',
        'Connection: close',
        '',
        '{}',
      ].join('\r\n'));
    });
    socket.setEncoding('utf8');
    socket.setTimeout(5000, () => socket.destroy(new Error('Kick bridge response timed out')));
    socket.on('data', chunk => { response += chunk; });
    socket.on('end', () => resolve(response.split('\r\n', 1)[0]));
    socket.on('error', reject);
  });
}

async function start(onReport = body => ({ ok: true, got: body.slug })) {
  const bridge = createKickBridge({ port: 0, token: () => TOKEN, script: port => `// script ${port}`, onReport });
  await bridge.start();
  return { bridge, port: bridge.status().port };
}

test('serve o script só com a chave certa no endereço', async () => {
  const { bridge, port } = await start();
  try {
    const ok = await request(port, { path: `/s/${TOKEN}/${SCRIPT_NAME}` });
    assert.equal(ok.status, 200); assert.equal(ok.body, `// script ${port}`); assert.match(ok.type, /javascript/);
    assert.equal(bridge.scriptUrl(), `http://127.0.0.1:${port}/s/${TOKEN}/${SCRIPT_NAME}`);
    assert.equal((await request(port, { path: `/s/${'cd'.repeat(16)}/${SCRIPT_NAME}` })).status, 403);
    assert.equal((await request(port, { path: '/nada' })).status, 404);
  } finally { await bridge.stop(); }
});

test('relatório: exige chave, JSON e host local; responde o que o app decidiu', async () => {
  const { bridge, port } = await start();
  try {
    const json = { 'Content-Type': 'application/json', 'X-PokeIdle-Token': TOKEN };
    const ok = await request(port, { method: 'POST', path: '/kick/status', headers: json, body: JSON.stringify({ slug: 'canal' }) });
    assert.equal(ok.status, 200); assert.deepEqual(JSON.parse(ok.body), { ok: true, got: 'canal' });
    assert.equal((await request(port, { method: 'POST', path: '/kick/status', headers: { ...json, 'X-PokeIdle-Token': 'errada' }, body: '{}' })).status, 403);
    assert.equal((await request(port, { method: 'POST', path: '/kick/status', headers: { ...json, 'Content-Type': 'text/plain' }, body: '{}' })).status, 415);
    assert.equal((await request(port, { method: 'POST', path: '/kick/status', headers: json, body: '{quebrado' })).status, 400);
    assert.equal((await request(port, { method: 'GET', path: '/kick/status', headers: json })).status, 405);
    assert.match(await requestWithForeignHost(port), /^HTTP\/1\.1 421(?: |$)/, 'DNS rebinding');
    assert.equal((await request(port, { method: 'POST', path: '/kick/status', headers: json, body: JSON.stringify({ x: 'a'.repeat(9000) }) })).status, 413);
  } finally { await bridge.stop(); }
});

test('erro do app vira 400 com a mensagem; porta ocupada vira aviso', async () => {
  const { bridge, port } = await start(() => { throw new Error('Relatório inválido.'); });
  try {
    const r = await request(port, { method: 'POST', path: '/kick/status', headers: { 'Content-Type': 'application/json', 'X-PokeIdle-Token': TOKEN }, body: '[]' });
    assert.equal(r.status, 400); assert.deepEqual(JSON.parse(r.body), { error: 'Relatório inválido.' });
    const other = createKickBridge({ port, token: () => TOKEN, script: () => '', onReport: () => ({}) });
    await other.start();
    assert.equal(other.status().listening, false);
    assert.match(other.status().error, new RegExp(`porta ${port} já está em uso`));
  } finally { await bridge.stop(); }
  assert.equal(bridge.status().listening, false);
});
