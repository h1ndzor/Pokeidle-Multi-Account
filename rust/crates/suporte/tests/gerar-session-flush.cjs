// Gera fixtures/session_flush.json rodando src/session-flush.js com relógio virtual.
// Cada conta tem um roteiro por tentativa: { apos: ms até responder (null = nunca), ok }.
'use strict';
const path = require('node:path');
const { sorteio, gravar } = require('./gerar-comum.cjs');
const { flushWithLimit } = require('../../../../src/session-flush');
const r = sorteio(77);
async function rodar({ contas, attempts, timeoutMs }) {
  let agora = 0, ordem = 0, fila = [], fim = null;
  const marcar = (fn, ms) => fila.push({ em: agora + ms, ordem: ordem++, fn });
  const chamadas = [];
  const stores = contas.map((roteiro, i) => {
    let n = 0;
    return () => {
      const { apos, ok } = roteiro[Math.min(n++, roteiro.length - 1)];
      chamadas.push([agora, i]);
      if (apos === 0 && !ok) throw Error('disco');
      if (apos === 0) return Promise.resolve();
      return new Promise((sim, nao) => { if (apos !== null) marcar(ok ? sim : () => nao(Error('disco')), apos); });
    };
  });
  const p = flushWithLimit({ stores, attempts, timeoutMs, timeout: marcar }).then(v => { fim = { ...v, em: agora }; });
  for (;;) {
    await new Promise(setImmediate);
    if (fim || !fila.length) break;
    fila.sort((a, b) => a.em - b.em || a.ordem - b.ordem);
    const t = fila.shift(); agora = t.em; t.fn();
  }
  await p;
  return { fim, chamadas };
}
(async () => {
  const casos = [];
  for (let i = 0; i < 300; i++) {
    const timeoutMs = r.um([1, 20, 50, 10000]);
    const caso = { attempts: r.um([0, 1, 2, 2, 3, 1.5, -1]), timeoutMs, contas: Array.from({ length: r.inteiro(0, 5) }, () => Array.from({ length: r.inteiro(1, 3) }, () =>
      ({ apos: r.um([0, 0, 1, timeoutMs - 1 || 1, timeoutMs, timeoutMs + 1, timeoutMs * 1.5, null]), ok: r.chance(0.6) }))) };
    casos.push({ ...caso, ...await rodar(caso) });
  }
  gravar(path.join(__dirname, 'fixtures'), 'session_flush', { casos });
})();
