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

const RESUMO_MAX = 300; // o texto do resumo nunca passa disto
function textoResumo(painel) {
  return ('Estoque — ' + GRUPOS.filter(k => painel.grupos[k].disponivel)
    .map(k => nomes[k] + ': ' + painel.grupos[k].duracaoTexto).join('; ')).slice(0, RESUMO_MAX);
}

// Resumo periódico (a cada 6 h). `resumo` vem do app principal, por conta:
// { ligado, ultimo, pendenteEm, destinoOk, silenciado, marcarTentativa, salvar }.
// - `ultimo`: horário (ms, inteiro) do último envio CONFIRMADO pelo celular, guardado fora daqui.
// - `pendenteEm`: horário (ms, inteiro) da última tentativa que entrou na fila e ainda não teve
//   resultado; sobrevive ao reinício para não mandar de novo o que pode já ter chegado.
// O "último envio" só é gravado (`salvar`) quando a entrega é confirmada. Sem destino pronto
// (canal, bloqueio, pausa), em silêncio (Não incomodar) ou sem dado fresco, nada sai e as 6 h
// NÃO são consumidas: a leitura seguinte volta a avaliar. Falha de fila ou de envio vira
// retentativa depois de RESUMO_RETRY_MS.
const RESUMO_RETRY_MS = 10 * 60000;   // espera entre tentativas após falha de fila ou de envio
const RESUMO_FUTURO_MAX_MS = 3600000; // horário até 1 h no futuro: espera o relógio alcançar
// Só inteiro positivo e não absurdamente no futuro. Relógio que volta: horário levemente
// futuro segura o envio (sem rajada) até o relógio alcançar; horário muito além disso é
// inválido e recomeça a cadência com um envio só, sem repetição.
function horarioResumo(valor, agora) {
  return typeof valor === 'number' && Number.isSafeInteger(valor) && valor > 0 &&
    valor <= agora + RESUMO_FUTURO_MAX_MS ? valor : null;
}

function criarEstoque(leitores = LEITORES_CONFIRMADOS) {
  let sessao, estado, painel = painelDe(null);
  let resumoVivo = null; // o contrato mais recente, para a confirmação da tentativa em andamento
  let emVoo = false;     // existe tentativa esperando confirmação (dedupe de resultados)
  return {
    painel: entrada => entrada && entrada.sessao === sessao ? painel : painelDe(null),
    // Resultado da tentativa em andamento: ok = entregue no celular, grava o último envio;
    // falha = fica como pendente e a retentativa espera RESUMO_RETRY_MS (sem novo envio já).
    resultadoResumo(ok, agora) {
      if (!emVoo) return;
      emVoo = false;
      if (ok !== true) return;
      try { if (resumoVivo && typeof resumoVivo.salvar === 'function') resumoVivo.salvar(agora); }
      catch { /* erro de gravação é registrado por quem grava, sem dado sensível */ }
    },
    ler(entrada, agora, ligado, resumo = null) {
      const resumoLigado = resumo !== null && resumo.ligado === true;
      if (resumo !== null) resumoVivo = resumo;
      if (!ligado && !resumoLigado) emVoo = false;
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
      // Resumo de 6 h, só com destino pronto e fora do Não incomodar: sem isso nada sai e as
      // 6 h não são consumidas. A tentativa entra na fila marcada antes da mensagem; o "último
      // envio" só vira quando a confirmação de entrega volta por resultadoResumo.
      if (resumoLigado && resumo.destinoOk !== false && resumo.silenciado !== true) {
        const ultimo = horarioResumo(resumo.ultimo, agora);
        const pendente = horarioResumo(resumo.pendenteEm, agora);
        const venceu = ultimo === null || agora - ultimo >= JANELA_LONGA_MS;
        const podeTentar = pendente === null || agora - pendente >= RESUMO_RETRY_MS;
        if (venceu && podeTentar) {
          emVoo = true;
          try { if (typeof resumo.marcarTentativa === 'function') resumo.marcarTentativa(agora); }
          catch { /* falha de gravação não impede a tentativa; quem grava registra */ }
          mensagens.push(textoResumo(painel));
        }
      }
      return mensagens;
    }
  };
}

module.exports = { criarEstoque, painelDe, textoResumo, RESUMO_MAX, RESUMO_RETRY_MS, RESUMO_FUTURO_MAX_MS };
