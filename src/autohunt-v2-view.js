'use strict';
// Textos e conversão da tela do auto hunt v2. Só formata o que o estado já traz
// e monta o objeto exato do comando auto-hunt-v2-config; nada aqui lê a página
// nem envia comandos.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.AutohuntV2View = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  const DEFAULTS = Object.freeze({
    sugerirHunt: false,
    modo: 'sugerir',
    plano: 'farm',
    limiarXpEvento: 200,
    restanteMinimoEvento: 900,
    carencia: 600
  });
  const LIMIAR_MAX = 10000;
  const RESTANTE_MAX = 604800; // 7 dias em segundos
  const CARENCIA_MIN = 120; // 2 min
  const CARENCIA_MAX = 86400; // 24 h

  const numeroLido = valor => typeof valor === 'number' ? valor
    : typeof valor === 'string' ? Number(valor.trim().replace(',', '.')) : NaN;
  const numeroInteiro = (valor, min, max, padrao) => {
    const n = numeroLido(valor);
    if (!Number.isFinite(n)) return padrao;
    return Math.min(max, Math.max(min, Math.round(n)));
  };

  function configFrom(id, base, controls) {
    const atual = base && typeof base === 'object' && !Array.isArray(base) ? base : DEFAULTS;
    const c = controls && typeof controls === 'object' && !Array.isArray(controls) ? controls : {};
    const slot = Number.isInteger(id) && id >= 0 && id <= 3 ? id : 0;
    const sugestao = typeof c.sugerirHunt === 'boolean' ? c.sugerirHunt : atual.sugerirHunt === true;
    const modo = c.modo === 'trocar' || c.modo === 'sugerir' ? c.modo : (atual.modo === 'trocar' ? 'trocar' : 'sugerir');
    const plano = c.plano === 'xp' || c.plano === 'farm' ? c.plano : (atual.plano === 'xp' ? 'xp' : 'farm');
    const limiar = numeroInteiro(c.limiarXpEvento, 0, LIMIAR_MAX,
      numeroInteiro(atual.limiarXpEvento, 0, LIMIAR_MAX, DEFAULTS.limiarXpEvento));
    const restantePadrao = minutosDeSegundos(atual.restanteMinimoEvento, DEFAULTS.restanteMinimoEvento, 0, RESTANTE_MAX / 60);
    const restanteMin = c.restanteMinutos !== undefined && c.restanteMinutos !== null && c.restanteMinutos !== ''
      ? numeroInteiro(c.restanteMinutos, 0, RESTANTE_MAX / 60, restantePadrao) : restantePadrao;
    const carenciaPadrao = minutosDeSegundos(atual.carencia, DEFAULTS.carencia, CARENCIA_MIN / 60, CARENCIA_MAX / 60);
    const carenciaMin = c.carenciaMinutos !== undefined && c.carenciaMinutos !== null && c.carenciaMinutos !== ''
      ? numeroInteiro(c.carenciaMinutos, CARENCIA_MIN / 60, CARENCIA_MAX / 60, carenciaPadrao) : carenciaPadrao;
    return {
      id: slot,
      sugerirHunt: sugestao,
      modo,
      plano,
      limiarXpEvento: limiar,
      restanteMinimoEvento: Math.min(RESTANTE_MAX, Math.max(0, Math.round(restanteMin * 60))),
      carencia: Math.min(CARENCIA_MAX, Math.max(CARENCIA_MIN, Math.round(carenciaMin * 60)))
    };
  }

  function minutosDeSegundos(segundos, padraoSegundos, min, max) {
    const s = typeof segundos === 'number' && Number.isFinite(segundos) && segundos >= 0 ? segundos : padraoSegundos;
    return Math.min(max, Math.max(min, Math.round(s / 60)));
  }

  const CAMPOS_MINUTOS = Object.freeze({
    restante: { nome: 'Tempo restante mínimo', min: 0, max: RESTANTE_MAX / 60 },
    carencia: { nome: 'Intervalo entre trocas', min: CARENCIA_MIN / 60, max: CARENCIA_MAX / 60 }
  });
  const numeroDigitado = valor => {
    if (typeof valor === 'number') return Number.isFinite(valor) ? valor : NaN;
    const texto = typeof valor === 'string' ? valor.trim().replace(',', '.') : '';
    if (texto === '') return null;
    const n = Number(texto);
    return Number.isFinite(n) ? n : NaN;
  };
  // Frase curta quando o valor digitado em minutos foi arredondado ou limitado.
  function ajusteMinutosText(campo, digitado, aplicadoSegundos) {
    const def = CAMPOS_MINUTOS[campo];
    if (!def) return '';
    const aplicado = Math.round(Number(aplicadoSegundos) / 60);
    if (!Number.isFinite(aplicado)) return '';
    const n = numeroDigitado(digitado);
    if (n === null) return '';
    if (!Number.isFinite(n)) return def.nome + ': não entendi o valor; usei ' + aplicado + ' min.';
    if (n === aplicado) return '';
    if (n < 0) return def.nome + ': usei ' + aplicado + ' min, porque o valor não pode ser negativo.';
    if (n < def.min) return def.nome + ': usei ' + aplicado + ' min, porque o mínimo é ' + def.min + ' min.';
    if (n > def.max) return def.nome + ': usei ' + aplicado + ' min, porque o máximo é ' + def.max + ' min.';
    return def.nome + ': usei ' + aplicado + ' min, porque o campo aceita minutos inteiros.';
  }

  function tempoRestante(segundos) {
    if (typeof segundos !== 'number' || !Number.isFinite(segundos) || segundos < 0) return '';
    const total = Math.floor(segundos / 60);
    const horas = Math.floor(total / 60);
    const minutos = total % 60;
    if (horas > 0) return `${horas} h${minutos ? ` ${minutos} min` : ''}`;
    if (minutos > 0) return `${minutos} min`;
    return segundos > 0 ? 'menos de 1 min' : '0 min';
  }

  function eventoText(evento) {
    if (!evento || typeof evento !== 'object' || evento.ativo !== true) return 'Sem evento detectado';
    const bonus = typeof evento.bonusXp === 'number' && Number.isFinite(evento.bonusXp) && evento.bonusXp > 0
      ? `Evento de XP +${evento.bonusXp}%` : 'Evento ativo';
    const resta = evento.restaSegundos;
    if (typeof resta === 'number' && Number.isFinite(resta) && resta >= 0) return `${bonus}, faltam ${tempoRestante(resta)}`;
    return `${bonus}, tempo restante desconhecido`;
  }

  function melhorText(melhorHunt) {
    const m = melhorHunt && typeof melhorHunt === 'object' ? melhorHunt : null;
    const destino = m && typeof m.destino === 'string' ? m.destino.trim() : '';
    if (!destino) return 'Sem dados para sugerir';
    const motivo = typeof m.motivo === 'string' ? m.motivo.trim() : '';
    return `Melhor hunt agora: ${destino}${motivo ? ` (${motivo})` : ''}`;
  }

  function minutosText(minutosHoje) {
    if (!minutosHoje || typeof minutosHoje !== 'object' || Array.isArray(minutosHoje)) return '';
    const partes = [];
    for (const chave of ['farm', 'ouro', 'shiny', 'xp']) {
      const valor = minutosHoje[chave];
      if (typeof valor === 'number' && Number.isFinite(valor) && valor >= 0) partes.push(`${chave} ${Math.floor(valor)} min`);
    }
    return partes.length ? `Hoje: ${partes.join(' · ')}` : '';
  }

  return { DEFAULTS, LIMIAR_MAX, RESTANTE_MAX, CARENCIA_MIN, CARENCIA_MAX, configFrom, minutosDeSegundos, ajusteMinutosText, tempoRestante, eventoText, melhorText, minutosText };
});
