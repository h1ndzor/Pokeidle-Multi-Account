'use strict';

const { GRUPOS, JANELA_LONGA_MS, registrarConfirmado, calcular } = require('./estoque');

// Ainda não há fixtures reais dos interruptores e listas. Habilitar um leitor
// por grupo só após confirmar o protocolo; não aceitar leitores vindos do IPC.
const LEITORES_CONFIRMADOS = Object.freeze({});
const nomes = { bolas: 'Bolas', pocoes: 'Poções', revives: 'Revives' };
function painelDe(relatorio) {
  const grupos = {};
  for (const chave of GRUPOS) {
    const g = relatorio?.grupos[chave];
    grupos[chave] = g?.itens.length
      ? { disponivel: true, ativo: g.ativo, duracaoMs: g.duracaoMs, duracaoTexto: g.duracaoTexto, aviso: g.aviso }
      : { disponivel: false, ativo: null, duracaoMs: null, duracaoTexto: 'indisponível', aviso: null };
  }
  return { grupos, alerta: GRUPOS.some(k => grupos[k].aviso !== null) };
}

function criarEstoque(leitores = LEITORES_CONFIRMADOS) {
  let sessao, estado, proximo = null, painel = painelDe(null);
  return {
    painel: entrada => entrada && entrada.sessao === sessao ? painel : painelDe(null),
    ler(entrada, agora, ligado) {
      if (!ligado) proximo = null;
      if (!entrada || entrada.sessao !== sessao) {
        estado = null;
        sessao = entrada?.sessao;
        painel = painelDe(null);
      }
      if (!entrada) return [];
      estado = registrarConfirmado(estado, entrada, agora, leitores);
      const relatorio = calcular(estado, agora);
      const anterior = painel;
      painel = painelDe(relatorio);
      if (!ligado || !GRUPOS.some(k => painel.grupos[k].disponivel)) return [];

      const mensagens = relatorio.avisos
        .filter(a => anterior.grupos[a.grupo].aviso !== a.tipo)
        .map(a => a.texto);
      if (proximo === null) proximo = agora + JANELA_LONGA_MS;
      if (agora >= proximo) {
        proximo = agora + JANELA_LONGA_MS;
        mensagens.push('Estoque — ' + GRUPOS.map(k => nomes[k] + ': ' + painel.grupos[k].duracaoTexto).join('; '));
      }
      return mensagens;
    }
  };
}

module.exports = { criarEstoque, painelDe };
