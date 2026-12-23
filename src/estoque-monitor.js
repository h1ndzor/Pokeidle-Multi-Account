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

// Resumo periódico (a cada 6 h): `resumo` é { ligado, ultimo, salvar }. `ultimo` é o horário
// (em ms) do último envio, guardado fora daqui para sobreviver ao reinício do app; sem envio
// anterior (ou horário inválido), o primeiro resumo sai na primeira leitura com dado fresco.
const RESUMO_MAX = 300; // o texto do resumo nunca passa disto
function textoResumo(painel) {
  return ('Estoque — ' + GRUPOS.filter(k => painel.grupos[k].disponivel)
    .map(k => nomes[k] + ': ' + painel.grupos[k].duracaoTexto).join('; ')).slice(0, RESUMO_MAX);
}
function criarEstoque(leitores = LEITORES_CONFIRMADOS) {
  let sessao, estado, proximo = null, painel = painelDe(null);
  return {
    painel: entrada => entrada && entrada.sessao === sessao ? painel : painelDe(null),
    ler(entrada, agora, ligado, resumo = null) {
      const resumoLigado = resumo !== null && resumo.ligado === true;
      if (!ligado && !resumoLigado) proximo = null;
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
      if ((!ligado && !resumoLigado) || !GRUPOS.some(k => painel.grupos[k].disponivel)) return [];

      const mensagens = (ligado ? relatorio.avisos : [])
        .filter(a => anterior.grupos[a.grupo].aviso !== a.tipo)
        .map(a => a.texto);
      // Resumo de 6 h. Sem `resumo`, vale o ritmo interno de antes (reinício recomeça a contagem).
      if (resumo === null) {
        if (proximo === null) proximo = agora + JANELA_LONGA_MS;
        if (agora >= proximo) {
          proximo = agora + JANELA_LONGA_MS;
          mensagens.push('Estoque — ' + GRUPOS.map(k => nomes[k] + ': ' + painel.grupos[k].duracaoTexto).join('; '));
        }
      } else if (resumoLigado) {
        const ultimo = typeof resumo.ultimo === 'number' && Number.isFinite(resumo.ultimo) && resumo.ultimo > 0 ? resumo.ultimo : null;
        if (ultimo === null || agora - ultimo >= JANELA_LONGA_MS) {
          mensagens.push(textoResumo(painel));
          try { if (typeof resumo.salvar === 'function') resumo.salvar(agora); } catch { /* o resumo já saiu; a próxima conta salva. */ }
        }
      }
      return mensagens;
    }
  };
}

module.exports = { criarEstoque, painelDe, textoResumo, RESUMO_MAX };
