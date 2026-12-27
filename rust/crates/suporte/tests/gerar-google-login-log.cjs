// Gera fixtures/google_login_log.json rodando src/google-login-log.js com eventos inventados.
'use strict';
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { sorteio, gravar } = require('./gerar-comum.cjs');
const { createGoogleLoginLog } = require('../../../../src/google-login-log');
const r = sorteio(400);
const URLS = ['https://accounts.google.com/signin?x=SEGREDO', 'https://accounts.google.com', 'https://ACCOUNTS.google.com:443/x', 'https://u:SEGREDO@accounts.google.com/', 'http://accounts.google.com/',
  'https://accounts.google.com:8443/', 'https://accounts.google.com.evil.example/', 'https://google.com/', 'https://evil.example/https://accounts.google.com', 'lixo', '', ' https://accounts.google.com/ ',
  'https:\\\\accounts.google.com\\x', 'https://accounts.google.com./', 'javascript:alert(1)', 'https://accounts%2Egoogle.com/', 'https://accounts.google.com%00/'];
const TITULOS = ['Error 400 (Bad Request)', 'erro 400', 'ERROR400', 'x error \u00a0\t400', 'error 4000', 'Error: 400', 'errorerror 400', 'Terror 400', '', 'error 40', 'Entrar SEGREDO', 'error\u0085400', 'error\ufeff400'];
const roteiros = [];
for (let n = 0; n < 60; n++) {
  let agora = 5e5, sai = [];
  const watch = createGoogleLoginLog({ warn: (o, t) => sai.push(['warn', o, t]) }, () => agora);
  const paginas = [], passos = [];
  for (let i = 0; i < 40; i++) {
    agora += r.um([0, 1000, 300000, 599999, 600000, -100000]);
    const op = paginas.length && !r.chance(0.12) ? r.um(['nav', 'titulo']) : 'abrir';
    if (op === 'abrir') { const id = r.inteiro(0, 3), wc = new EventEmitter(); wc.getURL = () => wc.url; watch(id, wc); paginas.push(wc); passos.push({ op, id }); continue; }
    const p = r.inteiro(0, paginas.length - 1), wc = paginas[p], url = r.chance(0.6) ? URLS[0] : r.um(URLS);
    const passo = { op, p, url, agora };
    if (op === 'nav') { passo.status = r.um([400, 400, 200, 404, 0]); wc.emit('did-navigate', {}, url, passo.status); }
    else { passo.titulo = r.um(TITULOS); wc.url = url; wc.emit('page-title-updated', {}, passo.titulo); }
    passo.sai = sai; sai = []; passos.push(passo);
  }
  roteiros.push(passos);
}
gravar(path.join(__dirname, 'fixtures'), 'google_login_log', { roteiros });
