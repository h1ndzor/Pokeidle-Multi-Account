'use strict';
// Leitura pura do aviso de evento de XP. Recebe um snapshot genérico
// { texto, tempo } — texto da faixa de evento e relógio restante — e devolve
// { ativo, bonusXp, bonusFarm, bonusShiny, restaSegundos }. Nada aqui toca a
// página, o processo principal ou o disco; entradas hostis viram "inativo".

const MAX_TEXTO = 500;
const MAX_TEMPO = 32;
const MAX_BONUS = 10000;
const MAX_RESTA = 7 * 86400; // sete dias em segundos

const RE_BONUS_PCT = /([+-]?\d+(?:[.,]\d+)?)\s*%\s*(xp|farm|shiny)/gi;
const RE_BONUS_TIPO = /(xp|farm|shiny)\s*[:=]?\s*([+-]?\d+(?:[.,]\d+)?)\s*%/gi;
const RE_EVENTO = /evento\s*!/i;
const CONTROLE = /[\u0000-\u001f\u007f-\u009f]/g;

const inativo = () => ({ ativo: false, bonusXp: 0, bonusFarm: 0, bonusShiny: 0, restaSegundos: null });

const limpar = s => s.replace(CONTROLE, ' ').trim();

// Só campos próprios: protótipos estranhos não alimentam a leitura.
function proprio(obj, chave) {
  return obj && typeof obj === 'object' && Object.hasOwn(obj, chave) ? obj[chave] : undefined;
}

function limitarBonus(valor) {
  const n = Number(String(valor).replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(MAX_BONUS, n);
}

function parseTempo(tempo) {
  if (typeof tempo !== 'string' || tempo.length > MAX_TEMPO) return null;
  const limpo = limpar(tempo);
  const tres = /^(\d{1,4}):(\d{1,2}):(\d{1,2})$/.exec(limpo);
  const dois = tres ? null : /^(\d{1,5}):(\d{1,2})$/.exec(limpo);
  let horas = 0, minutos = 0, segundos = 0;
  if (tres) {
    horas = Number(tres[1]); minutos = Number(tres[2]); segundos = Number(tres[3]);
    if (minutos > 59 || segundos > 59) return null;
  } else if (dois) {
    minutos = Number(dois[1]); segundos = Number(dois[2]);
    if (segundos > 59) return null;
  } else {
    return null;
  }
  const total = horas * 3600 + minutos * 60 + segundos;
  if (!Number.isSafeInteger(total) || total < 0) return null;
  return Math.min(total, MAX_RESTA);
}

function parseEvento(snapshot) {
  try {
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return inativo();
    const texto = proprio(snapshot, 'texto');
    if (typeof texto !== 'string' || texto.length > MAX_TEXTO) return inativo();
    const limpo = limpar(texto);
    if (!limpo) return inativo();

    const bonus = { xp: 0, farm: 0, shiny: 0 };
    const guardar = (tipo, valor) => {
      const chave = String(tipo).toLowerCase();
      const n = limitarBonus(valor);
      if (n > bonus[chave]) bonus[chave] = n;
    };
    for (const m of limpo.matchAll(RE_BONUS_PCT)) guardar(m[2], m[1]);
    for (const m of limpo.matchAll(RE_BONUS_TIPO)) guardar(m[1], m[2]);

    const marca = RE_EVENTO.test(limpo);
    const algumBonus = bonus.xp > 0 || bonus.farm > 0 || bonus.shiny > 0;
    if (!marca && !algumBonus) return inativo();

    const tempo = proprio(snapshot, 'tempo');
    return {
      ativo: true,
      bonusXp: bonus.xp,
      bonusFarm: bonus.farm,
      bonusShiny: bonus.shiny,
      restaSegundos: parseTempo(tempo)
    };
  } catch {
    return inativo();
  }
}

module.exports = { parseEvento, MAX_BONUS, MAX_RESTA };
