'use strict';
// Controle do resumo do estoque a cada 6 h, por conta, FORA do estado descartável do jogo:
// o último envio CONFIRMADO e a tentativa pendente ficam nas preferências (`prefs`, o mesmo
// objeto do app) e a tentativa viva fica aqui, com um token próprio, mesmo depois de hibernar,
// desligar o tipo ou reabrir uma conta.
// - marcarTentativa(id, ts) grava a pendência antes da mensagem sair e devolve o token.
// - confirmar(id, token, ok, agora) aceita só o token da tentativa viva: true grava o último
//   envio e limpa a pendência; false deixa a pendência para retentar depois do intervalo.
// - Retorno repetido ou fora de ordem (token antigo) não resolve a tentativa nova.
// - Falha ao gravar: a memória da sessão continua valendo e o aviso vai para o log, que deve
//   registrar só o motivo, nunca dados sensíveis.
const RESUMO_RETRY_MS = 10 * 60000; // Espera entre tentativas depois de falha de fila ou de envio.

const horario = valor => (Number.isSafeInteger(valor) && valor > 0 ? valor : null);
let sequencia = 0; // Tokens únicos no processo inteiro, não só numa instância.

function createResumoEstoque({ prefs, gravar = () => {}, log = () => {} }) {
  const emVoo = new Map(); // id da conta -> token da tentativa ainda sem resultado

  function persistir(aviso) {
    try { gravar(); } catch { try { log(aviso); } catch { /* O aviso nunca derruba o vigia. */ } }
  }
  function marcarTentativa(id, ts) {
    if (!Number.isInteger(id) || id < 0 || id > 3) return null;
    if (!Number.isSafeInteger(ts) || ts <= 0) return null;
    if (emVoo.has(id)) return null; // Já existe tentativa viva: não sobrepõe nem duplica.
    if (!Array.isArray(prefs.estoqueResumoAt)) prefs.estoqueResumoAt = [0, 0, 0, 0];
    if (!Array.isArray(prefs.estoqueResumoTentativaEm)) prefs.estoqueResumoTentativaEm = [0, 0, 0, 0];
    prefs.estoqueResumoTentativaEm[id] = ts;
    const token = ++sequencia;
    emVoo.set(id, token);
    persistir('a tentativa de envio');
    return token;
  }
  function confirmar(id, token, ok, agora) {
    if (token === null || token === undefined || emVoo.get(id) !== token) return false; // retorno antigo ou repetido
    emVoo.delete(id);
    if (ok !== true) return true; // Falhou: a pendência gravada continua e a retentativa espera o intervalo.
    if (!Number.isSafeInteger(agora) || agora <= 0) return true;
    if (!Array.isArray(prefs.estoqueResumoAt)) prefs.estoqueResumoAt = [0, 0, 0, 0];
    if (!Array.isArray(prefs.estoqueResumoTentativaEm)) prefs.estoqueResumoTentativaEm = [0, 0, 0, 0];
    prefs.estoqueResumoAt[id] = agora;
    prefs.estoqueResumoTentativaEm[id] = 0;
    persistir('o horário do último envio');
    return true;
  }
  // Contrato de uma leitura para uma conta. `emVoo` separa o pedido ainda vivo do prazo de
  // retentativa: enquanto vivo, nem um relógio adiantado/nova leitura abre outra tentativa.
  function contrato(id) {
    return {
      ultimo: horario(prefs.estoqueResumoAt?.[id]),
      pendenteEm: horario(prefs.estoqueResumoTentativaEm?.[id]),
      emVoo: emVoo.has(id),
      marcarTentativa: ts => marcarTentativa(id, ts),
      confirmar: (token, ok, agora) => confirmar(id, token, ok, agora)
    };
  }
  return {
    contrato,
    emVoo: id => emVoo.has(id),
    ultimoDe: id => horario(prefs.estoqueResumoAt?.[id]),
    pendenteDe: id => horario(prefs.estoqueResumoTentativaEm?.[id]),
    marcarTentativa, confirmar
  };
}

module.exports = { createResumoEstoque, RESUMO_RETRY_MS };
