// Decide sem agir no jogo. "padrao" significa não tocar na janela, nem confirmar.
const politicaPadrao = Object.freeze({ limiarDefesaPct: 35 });
const padrao = motivo => ({ opcao: 'padrao', motivo });
const numero = Number.isFinite;
const idValido = id => Number.isSafeInteger(id) && id > 0;

function alvoReviver(candidatos, principalId) {
  // Só comparar métricas conhecidas para todos os empatados; nunca usar a ordem da lista.
  for (const campo of ['poder', 'nivel']) {
    if (candidatos.length === 1) break;
    if (!candidatos.every(p => numero(p[campo]) && p[campo] > 0)) continue;
    const maior = candidatos.reduce((n, p) => Math.max(n, p[campo]), 0);
    candidatos = candidatos.filter(p => p[campo] === maior);
  }
  return candidatos.length === 1 ? candidatos[0] : candidatos.find(p => p.id === principalId);
}

function avaliar({ tipoAndar, equipe, principalId, aoeJaDado, politica = politicaPadrao }) {
  if (!['chefe', 'comum'].includes(tipoAndar) || !Array.isArray(equipe) || !equipe.length)
    return padrao('Andar ou equipe desconhecidos.');
  const ids = new Set();
  for (const p of equipe) {
    if (!p || !idValido(p.id) || ids.has(p.id) || !numero(p.hp) || !numero(p.hpMax)
      || p.hpMax <= 0 || p.hp < 0 || p.hp > p.hpMax || p.caido !== (p.hp === 0))
      return padrao('Equipe incompleta ou inconsistente.');
    ids.add(p.id);
  }
  const limiar = politica?.limiarDefesaPct;
  if (!numero(limiar) || limiar < 0 || limiar > 100) return padrao('Política inválida.');
  if (tipoAndar === 'comum') {
    const media = equipe.reduce((s, p) => s + 100 * (p.hp / p.hpMax), 0) / equipe.length;
    return media < limiar ? { opcao: 'defesa', motivo: 'Vida média abaixo do limite.' }
      : { opcao: 'dano', motivo: 'Vida média no limite ou acima.' };
  }
  const caidos = equipe.filter(p => p.caido);
  if (caidos.length) {
    const alvo = alvoReviver(caidos, principalId);
    return alvo ? { opcao: 'reviver', alvoId: alvo.id, motivo: 'Recuperar um integrante caído.' }
      : padrao('Não há desempate seguro para reviver.');
  }
  if (typeof aoeJaDado !== 'boolean' || equipe.some(p => typeof p.temAoE !== 'boolean')
    || (!aoeJaDado && equipe.some(p => p.temAoE))) return padrao('Estado do AoE desconhecido ou conflitante.');
  if (aoeJaDado) return { opcao: 'cura', motivo: 'O AoE já foi concedido nesta subida.' };
  if (!ids.has(principalId)) return padrao('Principal não identificado na equipe.');
  return { opcao: 'aoe', alvoId: principalId, motivo: 'Primeiro AoE da subida para o principal.' };
}

function decidir(dados) {
  try { return avaliar(dados); } catch { return padrao('Entrada ilegível.'); }
}

module.exports = { decidir, politicaPadrao };
