// Ponte local entre o script da Kick (no Firefox) e o app: um servidor HTTP só em 127.0.0.1, com chave.
// - GET  /s/<chave>/pokeidle-kick.user.js  -> o script (o Violentmonkey oferece instalar ao abrir esse endereço)
// - POST /kick/status (cabeçalho X-PokeIdle-Token) -> estado da aba; a resposta diz se troca de live ou recarrega
// Nada fica aberto para a rede: o servidor escuta só no próprio PC e confere o nome do host (contra DNS rebinding).
'use strict';
const http = require('node:http');
const crypto = require('node:crypto');

const MAX_BODY = 8 * 1024;
const SCRIPT_NAME = 'pokeidle-kick.user.js';

const sameToken = (a, b) => {
  const x = Buffer.from(String(a ?? '')), y = Buffer.from(String(b ?? ''));
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
};

// token(): chave atual. script(port): texto do script. onReport(body): resposta (objeto) ou erro.
function createKickBridge({ port, token, script, onReport, listen = (server, p, cb) => server.listen(p, '127.0.0.1', cb) }) {
  let server = null, error = '', actualPort = null;

  function send(res, status, body) {
    const text = JSON.stringify(body);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(text);
  }

  function handle(req, res) {
    const p = actualPort ?? port;
    const host = String(req.headers.host ?? '').toLowerCase();
    if (host !== `127.0.0.1:${p}` && host !== `localhost:${p}`) { send(res, 421, { error: 'host' }); return; }
    let url;
    try { url = new URL(req.url, `http://127.0.0.1:${p}`); } catch { send(res, 400, { error: 'url' }); return; }
    const parts = url.pathname.split('/');
    if (req.method === 'GET' && parts.length === 4 && parts[1] === 's' && parts[3] === SCRIPT_NAME) {
      if (!sameToken(parts[2], token())) { send(res, 403, { error: 'token' }); return; }
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(script(p));
      return;
    }
    if (url.pathname !== '/kick/status') { send(res, 404, { error: 'not found' }); return; }
    if (req.method !== 'POST') { send(res, 405, { error: 'method' }); return; }
    if (!sameToken(req.headers['x-pokeidle-token'], token())) { send(res, 403, { error: 'token' }); return; }
    if (!/^application\/json\b/i.test(String(req.headers['content-type'] ?? ''))) { send(res, 415, { error: 'json' }); return; }
    let size = 0, chunks = [], aborted = false;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_BODY) { aborted = true; send(res, 413, { error: 'grande demais' }); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (aborted) return;
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { send(res, 400, { error: 'json' }); return; }
      try { send(res, 200, onReport(body)); } catch (err) { send(res, 400, { error: String(err?.message ?? err).slice(0, 120) }); }
    });
  }

  return {
    start() {
      if (server) return Promise.resolve();
      return new Promise(resolve => {
        const s = http.createServer(handle);
        s.requestTimeout = 15000; s.headersTimeout = 10000;
        s.once('error', err => {
          error = err?.code === 'EADDRINUSE' ? `A porta ${port} já está em uso por outro programa.` : `Não deu para abrir a porta ${port} (${err?.code ?? err}).`;
          server = null; actualPort = null; resolve();
        });
        listen(s, port, () => { server = s; error = ''; actualPort = s.address()?.port ?? port; resolve(); });
      });
    },
    stop() {
      if (!server) return Promise.resolve();
      const s = server; server = null; actualPort = null;
      return new Promise(resolve => { s.close(() => resolve()); s.closeAllConnections?.(); });
    },
    status: () => ({ listening: Boolean(server), error, port: actualPort ?? port }),
    scriptUrl: () => `http://127.0.0.1:${actualPort ?? port}/s/${token()}/${SCRIPT_NAME}`
  };
}

module.exports = { createKickBridge, SCRIPT_NAME, MAX_BODY };
