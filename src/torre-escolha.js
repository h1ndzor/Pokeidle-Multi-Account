// Decide sem agir no jogo. "padrao" significa não tocar na janela, nem confirmar.
const politicaPadrao = Object.freeze({ limiarDefesaPct: 35, vivosMinimosParaAoE: 3 });
const padrao = motivo => ({ opcao: 'padrao', motivo });
const numero = Number.isFinite;
const idValido = id => Number.isSafeInteger(id) && id > 0;

function escolherAlvo(candidatos, principalId) {
  // Só comparar métricas conhecidas para todos os empatados; nunca usar a ordem da lista.
  for (const campo of ['poder', 'nivel']) {
    if (candidatos.length === 1) break;
    if (!candidatos.every(p => numero(p[campo]) && p[campo] > 0)) continue;
    const maior = candidatos.reduce((n, p) => Math.max(n, p[campo]), 0);
    candidatos = candidatos.filter(p => p[campo] === maior);
  }
  return candidatos.length === 1 ? candidatos[0] : candidatos.find(p => p.id === principalId)
    ?? candidatos.reduce((a, b) => a.id < b.id ? a : b);
}

function avaliar({ tipoAndar, equipe, principalId, politica = politicaPadrao }) {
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
  const minimo = politica.vivosMinimosParaAoE;
  if (!Number.isSafeInteger(minimo) || minimo < 1 || equipe.some(p => typeof p.temAoE !== 'boolean'))
    return padrao('Política ou estado do AoE desconhecido.');
  const vivos = equipe.filter(p => !p.caido);
  const caidos = equipe.filter(p => p.caido);
  const candidatos = vivos.filter(p => !p.temAoE);
  if (caidos.length && (vivos.length < minimo || !candidatos.length))
    return { opcao: 'reviver', alvoId: escolherAlvo(caidos, principalId).id, motivo: 'Recuperar um integrante caído.' };
  if (candidatos.length)
    return { opcao: 'aoe', alvoId: escolherAlvo(candidatos, principalId).id, motivo: 'Ampliar a cobertura de AoE.' };
  return { opcao: 'cura', motivo: 'Toda a equipe já tem AoE.' };
}

function decidir(dados) {
  try { return avaliar(dados); } catch { return padrao('Entrada ilegível.'); }
}

module.exports = { decidir, politicaPadrao };
