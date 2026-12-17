'use strict';
// Decisão pura de hunt: recebe config, evento (de hunt-evento), ranking (bruto
// ou normalizado), agora, ultimaTroca, atual e estado; devolve
// { acao: 'esperar'|'sugerir'|'trocar', destino, motivo }. Sem efeitos
// colaterais, sem relógio interno e sem lançar.

const { normalizarRanking, melhorPor, melhorOutland } = require('./hunt-ranking');

const PADROES = Object.freeze({
  plano: 'farm',
  modo: 'sugerir',
  limiarXpEvento: 200,       // %
  restanteMinimoEvento: 900, // segundos
  carenciaMinima: 600        // segundos
});
const CARENCIA_MIN = 120, CARENCIA_MAX = 86400; // 2 min a 24 h
const VETOS = Object.freeze(['torre', 'arena', 'misticoSafari', 'casa', 'bloqueado', 'foraDeAgenda', 'ampliada', 'ocupada']);
const MAX_BONUS = 10000, MAX_RESTA = 7 * 86400;
const SLUG = /^[a-z0-9-]{1,40}$/;

const proprio = (obj, chave) => obj && typeof obj === 'object' && Object.hasOwn(obj, chave) ? obj[chave] : undefined;
const numFinito = v => typeof v === 'number' && Number.isFinite(v);
const esperar = motivo => ({ acao: 'esperar', destino: null, motivo });

function lerConfig(config) {
  if (config !== undefined && config !== null && (typeof config !== 'object' || Array.isArray(config))) return null;
  const c = config || {};
  const plano = proprio(c, 'plano') ?? PADROES.plano;
  if (plano !== 'farm' && plano !== 'xp') return null;
  const modo = proprio(c, 'modo') === 'trocar' ? 'trocar' : PADROES.modo;
  const numero = (chave, padrao, min, max) => {
    const v = proprio(c, chave);
    if (!numFinito(v)) return padrao;
    return Math.min(max, Math.max(min, v));
  };
  return {
    plano,
    modo,
    limiarXpEvento: numero('limiarXpEvento', PADROES.limiarXpEvento, 0, MAX_BONUS),
    restanteMinimoEvento: numero('restanteMinimoEvento', PADROES.restanteMinimoEvento, 0, MAX_RESTA),
    carenciaMinima: numero('carenciaMinima', PADROES.carenciaMinima, CARENCIA_MIN, CARENCIA_MAX)
  };
}

function eventoValido(evento) {
  if (!evento || typeof evento !== 'object' || Array.isArray(evento)) return false;
  const ativo = proprio(evento, 'ativo');
  if (typeof ativo !== 'boolean') return false;
  for (const chave of ['bonusXp', 'bonusFarm', 'bonusShiny']) {
    const v = proprio(evento, chave);
    if (!numFinito(v) || v < 0 || v > MAX_BONUS) return false;
  }
  const resta = proprio(evento, 'restaSegundos');
  if (!(resta === null || (numFinito(resta) && resta >= 0 && resta <= MAX_RESTA))) return false;
  return true;
}

function decidir(entrada) {
  try {
    if (!entrada || typeof entrada !== 'object' || Array.isArray(entrada)) return esperar('Entrada inválida');
    const { config, evento, ranking, agora, ultimaTroca, atual, estado } = entrada;

    const cfg = lerConfig(config);
    if (!cfg) return esperar('Configuração inválida');

    if (!estado || typeof estado !== 'object' || Array.isArray(estado)) return esperar('Estado desconhecido');
    for (const veto of VETOS) {
      if (proprio(estado, veto)) return esperar('Vetado: ' + veto);
    }

    if (!numFinito(agora) || agora < 0) return esperar('Agora inválido');

    let ultima = null;
    if (ultimaTroca !== undefined && ultimaTroca !== null) {
      if (!numFinito(ultimaTroca) || ultimaTroca < 0) return esperar('Última troca inválida');
      ultima = ultimaTroca;
    }

    if (!eventoValido(evento)) return esperar('Evento inválido');

    const linhas = normalizarRanking(ranking);
    if (!linhas.length) return esperar('Sem ranking da /hunt');

    let atualNormal = null;
    if (atual !== undefined && atual !== null && atual !== '') {
      if (typeof atual !== 'string') return esperar('Hunt atual desconhecida');
      atualNormal = atual.trim().toLowerCase();
      if (!SLUG.test(atualNormal)) return esperar('Hunt atual desconhecida');
    }

    const eventoXp = evento.ativo && evento.bonusXp >= cfg.limiarXpEvento &&
      numFinito(evento.restaSegundos) && evento.restaSegundos >= cfg.restanteMinimoEvento;
    const objetivo = cfg.plano === 'xp' || eventoXp ? 'xp' : 'farm';
    const linha = objetivo === 'xp' ? melhorPor(linhas, 'xp') : melhorOutland(linhas);
    if (!linha) return esperar(objetivo === 'xp' ? 'Sem hunt liberada para XP' : 'Sem Outland liberada no ranking');

    const destino = linha.slug;
    if (atualNormal !== null && atualNormal === destino) return esperar('Já está na hunt de destino');

    let motivo;
    if (objetivo === 'xp') {
      motivo = eventoXp
        ? `Evento de XP +${evento.bonusXp}% com ${Math.floor(evento.restaSegundos / 60)} min restantes: melhor XP/h`
        : 'Plano XP: melhor XP/h';
    } else if (evento.ativo && evento.bonusXp >= cfg.limiarXpEvento) {
      motivo = evento.restaSegundos === null
        ? 'Evento de XP sem tempo legível: mantendo o farm'
        : 'Evento de XP perto do fim: mantendo o farm';
      motivo = 'Farm: ' + motivo;
    } else {
      motivo = 'Farm: Outland liberada mais alta, área com mais abates/h';
    }

    if (cfg.modo === 'trocar' && ultima !== null) {
      if (agora < ultima) return esperar('Relógio atrasado: carência entre trocas');
      if (agora - ultima < cfg.carenciaMinima * 1000) return esperar('Carência entre trocas');
    }

    return { acao: cfg.modo === 'trocar' ? 'trocar' : 'sugerir', destino, motivo };
  } catch {
    return esperar('Dados inválidos');
  }
}

module.exports = { decidir, PADROES, CARENCIA_MIN, CARENCIA_MAX, VETOS };
