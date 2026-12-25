'use strict';
// Mundo simulado do Passe e do ULTRA: contas abertas, páginas que respondem quando o roteiro manda.
const { relogio, INICIO } = require('./gerar-comum.cjs');

function mundoPaginas(def, montar) {
  const h = { at: def.inicio ?? INICIO, log: [], scripts: [], abertas: [], auto: {}, pular: {} };
  relogio(h);
  const wcs = {};
  const nova = id => wcs[id] ??= {
    id, destruida: false, lanca: false,
    isDestroyed() { return this.destruida; },
    executeJavaScript(code, gesto) {
      if (gesto !== true) throw Error('sem gesto');
      h.log.push(['script', id, h.tipo(code)]);
      if (this.lanca) throw Error('segredo');
      const s = Promise.withResolvers(); h.scripts.push(s); return s.promise;
    }
  };
  const abrir = (id, wc) => { h.abertas = [...h.abertas.filter(c => c.id !== id), { id, wc: nova(wc) }].sort((a, b) => a.id - b.id); };
  for (let i = 0; i < def.contas; i++) abrir(i, 'w' + i);
  // Uma tarefa: registra o fim com o resultado, ou a recusa com a mensagem.
  h.tarefa = (nome, promessa) => { promessa.then(r => h.log.push(['fim', nome, r ?? null]), e => h.log.push(['recusado', nome, e.message])); };
  const { passos, estado } = montar(h);
  h.estado = estado;
  const comuns = {
    abrir: p => abrir(p.id, p.wc), // troca a página da conta sem destruir a antiga
    fechar: p => { h.abertas = h.abertas.filter(c => c.id !== p.id); },
    wc: p => { Object.assign(nova(p.wc), p.campos); },
    tempo: async p => { h.at += p.ms; await h.vencer(); },
    responder: p => { const s = h.scripts.splice(p.indice ?? 0, 1)[0]; if (s) p.falha ? s.reject(Error('segredo')) : s.resolve(p.valor); }
  };
  h.passo = p => (passos[p.op] ?? comuns[p.op])(p);
  return h;
}

// Roteiro em que o original faz algo que a porta recusa: guarda a prova (o item do registro).
function divergencia(roteiro, item) {
  const alvo = JSON.stringify(item);
  if (!roteiro.passos.some(l => l.log?.some(x => JSON.stringify(x) === alvo))) throw Error('o original não fez ' + alvo + ' em ' + roteiro.nome);
  return { ...roteiro, proibido: item };
}
module.exports = { mundoPaginas, divergencia };
