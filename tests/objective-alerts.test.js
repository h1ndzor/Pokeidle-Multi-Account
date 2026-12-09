// Relógio fixado em Brasília; domingo é 6 de dezembro de 2026.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createObjectiveAlerts } = require('../src/objective-alerts');
const at = stamp => Date.parse('2026-12-' + stamp + ':00-03:00');
const daily = '⏳ Falta 1 hora para os objetivos do dia reiniciarem: 1 pendente.';
const weekly = '⏳ Falta 1 hora para os objetivos da semana reiniciarem: 1 pendente.';
function simulate(times, periods = ['diaria'], doneAt = []) {
  const messages = [];
  let time;
  const tasks = periods.map((period, i) => ({ period, doneAt: doneAt[i] ?? 0 }));
  const alerts = createObjectiveAlerts({ tasks: () => tasks, now: () => time, notify: text => messages.push(text) });
  for (const stamp of times) { time = at(stamp); alerts.tick(); }
  return messages;
}
test('avisa 59 minutos antes da meia-noite', () => {
  assert.deepEqual(simulate(['05T23:01']), [daily]);
});
test('não avisa 61 minutos antes', () => {
  assert.deepEqual(simulate(['05T22:59']), []);
});
test('avisa no limite de uma hora e não repete no dia', () => {
  assert.deepEqual(simulate(['05T23:00', '05T23:59']), [daily]);
});
test('volta a avisar no dia seguinte', () => {
  assert.deepEqual(simulate(['05T23:00', '06T00:00', '06T23:00']), [daily, daily]);
});
test('não avisa sem objetivos', () => {
  assert.deepEqual(simulate(['06T23:00'], []), []);
});
test('usa o plural para dois objetivos', () => {
  assert.deepEqual(simulate(['05T23:00'], ['diaria', 'diaria']), [daily.replace('1 pendente.', '2 pendentes.')]);
});
test('aviso semanal começa às 23h de sábado, não antes', () => {
  assert.deepEqual(simulate(['05T22:59'], ['semanal']), []);
  assert.deepEqual(simulate(['05T23:00'], ['semanal']), [weekly]);
});
test('aviso semanal não dispara no domingo e só volta no sábado seguinte', () => {
  assert.deepEqual(simulate(['06T00:00', '06T23:00', '12T22:59'], ['semanal']), []);
  assert.deepEqual(simulate(['05T23:00', '05T23:59', '06T00:00', '12T23:00'], ['semanal']), [weekly, weekly]);
});
test('diários e semanais geram avisos distintos no sábado', () => {
  assert.deepEqual(simulate(['05T23:00'], ['diaria', 'semanal']), [daily, weekly]);
});
test('ignora tarefa já marcada no período', () => {
  assert.deepEqual(simulate(['05T23:00'], ['diaria', 'diaria', 'semanal'], [at('05T00:00'), 0, at('02T12:00')]), [daily]);
});
