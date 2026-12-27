// Torre Eterna do dia: só o que dá para saber pelas mensagens que o jogo já manda, e um lembrete por conta.
//
// O app não abre a janela da Torre, não entra, não troca pokémon, não escolhe vantagem e não recarrega a conta. Se a conta passou
// pela Torre com o app aberto, a de hoje conta como feita; senão o app não sabe dizer, e o lembrete diz isso.

const { torreDayKey, nextTorreReset } = require('./game-clock');

const HOUR_MS = 3600000;
const REMIND_HOUR = 16; // lembrete padrão: 2 h antes da renovação das 18h
const validHour = hour => Number.isInteger(hour) && hour >= 0 && hour <= 23;
// Horário escolhido (0 a 23, de Brasília) contado a partir da renovação: 18 = 0 h depois, 16 = 22 h depois.
const hoursAfterReset = hour => (hour - 18 + 24) % 24;

// accounts(): contas abertas ({ id }). settings(id): { remind, remindHour }. done: { get(id), set(id, dia) } (dia da Torre já visto,
// salvo). remind(ids, texto): lembrete (notificação).
function createTorreDia({ accounts, settings, done, remind = () => {}, now = Date.now }) {
  const games = new Map(), reminded = new Map();
  const inTower = id => Boolean(games.get(id)?.tower());
  const see = id => { if (inTower(id)) { const day = torreDayKey(now()); if (done.get(id) !== day) done.set(id, day); } };
  function tick() {
    const t = now(), day = torreDayKey(t), since = t - (nextTorreReset(t) - 24 * HOUR_MS), pending = [];
    for (const { id } of accounts()) {
      if (!games.has(id)) continue;
      see(id);
      const { remind: on, remindHour } = settings(id) ?? {};
      if (on === false || reminded.get(id) === day || since < hoursAfterReset(validHour(remindHour) ? remindHour : REMIND_HOUR) * HOUR_MS) continue;
      reminded.set(id, day);
      if (done.get(id) !== day) pending.push(id);
    }
    if (pending.length) remind(pending, '🗼 O app não viu a Torre de hoje ser feita (renova às 18:00)');
  }
  return {
    observe(id, game) { games.set(id, game); see(id); },
    tick,
    // Para a lista de diárias: andamento | feita | desconhecida.
    dayState: id => inTower(id) ? 'andamento' : done.get(id) === torreDayKey(now()) ? 'feita' : 'desconhecida',
    forget(id) { games.delete(id); }
  };
}

module.exports = { createTorreDia, validHour, REMIND_HOUR };
