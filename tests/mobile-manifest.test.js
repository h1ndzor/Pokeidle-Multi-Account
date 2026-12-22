'use strict';
// O manifesto da PWA só pode apontar para caminhos que o mobile-server real
// serve (lista fechada). Sobe o servidor com dependências falsas, resolve cada
// caminho do manifesto e confere status, tipo e conteúdo.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createMobileServer } = require('../src/mobile-server');
const { createMobileAudit } = require('../src/mobile-audit');
const { createMobileAuth } = require('../src/mobile-auth');

const DIR = path.join(__dirname, '..', 'src', 'mobile-web');
const host = 'pc.example:8443';
const origin = 'https://' + host;

async function subir(t) {
  const logs = [];
  const log = (...args) => logs.push(args);
  const audit = createMobileAudit({ appLog: { info: log, warn: log } });
  const gate = { locked: false, generation: 0 };
  let time = 0;
  const now = () => time;
  const auth = createMobileAuth({ origin, now, monotonic: now, audit });
  const server = createMobileServer({
    origin, audit, auth, monotonic: now,
    state: () => gate,
    snapshot: () => ({ locked: false, asOf: 0, accounts: [], events: [] })
  });
  t.after(() => server.close());
  const port = await server.start();
  function get(pathname) {
    return new Promise((resolve, reject) => {
      const req = http.request({
        host: '127.0.0.1', port, path: pathname, method: 'GET', agent: false,
        headers: { Host: host }
      }, res => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', chunk => { text += chunk; });
        res.on('error', reject);
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
      });
      req.on('error', reject);
      req.end();
    });
  }
  return { get, logs };
}

test('manifesto: todo caminho citado é servido pelo mobile-server real', async t => {
  const { get } = await subir(t);
  const bruto = fs.readFileSync(path.join(DIR, 'manifest.webmanifest'), 'utf8');
  const manifest = JSON.parse(bruto);
  const base = origin + '/manifest.webmanifest';
  const resolver = valor => new URL(valor, base);

  // start_url, scope e id apontam para a raiz (o servidor só serve o documento em "/").
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.id, './');
  assert.equal(resolver(manifest.start_url).pathname, '/');
  assert.equal(resolver(manifest.scope).pathname, '/');
  assert.equal(resolver(manifest.id).pathname, '/');

  // start_url devolve o HTML da PWA.
  const inicio = await get(resolver(manifest.start_url).pathname);
  assert.equal(inicio.status, 200);
  assert.equal(inicio.headers['content-type'], 'text/html; charset=utf-8');
  assert.equal(inicio.text.startsWith('<!doctype html>'), true);
  assert.equal(inicio.text.includes('<title>PokeIdle Multi'), true);
  assert.equal(inicio.text.includes('app.js'), true);

  // scope e id também respondem 200 (apontam para o mesmo documento).
  for (const chave of ['scope', 'id']) {
    const resposta = await get(resolver(manifest[chave]).pathname);
    assert.equal(resposta.status, 200, chave + ' servido');
    assert.equal(resposta.headers['content-type'], 'text/html; charset=utf-8', chave + ' devolve HTML');
  }

  // Cada ícone listado no manifesto é servido com o tipo declarado.
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length > 0);
  for (const icone of manifest.icons) {
    const caminho = resolver(icone.src).pathname;
    const resposta = await get(caminho);
    assert.equal(resposta.status, 200, icone.src + ' servido');
    assert.equal(resposta.headers['content-type'], icone.type, icone.src + ' com o tipo do manifesto');
    assert.ok(resposta.text.length > 0, icone.src + ' tem conteúdo');
  }

  // Nenhum caminho citado depende de /index.html (rota que o servidor nega).
  const citados = [manifest.start_url, manifest.scope, manifest.id, ...manifest.icons.map(i => i.src)];
  for (const valor of citados) {
    assert.notEqual(resolver(valor).pathname, '/index.html', valor + ' não usa /index.html');
  }
});
