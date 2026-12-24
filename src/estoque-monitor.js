'use strict';

const { GRUPOS, JANELA_LONGA_MS, registrarConfirmado, calcular } = require('./estoque');

// Formato confirmado pela amostra real de 23/12: `balls` e `items` são objetos
// id->número; `automation` traz listas numéricas (ballIds, reviveIds, potionIds)
// e os interruptores autoRevive e autoPotion (booleanos). Só poções e revives
// têm interruptor confirmado. O nome do interruptor de lançar bolas não foi
// confirmado, então bolas continua indisponível.
const MAX_QTD = 1e12;
function leitorConfirmado(campoIds, campoAtivo) {
  return (lista, automation) => {
    if (!lista || typeof lista !== 'object' || Array.isArray(lista)) return null;
    if (!automation || typeof automation !== 'object' || Array.isArray(automation)) return null;
    const ativo = Object.hasOwn(automation, campoAtivo) ? automation[campoAtivo] : undefined;
    if (typeof ativo !== 'boolean') return null;
    const ids = Object.hasOwn(automation, campoIds) ? automation[campoIds] : undefined;
    if (!Array.isArray(ids) || !ids.length) return null;
    const vistos = new Set(), itens = [];
    for (const bruto of ids) {
      if (typeof bruto !== 'number' || !Number.isSafeInteger(bruto) || bruto < 0 || bruto > 1e12) return null;
      const id = String(bruto);
      if (vistos.has(id)) continue;
      vistos.add(id);
      if (!Object.hasOwn(lista, id)) return null; // ausência não é zero
      const qtd = lista[id];
      if (typeof qtd !== 'number' || !Number.isSafeInteger(qtd) || qtd < 0 || qtd > MAX_QTD) return null;
      itens.push({ id, qtd });
    }
    return { ativo, itens };
  };
}

const LEITORES_CONFIRMADOS = Object.freeze({
  pocoes: leitorConfirmado('potionIds', 'autoPotion'),
  revives: leitorConfirmado('reviveIds', 'autoRevive')
});
// Campos que cada grupo precisa frescos para o painel mostrar o resultado da
// última leitura. Sem eles, o resultado daquele grupo está vencido e some.
const CAMPOS_DO_GRUPO = Object.freeze({
  bolas: ['balls', 'automation'],
  pocoes: ['items', 'automation'],
  revives: ['items', 'automation']
});
// Versão dos campos que alimentam cada grupo: o painel só mostra a última
// leitura enquanto os campos atuais são exatamente os que ela usou. Quadro com
// valores novos (reposição, interruptor mudou) ou vencido não reapresenta o que
// já foi medido: fica indisponível até a leitura seguinte.
function carimboDoGrupo(chave, entrada) {
  try { return JSON.stringify(CAMPOS_DO_GRUPO[chave].map(campo => entrada?.[campo] ?? null)); }
  catch { return null; }
}
const nomes = { bolas: 'Bolas', pocoes: 'Poções', revives: 'Revives' };
const grupoIndisponivel = () => ({ disponivel: false, ativo: null, duracaoMs: null, duracaoTexto: 'indisponível', aviso: null });
function painelDe(relatorio) {
  const grupos = {};
  for (const chave of GRUPOS) {
    const g = relatorio?.grupos[chave];
    grupos[chave] = g?.itens.length
      ? { disponivel: true, ativo: g.ativo, duracaoMs: g.duracaoMs, duracaoTexto: g.duracaoTexto, aviso: g.aviso }
      : grupoIndisponivel();
  }
  return { grupos, alerta: GRUPOS.some(k => grupos[k].aviso !== null) };
}

const RESUMO_MAX = 300; // o texto do resumo nunca passa disto
function textoResumo(painel) {
  return ('Estoque — ' + GRUPOS.filter(k => painel.grupos[k].disponivel)
    .map(k => {
      const g = painel.grupos[k];
      const texto = g.duracaoMs === 0 || g.aviso === 'zerado' ? 'zerado' : g.duracaoTexto;
      return nomes[k] + ': ' + texto;
    }).join('; ')).slice(0, RESUMO_MAX);
}

// Resumo periódico (a cada 6 h). `resumo` vem do app principal, por conta (estoque-resumo.js):
// { ligado, ultimo, pendenteEm, emVoo, destinoOk, silenciado, marcarTentativa, confirmar }.
// - `ultimo`: horário (ms, inteiro) do último envio CONFIRMADO pelo celular, guardado fora daqui.
// - `pendenteEm`: horário (ms, inteiro) da última tentativa que entrou na fila e ainda não teve
//   resultado; sobrevive ao reinício para não mandar de novo o que pode já ter chegado.
// - `emVoo`: já existe tentativa viva daquela conta; nenhuma leitura abre outra enquanto isso.
// O "último envio" só é gravado (`confirmar` com ok=true) quando a entrega é confirmada. Sem destino pronto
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
// `destinoOk` e `silenciado` só são consultados quando o resumo realmente pode sair (opt-in, dado
// fresco, período vencido e sem tentativa viva): desligado, não consulta canal nem silêncio.
function destinoPronto(resumo) {
  try { const v = typeof resumo.destinoOk === 'function' ? resumo.destinoOk() : resumo.destinoOk; return v !== false; } catch { return false; }
}
function emSilencio(resumo) {
  try { const v = typeof resumo.silenciado === 'function' ? resumo.silenciado() : resumo.silenciado; return v === true; } catch { return true; }
}

function criarEstoque(leitores = LEITORES_CONFIRMADOS) {
  let sessao, estado, painel = painelDe(null);
  let carimbos = null; // versão dos campos de cada grupo usada pela última leitura
  let resumoVivo = null; // contrato mais recente, para resultadoResumo (testes e compatibilidade)
  let tokenAtual = null; // token criado na última leitura, para quem monta a confirmação do aviso
  let tokenPendente = null, resumoDaTentativa = null;
  return {
    // Mostra a última leitura só com os campos frescos E iguais aos que ela usou:
    // quadro com valores novos não reapresenta o que já foi medido. Recalcula
    // duração e alerta no instante `agora` sem registrar amostras nem chamar leitores.
    painel(entrada, agora) {
      if (!entrada || entrada.sessao !== sessao) return painelDe(null);
      const base = Number.isFinite(agora) && estado ? painelDe(calcular(estado, agora)) : painel;
      const grupos = {};
      for (const chave of GRUPOS) {
        const fresco = carimbos !== null && carimbos[chave] === carimboDoGrupo(chave, entrada) &&
          CAMPOS_DO_GRUPO[chave].every(campo => entrada[campo] != null);
        grupos[chave] = fresco ? { ...base.grupos[chave] } : grupoIndisponivel();
      }
      return { grupos, alerta: GRUPOS.some(k => grupos[k].aviso !== null) };
    },
    // Token da tentativa criada nesta leitura (ou null). O app principal usa o token para confirmar
    // mesmo depois de a instância desta conta ser esquecida (hibernação/desligamento).
    tentativaResumo: () => tokenAtual,
    // Resultado da tentativa mais recente nesta instância: ok = serviço aceitou o pedido (HTTP 2xx), grava o último envio;
    // falha = fica pendente e a retentativa espera RESUMO_RETRY_MS (sem novo envio já).
    resultadoResumo(ok, agora) {
      if (tokenPendente === null) return;
      const token = tokenPendente, resumo = resumoDaTentativa ?? resumoVivo;
      tokenPendente = null;
      try { if (typeof resumo?.confirmar === 'function') resumo.confirmar(token, ok === true, agora); }
      catch { /* erro de gravação é registrado por quem grava, sem dado sensível */ }
    },
    ler(entrada, agora, ligado, resumo = null) {
      const resumoLigado = resumo !== null && resumo.ligado === true;
      tokenAtual = null;
      if (resumo !== null) resumoVivo = resumo;
      if (!entrada || entrada.sessao !== sessao) {
        estado = null;
        sessao = entrada?.sessao;
        painel = painelDe(null);
        carimbos = null;
      }
      if (!entrada) return [];
      estado = registrarConfirmado(estado, entrada, agora, leitores);
      carimbos = {};
      for (const chave of GRUPOS) carimbos[chave] = carimboDoGrupo(chave, entrada);
      const relatorio = calcular(estado, agora);
      const anterior = painel;
      painel = painelDe(relatorio);
      if ((!ligado && !resumoLigado) || !GRUPOS.some(k => painel.grupos[k].disponivel)) return [];

      const mensagens = (ligado ? relatorio.avisos : [])
        .filter(a => anterior.grupos[a.grupo].aviso !== a.tipo)
        .map(a => a.texto);
      // Resumo de 6 h, só com destino pronto e fora do Não incomodar: sem isso nada sai e as
      // 6 h não são consumidas. A tentativa entra na fila marcada antes da mensagem; o "último
      // envio" só vira quando o serviço aceita o pedido e o resultado volta por resultadoResumo.
      if (resumoLigado) {
        const ultimo = horarioResumo(resumo.ultimo, agora);
        const pendente = horarioResumo(resumo.pendenteEm, agora);
        const venceu = ultimo === null || agora - ultimo >= JANELA_LONGA_MS;
        const podeTentar = pendente === null || agora - pendente >= RESUMO_RETRY_MS;
        if (venceu && podeTentar && resumo.emVoo !== true && !emSilencio(resumo) && destinoPronto(resumo)) {
          let token = null;
          try { if (typeof resumo.marcarTentativa === 'function') token = resumo.marcarTentativa(agora) ?? null; }
          catch { /* falha de gravação não impede a tentativa; quem grava registra */ }
          if (token !== null && token !== undefined) {
            tokenAtual = token; tokenPendente = token; resumoDaTentativa = resumo;
            mensagens.push(textoResumo(painel));
          }
        }
      }
      return mensagens;
    }
  };
}

module.exports = { criarEstoque, painelDe, textoResumo, RESUMO_MAX, RESUMO_RETRY_MS, RESUMO_FUTURO_MAX_MS };
