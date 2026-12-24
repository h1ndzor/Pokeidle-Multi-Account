'use strict';
// Servidor sintético da prova fase 0: só 127.0.0.1, sem dependências.
// GET /conta.html   -> página sintética da conta
// GET /saude        -> "ok"
// WS  /ws?n=R&c=N   -> envia {"t":"tick","n":k,"c":N} a cada segundo e conta os quadros recebidos
// A contagem é por rodada (nonce R) e por conta: { rodadas: { R: { N: { conexoes, enviados, recebidos } } } }.
// Com FASE0_SERVIDOR_ESTADO, grava essa contagem nesse arquivo a cada 2 s.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function quadro(texto, opcode = 1) {
  const carga = Buffer.from(texto);
  let cab;
  if (carga.length < 126) cab = Buffer.from([0x80 | opcode, carga.length]);
  else if (carga.length < 65536) { cab = Buffer.alloc(4); cab[0] = 0x80 | opcode; cab[1] = 126; cab.writeUInt16BE(carga.length, 2); }
  else throw new Error('quadro grande demais para a prova');
  return Buffer.concat([cab, carga]);
}

// Lê quadros mascarados do cliente; devolve [quadros, resto].
function lerQuadros(buf) {
  const saida = [];
  let pos = 0;
  while (buf.length - pos >= 2) {
    const b0 = buf[pos], b1 = buf[pos + 1];
    const opcode = b0 & 0x0f, mascarado = (b1 & 0x80) !== 0;
    let tam = b1 & 0x7f, desl = 2;
    if (tam === 126) { if (buf.length - pos < 4) break; tam = buf.readUInt16BE(pos + 2); desl = 4; }
    else if (tam === 127) { if (buf.length - pos < 10) break; tam = Number(buf.readBigUInt64BE(pos + 2)); desl = 10; }
    const mascara = mascarado ? 4 : 0;
    if (buf.length - pos < desl + mascara + tam) break;
    const chave = mascarado ? buf.subarray(pos + desl, pos + desl + 4) : null;
    const carga = Buffer.from(buf.subarray(pos + desl + mascara, pos + desl + mascara + tam));
    if (chave) for (let i = 0; i < carga.length; i++) carga[i] ^= chave[i % 4];
    saida.push({ opcode, carga });
    pos += desl + mascara + tam;
  }
  return [saida, buf.subarray(pos)];
}

function iniciar({ porta = 0, arquivoEstado = '', intervaloMs = 1000 } = {}) {
  const pagina = fs.readFileSync(path.join(__dirname, 'conta.html'));
  const estado = { rodadas: Object.create(null) };
  const contador = (rodada, c) => {
    const contas = estado.rodadas[rodada] ??= Object.create(null);
    return contas[c] ??= { conexoes: 0, enviados: 0, recebidos: 0 };
  };
  const sockets = new Set();

  const servidor = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/conta.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.end(pagina);
    } else if (url.pathname === '/saude') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('ok');
    } else { res.writeHead(404); res.end(); }
  });

  servidor.on('upgrade', (req, socket) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const chave = req.headers['sec-websocket-key'];
    if (url.pathname !== '/ws' || !chave) { socket.destroy(); return; }
    const c = String(url.searchParams.get('c') || '?').slice(0, 8);
    const conta = contador(String(url.searchParams.get('n') || '?').slice(0, 64), c);
    const aceite = crypto.createHash('sha1').update(chave + GUID).digest('base64');
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + aceite + '\r\n\r\n');
    sockets.add(socket);
    conta.conexoes++;
    let n = 0, resto = Buffer.alloc(0);
    const timer = setInterval(() => {
      if (socket.writable) { socket.write(quadro(JSON.stringify({ t: 'tick', n: ++n, c }))); conta.enviados++; }
    }, intervaloMs);
    socket.on('data', dados => {
      const [quadros, sobra] = lerQuadros(Buffer.concat([resto, dados]));
      resto = sobra;
      for (const q of quadros) {
        if (q.opcode === 1) conta.recebidos++;
        else if (q.opcode === 9) socket.write(quadro(q.carga.toString(), 10));
        else if (q.opcode === 8) { socket.end(quadro('', 8)); }
      }
    });
    const fim = () => { clearInterval(timer); sockets.delete(socket); };
    socket.on('close', fim);
    socket.on('error', fim);
  });

  let gravador = null;
  if (arquivoEstado) gravador = setInterval(() => { try { fs.writeFileSync(arquivoEstado, JSON.stringify(estado)); } catch { /* pasta sumiu */ } }, 2000);

  return new Promise(ok => servidor.listen(porta, '127.0.0.1', () => ok({
    porta: servidor.address().port,
    estado,
    fechar: () => new Promise(pronto => {
      if (gravador) clearInterval(gravador);
      if (arquivoEstado) { try { fs.writeFileSync(arquivoEstado, JSON.stringify(estado)); } catch { /* ignora */ } }
      for (const s of sockets) s.destroy();
      servidor.close(() => pronto());
      servidor.closeAllConnections(); // keep-alive do fetch não pode segurar o fechamento
    })
  })));
}

module.exports = { iniciar, quadro, lerQuadros };

if (require.main === module) {
  iniciar({ porta: Number(process.env.FASE0_PORTA || 47800), arquivoEstado: process.env.FASE0_SERVIDOR_ESTADO || '' })
    .then(({ porta }) => console.log('servidor sintético em 127.0.0.1:' + porta));
}
