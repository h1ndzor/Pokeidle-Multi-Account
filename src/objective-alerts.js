// Avisa uma vez por período se sobrarem objetivos próprios na última hora.
const { PERIODS, periodStart, isDone } = require('./objectives');

function createObjectiveAlerts({ tasks, now, notify }) {
  const warned = new Map();
  function tick() {
    const time = now();
    for (const period of PERIODS) {
      const start = periodStart(period, time);
      if (warned.get(period) === start || periodStart(period, time + 3600000) === start) continue;
      const count = tasks().filter(task => task.period === period && !isDone(task, time)).length;
      if (!count) continue;
      warned.set(period, start);
      const label = period === 'diaria' ? 'do dia' : 'da semana';
      notify(`⏳ Falta 1 hora para os objetivos ${label} reiniciarem: ${count} pendente${count === 1 ? '' : 's'}.`);
    }
  }
  return { tick };
}
module.exports = { createObjectiveAlerts };
