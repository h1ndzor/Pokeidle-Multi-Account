'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { intentOp, confirmOp } = require('./mobile-actions');

const MAX_BODY = 4096;
const MINUTE = 60_000;
const JSON_TYPE = 'application/json';
const HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; manifest-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
  Connection: 'close'
};
// Erros anteriores a ServerResponse também recebem todas as políticas fixas.
const BAD_REQUEST = ['HTTP/1.1 400 Bad Request',
  ...Object.entries(HEADERS).map(([name, value]) => name + ': ' + value),
  'Content-Length: 0', '', ''].join('\r\n');
const FILES = [
  ['index.html', 'text/html; charset=utf-8'],
  ['app.js', 'text/javascript; charset=utf-8'],
  ['styles.css', 'text/css; charset=utf-8'],
  ['manifest.webmanifest', 'application/manifest+json'],
  ['icon.svg', 'image/svg+xml'],
  ['icon-192.png', 'image/png'],
  ['icon-512.png', 'image/png']
];
const ACTION = '/api/v1/action', ACTION_CONFIRM = '/api/v1/action/confirm';
const API = new Set(['/api/v1/pair', '/api/v1/challenge', '/api/v1/snapshot', ACTION, ACTION_CONFIRM]);

// Todos os campos v1 são strings sem ":" (inclusive os nomes). Contar os
// separadores antes de JSON.parse descartar chaves repetidas, mesmo escapadas.
function parse(buffer) {
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buffer);
  const body = JSON.parse(text);
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).length !== text.split(':').length - 1 ||
      !Object.values(body).every(v => typeof v === 'string')) return null;
  return body;
}

function createMobileServer({
  origin, auth, state, snapshot, audit, actions = null, monotonic = () => performance.now(),
  assetsDir = path.join(__dirname, 'mobile-web'),
  listen = server => server.listen(0, '127.0.0.1')
}) {
  if (![state, snapshot, audit?.record, audit?.flush, auth?.disable, auth?.invalidatePending,
        auth?.setLocked, auth?.list, auth?.pair, auth?.challenge, auth?.verify, monotonic]
      .every(fn => typeof fn === 'function') ||
      (actions !== null && !(typeof actions?.intent === 'function' && typeof actions?.confirm === 'function')))
    throw new TypeError('Dependência móvel inválida');
  const url = new URL(origin);
  if (url.protocol !== 'https:' || url.origin !== origin || !url.host || url.port === '0')
    throw new TypeError('Origem móvel inválida');
  const assets = new Map(FILES.map(([name, type]) => [
    name === 'index.html' ? '/' : '/' + name,
    { type, bytes: fs.readFileSync(path.join(assetsDir, name)) }
  ]));
  // A PWA anterior não referencia o cliente. Quando referenciado no pacote,
  // exigir o arquivo na inicialização; jamais resolver o caminho a partir do GET.
  if (assets.get('/').bytes.includes('client.js')) {
    assets.set('/client.js', { type: 'text/javascript; charset=utf-8',
      bytes: fs.readFileSync(path.join(assetsDir, 'client.js')) });
  }
  const server = http.createServer({
    maxHeaderSize: 8192, headersTimeout: 5000, requestTimeout: 10000,
    requireHostHeader: false
  });
  server.maxConnections = 16;
  server.maxHeadersCount = 0; // não truncar duplicatas; orçamento em bytes
  const connections = new Map();
  let current, started = false, closed = false, timer, closing;
  let posts = [], last = 0;

  // O controller chama sync() em CADA transição, inclusive sem tráfego.
  // Reamostrar também nas fronteiras do pedido para não depender só do aviso.
  function sync() {
    if (closed) return null;
    try {
      const { locked, generation } = state();
      if (typeof locked !== 'boolean' || !Number.isSafeInteger(generation) ||
          generation < 0 || (current && generation < current.generation)) throw new Error();
      if (!current || current.locked !== locked || current.generation !== generation) {
        if (current?.locked === locked) auth.invalidatePending();
        auth.setLocked(locked);
        current = { locked, generation };
        for (const socket of connections.keys()) socket.destroy();
      }
      return current;
    } catch {
      close();
      return null;
    }
  }

  function admit() {
    const now = monotonic();
    if (!Number.isFinite(now) || now < last) {
      close();
      return false;
    }
    last = now;
    posts = posts.filter(t => now - t < MINUTE);
    if (posts.length >= 120) return false;
    posts.push(now);
    return true;
  }

  // Um pedido por conexão. O temporizador absoluto também cobre o provedor
  // assíncrono e não é renovado por gotejamento de bytes.
  server.on('connection', socket => {
    const epoch = sync();
    if (!epoch) return socket.destroy();
    const abort = () => socket.destroy();
    const entry = { epoch, header: setTimeout(abort, 5000), deadline: setTimeout(abort, 10000) };
    connections.set(socket, entry);
    socket.once('close', () => {
      clearTimeout(entry.header);
      clearTimeout(entry.deadline);
      connections.delete(socket);
    });
  });

  function handle(req, res) {
    const socket = req.socket;
    const entry = connections.get(socket);
    if (!entry || entry.used) return socket.destroy();
    entry.used = true;
    clearTimeout(entry.header);
    req.on('error', () => socket.destroy());
    res.on('error', () => socket.destroy());
    const live = () => !socket.destroyed && !res.writableEnded && sync() === entry.epoch;
    function send(status, bytes, type = JSON_TYPE, grant, effect = false) {
      if (!live()) {
        if (effect) socket.destroy();
        return;
      }
      if (grant && (!grant.current() || grant.locked !== entry.epoch.locked)) {
        // Quando já houve efeito (pedido criado ou ação aplicada), não mandar
        // recusa ao aparelho vencido: encerrar sem resposta deixa o desfecho
        // indeterminado, sem novo "refused" e sem reenvio de dados.
        if (effect) {
          socket.destroy();
          return;
        }
        return deny(401);
      }
      res.statusCode = status;
      for (const [name, value] of Object.entries(HEADERS)) res.setHeader(name, value);
      res.setHeader('Content-Type', type);
      if (!live()) {
        if (effect) socket.destroy();
        return;
      }
      res.end(bytes);
      return true;
    }
    function deny(status) {
      if (!live()) return;
      audit.record('refused');
      send(status, '{"error":"denied"}');
    }

    async function dispatch(buffer) {
      try {
        if (!live()) return;
        if (req.rawTrailers.length) return deny(400);
        const body = parse(buffer);
        if (!body) return deny(400);
        if (req.url === ACTION || req.url === ACTION_CONFIRM) {
          if (!actions) return deny(403);
          const proof = { deviceId: body.deviceId, nonce: body.nonce, signature: body.signature };
          const keys = req.url === ACTION
            ? ['deviceId', 'nonce', 'signature', 'action', 'account']
            : ['deviceId', 'nonce', 'signature', 'id'];
          if (Object.keys(body).length !== keys.length || !keys.every(k => Object.hasOwn(body, k)))
            return deny(400);
          const account = req.url === ACTION && /^[0-3]$/.test(body.account) ? Number(body.account) : -1;
          const expected = req.url === ACTION ? intentOp(body.action, account) : confirmOp(body.id);
          if (!expected) return deny(403);
          const grant = auth.verify(origin, proof);
          if (grant.status !== 200) return deny(grant.status);
          if (grant.op !== expected || grant.locked !== entry.epoch.locked || !grant.current())
            return deny(401);
          const result = req.url === ACTION
            ? actions.intent({ action: body.action, account, deviceId: body.deviceId })
            : actions.confirm({ id: body.id, deviceId: body.deviceId });
          if (!result?.ok) return deny(result?.status ?? 403);
          return send(result.status, JSON.stringify(result.body), JSON_TYPE, grant, result.effect === true);
        }
        if (req.url !== '/api/v1/snapshot') {
          const pair = req.url === '/api/v1/pair';
          const result = pair ? auth.pair(origin, body) : auth.challenge(origin, body);
          if (result.status !== (pair ? 202 : 200)) return deny(result.status);
          const { deviceId, nonce, expiresIn } = result.body;
          return send(result.status, JSON.stringify(pair ? { deviceId } : { nonce, expiresIn }));
        }
        // mobile-auth cobra os 24/min (desafios + provas) antes de crypto.verify.
        const grant = auth.verify(origin, body);
        if (grant.status !== 200) return deny(grant.status);
        // A leitura exige a operação de leitura: prova de ação não abre o snapshot.
        if (grant.op !== 'snapshot') return deny(401);
        if (grant.locked !== entry.epoch.locked || !grant.current()) return deny(401);
        let dto = { locked: true };
        if (!grant.locked) {
          dto = await snapshot();
          if (!live()) return;
          if (!grant.current() || dto?.locked !== false || !Number.isSafeInteger(dto.asOf) ||
              !Array.isArray(dto.accounts) || !Array.isArray(dto.events)) return deny(401);
          // A projeção dos itens é responsabilidade exclusiva de buildMobileSnapshot.
          dto = { locked: false, asOf: dto.asOf, accounts: dto.accounts, events: dto.events };
        }
        if (send(200, JSON.stringify(dto), JSON_TYPE, grant)) audit.record('access', body.deviceId);
      } catch {
        deny(400);
      }
    }

    try {
      if (!live()) return;
      const h = req.headersDistinct;
      if (req.method === 'POST' && !admit()) return deny(429);
      if (h.host?.length !== 1 || h.host[0] !== url.host) return deny(421);
      if ((h.origin && (h.origin.length !== 1 || h.origin[0] !== origin)) ||
          (req.method === 'POST' && !h.origin) ||
          (h['sec-fetch-site'] && (h['sec-fetch-site'].length !== 1 ||
            !['same-origin', 'same-site', 'none'].includes(h['sec-fetch-site'][0]))))
        return deny(403);
      if (!/^\/[a-zA-Z0-9./_-]*$/.test(req.url) || req.url.includes('//') ||
          req.url.includes('..') || req.url.split('/').includes('.')) return deny(400);
      if (h.expect || h.upgrade || h.trailer) return deny(400);
      const asset = assets.get(req.url);
      if (!asset && !API.has(req.url)) return deny(404);
      if (asset) {
        if (req.method !== 'GET') return deny(405);
        if (h['transfer-encoding'] || Number(req.headers['content-length'] ?? 0)) return deny(400);
        return send(200, asset.bytes, asset.type);
      }
      if (req.method !== 'POST') return deny(405);
      if (h['content-type']?.length !== 1 || h['content-type'][0] !== JSON_TYPE ||
          h['content-encoding'] || (h['transfer-encoding'] && req.headers['transfer-encoding'] !== 'chunked'))
        return deny(415);
      if (Number(req.headers['content-length']) > MAX_BODY) return deny(413);
      let size = 0;
      const chunks = [];
      req.on('data', chunk => {
        if (!live()) return;
        size += chunk.length;
        if (size > MAX_BODY) return deny(413);
        chunks.push(chunk);
      });
      req.on('end', () => {
        if (live()) void dispatch(Buffer.concat(chunks));
      });
    } catch {
      deny(400);
    }
  }
  server.on('request', handle);
  server.on('checkContinue', handle);
  server.on('checkExpectation', handle);
  server.on('clientError', (_, socket) => {
    audit.record('refused');
    const entry = connections.get(socket);
    if (!entry || entry.used || !socket.writable || socket.writableEnded) return socket.destroy();
    entry.used = true;
    socket.end(BAD_REQUEST);
  });

  function start() {
    return new Promise((resolve, reject) => {
      const fail = () => {
        close();
        reject(new Error('Servidor móvel indisponível'));
      };
      if (started || closed) return reject(new Error('Servidor móvel indisponível'));
      started = true;
      if (!sync()) return fail();
      server.once('error', fail);
      server.once('close', fail);
      server.once('listening', () => {
        if (closed) {
          server.close();
          return fail();
        }
        server.off('close', fail);
        server.off('error', fail);
        server.on('error', close);
        audit.record('on');
        timer = setInterval(() => {
          if (sync()) {
            auth.list(); // expira pares mesmo sem pedidos
            audit.flush();
          }
        }, MINUTE);
        resolve(server.address().port);
      });
      try { listen(server); } catch { fail(); }
    });
  }

  function close() {
    if (!closed) {
      closed = true;
      clearInterval(timer);
      try { actions?.cancel?.(); } catch { /* fechar não pode falhar pelo pedido */ }
      auth.disable();
      if (timer) audit.record('off');
      closing = new Promise(resolve => server.close(() => resolve()));
      server.closeAllConnections();
      for (const socket of connections.keys()) socket.destroy();
    }
    return closing;
  }
  return { start, sync, close };
}

module.exports = { createMobileServer };
