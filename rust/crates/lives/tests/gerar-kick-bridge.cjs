// Gera fixtures/kick_bridge.json chamando o `handle` de src/kick-bridge.js sem abrir porta:
// o http.createServer é trocado por um que só guarda a função.
'use strict';
const http = require('node:http');
const { EventEmitter } = require('node:events');
let handle, servidor, falha = null;
http.createServer = f => { handle = f; servidor = new EventEmitter(); servidor.address = () => ({ port: PORTA }); return servidor; };
const { createKickBridge, SCRIPT_NAME, MAX_BODY } = require('../../../../src/kick-bridge');
const { copia, gravar } = require('./gerar-comum.cjs');

const PORTA = 38617, CHAVE = 'ab'.repeat(16);
const bytes = p => (Array.isArray(p) ? Buffer.from(p) : typeof p === 'number' ? Buffer.alloc(p, 32) : Buffer.from(p));

// Corpo: texto, lista de bytes ou número de espaços.
function pedir(p, chave = CHAVE) {
  const respostas = [];
  const req = new EventEmitter(), saida = {};
  Object.assign(req, { method: p.metodo, url: p.url, headers: copia({ host: p.host, 'x-pokeidle-token': p.chave, 'content-type': p.tipo }), destroy() { saida.derrubou = true; } });
  const res = { writeHead(status, cabecalhos) { respostas.push({ status, cabecalhos }); }, end(t) { respostas.at(-1).corpo = t; } };
  ponte = createKickBridge({ port: PORTA, token: () => chave, script: porta => 'script ' + porta, onReport: corpo => { if (falha !== null) throw falha; return { ok: true, corpo }; }, listen: (s, porta, cb) => cb() });
  void ponte.start();
  handle(req, res);
  if (!respostas.length) {
    saida.leu = true;
    for (const c of p.corpo ?? ['{}']) if (!saida.derrubou) req.emit('data', bytes(c));
    req.emit('end');
  }
  if (respostas.length !== 1) throw Error('respostas: ' + respostas.length);
  return { ...p, chaveAtual: chave, saida: { ...saida, ...respostas[0], corpo: respostas[0].status === 200 && respostas[0].cabecalhos['Content-Type'].startsWith('text') ? respostas[0].corpo : JSON.parse(respostas[0].corpo) } };
}
let ponte;
const bom = { metodo: 'POST', url: '/kick/status', host: `127.0.0.1:${PORTA}`, chave: CHAVE, tipo: 'application/json' };
const script = `/s/${CHAVE}/${SCRIPT_NAME}`;
const casos = [];
for (const host of [undefined, '', `127.0.0.1:${PORTA}`, `LOCALHOST:${PORTA}`, '127.0.0.1', 'localhost:80', `evil:${PORTA}`, `127.0.0.1:${PORTA} `, `[::1]:${PORTA}`, `127.0.0.1:0${PORTA}`]) casos.push({ ...bom, host });
const urls = ['/kick/status', '/kick/status/', '/kick/status?x=1', '/kick/status#a', '/kick/./status', '/x/../kick/status', '/kick/%2e/status', '/kick/%73tatus', '/KICK/status', '//evil/kick/status', 'http://evil/kick/status', 'http:kick/status', 'https:kick/status', 'foo:/kick/status', '*', '', '//', 'http://%/',
  '\\kick\\status', '/kick\\status', script, script + '?a', script + '/', '/s//' + SCRIPT_NAME, '/s/x/' + SCRIPT_NAME, `/x/${CHAVE}/${SCRIPT_NAME}`, `/s/${CHAVE}/outro.js`, `/s/${CHAVE.toUpperCase()}/${SCRIPT_NAME}`, `/s/%61${CHAVE.slice(1)}/${SCRIPT_NAME}`, `foo:x/s/${CHAVE}/${SCRIPT_NAME}`, `/a/..${script}`, '/'];
for (const url of urls) for (const metodo of ['GET', 'POST', 'HEAD', 'OPTIONS', 'get']) casos.push({ ...bom, url, metodo });
for (const chave of [undefined, '', CHAVE.slice(1), CHAVE + 'a', 'ab'.repeat(15) + 'ac', CHAVE.toUpperCase(), 'é'.repeat(16)]) casos.push({ ...bom, chave });
for (const tipo of [undefined, '', 'application/json; charset=utf-8', 'APPLICATION/JSON', 'application/jsonp', 'application/json-x', 'application/json_x', 'application/json1', 'application/jsoné', ' application/json', 'text/plain', 'application/jso', 'é'.repeat(9)]) casos.push({ ...bom, tipo });
const corpos = [[], [''], ['{}'], ['{"a"', ':1}'], [' [1,2] '], ['null'], ['"á😀"'], ['5'], ['1.000000000000000110'], ['{"a":1,"a":2}'], ['{a:1}'], ['{} x'], ['\ufeff{}'], ['nulo'], [MAX_BODY - 2, '{}'], [MAX_BODY - 1, '{}'], [MAX_BODY], [MAX_BODY + 1], [MAX_BODY, 1, 1, '{}'], [4000, 4000, '{"b":2}'],
  [[34, 255, 34]], [[34, 195], [169, 34]], [[34, 240, 159, 152, 34]], [[34, 237, 160, 128, 34]], ['"\\u00e9"'], ['"a\u0001"'], ['01'], ['-0'], ['[1,]'], ['"\\x"']];
for (const corpo of corpos) casos.push({ ...bom, corpo });
let saidas = casos.map(p => pedir(p));
// Chave atual vazia ou ausente nunca libera, nem com a mesma do outro lado.
for (const atual of ['', undefined, 'é']) for (const chave of [undefined, '', 'é']) for (const p of [{ ...bom, chave }, { ...bom, metodo: 'GET', url: `/s/${chave ?? ''}/${SCRIPT_NAME}` }]) saidas.push(pedir(p, atual));
const erros = [];
for (const m of ['Relatório inválido.', '', 'x'.repeat(200), 'é'.repeat(130)]) { falha = Error(m); erros.push({ m, saida: pedir(bom).saida }); }
falha = null;
(async () => {
  const portas = [];
  for (const code of ['EADDRINUSE', 'EACCES']) {
    const p = createKickBridge({ port: PORTA, token: () => CHAVE, script: () => '', onReport: () => {}, listen: s => s.emit('error', Object.assign(Error('x'), { code })) });
    await p.start();
    portas.push({ code, saida: p.status() });
  }
  gravar('kick_bridge', { constantes: { SCRIPT_NAME, MAX_BODY, requestTimeout: servidor.requestTimeout, headersTimeout: servidor.headersTimeout, scriptUrl: ponte.scriptUrl(), porta: PORTA }, casos: saidas, erros, portas });
})();
