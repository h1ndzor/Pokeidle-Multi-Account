'use strict';
// Guarda do intervalo mínimo entre trocas e dos tetos por hora/dia. O estado é
// um objeto JSON puro com os carimbos das tentativas ACEITAS; `pode` só
// consulta e nunca grava — `registrarAceite` deve ser chamado depois que a
// tentativa for aceita. Relógio entra por parâmetro; relógio para trás nunca
// libera nem faz o estado andar para trás.

const VERSAO = 1;
const HORA_MS = 3600000;
const DIA_MS = 86400000;
const MAX_TEMPO = 253402300799000;
const MAX_ACEITAS = 2000;
const PADRAO = Object.freeze({
  intervaloMinimo: 600, // segundos; mínimo aceito 120, máximo 24 h
  tetoHora: 3,
  tetoDia: 12
});
const INTERVALO_MIN_S = 120, INTERVALO_MAX_S = 86400;

const tempoValido = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX_TEMPO;

function lerConfig(config) {
  const c = config && typeof config === 'object' && !Array.isArray(config) ? config : {};
  const numero = (chave, padrao, min, max) => {
    const v = Object.hasOwn(c, chave) ? c[chave] : undefined;
    if (typeof v !== 'number' || !Number.isFinite(v)) return padrao;
    return Math.min(max, Math.max(min, v));
  };
  const inteiro = (chave, padrao, min, max) => {
    const v = Object.hasOwn(c, chave) ? c[chave] : undefined;
    if (typeof v !== 'number' || !Number.isFinite(v) || !Number.isInteger(v)) return padrao;
    return Math.min(max, Math.max(min, v));
  };
  return {
    intervaloMinimo: numero('intervaloMinimo', PADRAO.intervaloMinimo, INTERVALO_MIN_S, INTERVALO_MAX_S),
    tetoHora: inteiro('tetoHora', PADRAO.tetoHora, 0, 1000),
    tetoDia: inteiro('tetoDia', PADRAO.tetoDia, 0, 10000)
  };
}

function base() { return { versao: VERSAO, aceitas: [] }; }

function sanear(estado) {
  const saida = base();
  try {
    if (!estado || typeof estado !== 'object' || Array.isArray(estado)) return saida;
    const lista = Object.hasOwn(estado, 'aceitas') ? estado.aceitas : undefined;
    if (!Array.isArray(lista)) return saida;
    const origem = lista.length > MAX_ACEITAS ? lista.slice(-MAX_ACEITAS) : lista;
    const bons = [];
    for (const t of origem) {
      if (tempoValido(t) && t !== Infinity) bons.push(t);
    }
    bons.sort((a, b) => a - b);
    saida.aceitas = bons.slice(-MAX_ACEITAS);
  } catch {
    return base();
  }
  return saida;
}

const criarEstado = () => base();
const serializar = estado => { try { return JSON.stringify(sanear(estado)); } catch { return JSON.stringify(base()); } };
function desserializar(dados) {
  try {
    if (typeof dados === 'string') {
      if (dados.length > 200000) return base();
      return sanear(JSON.parse(dados));
    }
    return sanear(dados);
  } catch {
    return base();
  }
}

// Consulta pura: { permitido, motivo, esperaMs }. motivos: 'ok', 'intervalo',
// 'tetoHora', 'tetoDia', 'invalido'. Carimbos "no futuro" (relógio voltou)
// continuam contando nas janelas e no intervalo.
function pode(estado, agora, config) {
  try {
    const cfg = lerConfig(config);
    const s = sanear(estado);
    if (!tempoValido(agora)) return { permitido: false, motivo: 'invalido', esperaMs: null };
    const a = s.aceitas;
    const ultima = a.length ? a[a.length - 1] : null;
    const intervaloMs = cfg.intervaloMinimo * 1000;
    if (ultima !== null && agora - ultima < intervaloMs) {
      return { permitido: false, motivo: 'intervalo', esperaMs: Math.max(0, intervaloMs - (agora - ultima)) };
    }
    if (cfg.tetoHora <= 0) return { permitido: false, motivo: 'tetoHora', esperaMs: null };
    const naHora = a.filter(t => agora - t < HORA_MS);
    if (naHora.length >= cfg.tetoHora) {
      const alvo = naHora[naHora.length - cfg.tetoHora];
      return { permitido: false, motivo: 'tetoHora', esperaMs: Math.max(0, alvo + HORA_MS - agora) };
    }
    if (cfg.tetoDia <= 0) return { permitido: false, motivo: 'tetoDia', esperaMs: null };
    const noDia = a.filter(t => agora - t < DIA_MS);
    if (noDia.length >= cfg.tetoDia) {
      const alvo = noDia[noDia.length - cfg.tetoDia];
      return { permitido: false, motivo: 'tetoDia', esperaMs: Math.max(0, alvo + DIA_MS - agora) };
    }
    return { permitido: true, motivo: 'ok', esperaMs: 0 };
  } catch {
    return { permitido: false, motivo: 'invalido', esperaMs: null };
  }
}

// Registra uma tentativa já aceita. Relógio para trás usa o instante da última
// aceita (não recua o carimbo). Entrada inválida devolve o estado saneado.
function registrarAceite(estado, agora, config) {
  try {
    const s = sanear(estado);
    if (!tempoValido(agora)) return s;
    const a = s.aceitas;
    const ultima = a.length ? a[a.length - 1] : null;
    const t = ultima !== null && agora < ultima ? ultima : agora;
    const lista = [...a, t].filter(x => t - x < DIA_MS).sort((x, y) => x - y);
    return { versao: VERSAO, aceitas: lista.slice(-MAX_ACEITAS) };
  } catch {
    return sanear(estado);
  }
}

module.exports = {
  PADRAO, HORA_MS, DIA_MS, INTERVALO_MIN_S, INTERVALO_MAX_S,
  criarEstado, pode, registrarAceite, serializar, desserializar, sanear
};
