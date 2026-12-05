// Relógio do jogo: o PokeIdle conta os dias pelo horário de Brasília (UTC−3, sem horário de verão).
// O Passe de Batalha vira à meia-noite; a Torre Eterna renova às 18:00.

const BRT = 3 * 3600000;
const HOUR = 3600000;
const TORRE_RESET_HOUR = 18;

const brt = ms => new Date(Number(ms) - BRT);
// Dia (AAAA-MM-DD) em Brasília: é o dia do Passe.
const dayKey = ms => brt(ms).toISOString().slice(0, 10);
// Hora do dia em Brasília, com fração (16.5 = 16:30).
const hourOf = ms => { const d = brt(ms); return d.getUTCHours() + d.getUTCMinutes() / 60; };
// "Dia da Torre": começa às 18:00 e vai até as 18:00 do dia seguinte. Leva o nome do dia em que começou.
const torreDayKey = ms => dayKey(Number(ms) - TORRE_RESET_HOUR * HOUR);
// Próxima renovação da Torre (18:00 de Brasília), em ms.
function nextTorreReset(ms) {
  const d = brt(ms);
  let reset = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), TORRE_RESET_HOUR) + BRT;
  if (reset <= Number(ms)) reset += 24 * HOUR;
  return reset;
}

module.exports = { dayKey, hourOf, torreDayKey, nextTorreReset, TORRE_RESET_HOUR };
