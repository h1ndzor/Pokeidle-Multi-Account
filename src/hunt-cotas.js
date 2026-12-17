'use strict';
// Contadores diários de minutos por objetivo (farm, ouro, shiny, xp). O "dia"
// vira num horário configurável (padrão 18:00 de Brasília, UTC-3, sem horário
// de verão). Só conta o intervalo entre amostras quando ele é conhecido e não
// passa de 5 min; a soma diária fica limitada a 24 h. O relógio entra por
// parâmetro e o estado é um objeto JSON puro, pronto para persistir.

const OBJETIVOS = Object.freeze(['farm', 'ouro', 'shiny', 'xp']);
const DIA_MS = 86400000;
const LACUNA_MAX_MS = 300000; // > 5 min sem amostra não conta
const VERSAO = 1;
const MAX_TEMPO = 253402300799000; // ano 9999 em ms
const PADRAO = Object.freeze({ viradaHora: 18, viradaMinuto: 0, fusoMinutos: -180 });

const zeros = () => ({ farm: 0, ouro: 0, shiny: 0, xp: 0 });
const tempoValido = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX_TEMPO;

function lerConfig(config) {
  const c = config && typeof config === 'object' && !Array.isArray(config) ? config : {};
  const inteiro = (chave, padrao, min, max) => {
    const v = Object.hasOwn(c, chave) ? c[chave] : undefined;
    if (typeof v !== 'number' || !Number.isFinite(v) || !Number.isInteger(v)) return padrao;
    return Math.min(max, Math.max(min, v));
  };
  return {
    viradaHora: inteiro('viradaHora', PADRAO.viradaHora, 0, 23),
    viradaMinuto: inteiro('viradaMinuto', PADRAO.viradaMinuto, 0, 59),
    fusoMinutos: inteiro('fusoMinutos', PADRAO.fusoMinutos, -720, 840)
  };
}

function diaDe(at, cfg) {
  const local = at + cfg.fusoMinutos * 60000;
  const d = new Date(local);
  const inicioLocal = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) +
    (cfg.viradaHora * 60 + cfg.viradaMinuto) * 60000;
  const comVirada = local < inicioLocal ? inicioLocal - DIA_MS : inicioLocal;
  return {
    chave: new Date(comVirada).toISOString().slice(0, 10),
    inicioUtc: comVirada - cfg.fusoMinutos * 60000
  };
}

function base() {
  return { versao: VERSAO, dia: null, acumulado: zeros(), ultimaAmostra: null, ultimoObjetivo: null };
}

// Copia só o que é válido, sem confiar no objeto recebido (nem em protótipos).
function sanear(estado) {
  const saida = base();
  try {
    if (!estado || typeof estado !== 'object' || Array.isArray(estado)) return saida;
    const dia = Object.hasOwn(estado, 'dia') ? estado.dia : undefined;
    if (typeof dia === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dia)) saida.dia = dia;
    const acumulado = Object.hasOwn(estado, 'acumulado') ? estado.acumulado : undefined;
    if (acumulado && typeof acumulado === 'object' && !Array.isArray(acumulado)) {
      let usado = 0;
      for (const chave of OBJETIVOS) {
        const v = Object.hasOwn(acumulado, chave) ? acumulado[chave] : undefined;
        if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) continue;
        const valor = Math.min(DIA_MS - usado, Math.floor(v));
        if (valor > 0) { saida.acumulado[chave] = valor; usado += valor; }
      }
    }
    const amostra = Object.hasOwn(estado, 'ultimaAmostra') ? estado.ultimaAmostra : undefined;
    if (tempoValido(amostra)) saida.ultimaAmostra = amostra;
    const objetivo = Object.hasOwn(estado, 'ultimoObjetivo') ? estado.ultimoObjetivo : undefined;
    if (OBJETIVOS.includes(objetivo)) saida.ultimoObjetivo = objetivo;
  } catch {
    return base();
  }
  return saida;
}

function estadoInicial(agora, config) {
  try {
    const cfg = lerConfig(config);
    if (!tempoValido(agora)) return base();
    return { ...base(), dia: diaDe(agora, cfg).chave };
  } catch {
    return base();
  }
}

// `amostra` = { agora (ms), objetivo }. Sem amostra anterior válida, mudança de
// dia, relógio para trás ou lacuna > 5 min, nada é somado; a marca é atualizada.
function registrar(estado, amostra, config) {
  try {
    const cfg = lerConfig(config);
    const s = sanear(estado);
    if (!amostra || typeof amostra !== 'object' || Array.isArray(amostra)) return s;
    const agora = Object.hasOwn(amostra, 'agora') ? amostra.agora : undefined;
    const bruto = Object.hasOwn(amostra, 'objetivo') ? amostra.objetivo : undefined;
    if (!tempoValido(agora)) return s;

    const objetivo = OBJETIVOS.includes(bruto) ? bruto : null;
    const { chave } = diaDe(agora, cfg);
    if (s.dia !== chave) {
      return { versao: VERSAO, dia: chave, acumulado: zeros(), ultimaAmostra: agora, ultimoObjetivo: objetivo };
    }

    const acumulado = { ...s.acumulado };
    if (objetivo && s.ultimaAmostra !== null && agora >= s.ultimaAmostra) {
      let delta = agora - s.ultimaAmostra;
      if (delta <= LACUNA_MAX_MS) {
        const total = OBJETIVOS.reduce((sum, k) => sum + acumulado[k], 0);
        delta = Math.min(delta, Math.max(0, DIA_MS - total));
        if (delta > 0) acumulado[objetivo] += delta;
      }
    }
    return { versao: VERSAO, dia: chave, acumulado, ultimaAmostra: agora, ultimoObjetivo: objetivo };
  } catch {
    return sanear(estado);
  }
}

function restante(estado) {
  const s = sanear(estado);
  const saida = {};
  let total = 0;
  for (const chave of OBJETIVOS) {
    saida[chave] = Math.max(0, DIA_MS - s.acumulado[chave]);
    total += s.acumulado[chave];
  }
  saida.total = Math.max(0, DIA_MS - total);
  return saida;
}

function escolherObjetivo(estado) {
  const s = sanear(estado);
  let melhor = OBJETIVOS[0], maior = -1;
  for (const chave of OBJETIVOS) {
    const falta = DIA_MS - s.acumulado[chave];
    if (falta > maior) { maior = falta; melhor = chave; }
  }
  return melhor;
}

function serializar(estado) {
  try { return JSON.stringify(sanear(estado)); } catch { return JSON.stringify(base()); }
}

function desserializar(dados) {
  try {
    if (typeof dados === 'string') {
      if (dados.length > 100000) return base();
      return sanear(JSON.parse(dados));
    }
    return sanear(dados);
  } catch {
    return base();
  }
}

module.exports = {
  OBJETIVOS, DIA_MS, LACUNA_MAX_MS, PADRAO,
  estadoInicial, registrar, restante, escolherObjetivo,
  serializar, desserializar, sanear
};
