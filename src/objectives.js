// Objetivos próprios reiniciam por período; automáticos refletem as diárias existentes.
const { nextTorreReset } = require('./game-clock');
const PERIODS = ['diaria', 'semanal'];
const MAX_TASKS = 40;
const MAX_TEXT = 80;
// Virada semanal em Brasília (UTC−3 fixo): dia 0 = domingo, hora 0 = meia-noite. Horário a confirmar.
const WEEK_RESET = { day: 0, hour: 0 };
const DAY = 86400000;
const BRT = 10800000;
const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,40}$/.test(id);
const clean = text => typeof text === 'string' ? text.replace(/<[^>]*>/g, '').replace(/[\x00-\x1f\x7f-\x9f]/g, '').trim() : '';
function sanitizeTasks(saved) {
  const result = [], ids = new Set();
  if (!Array.isArray(saved)) return result;
  for (const task of saved) {
    if (!task || !validId(task.id) || ids.has(task.id) || !PERIODS.includes(task.period) || !Number.isFinite(task.doneAt) || task.doneAt < 0) continue;
    const text = clean(task.text);
    if (!text || text.length > MAX_TEXT) continue;
    result.push({ id: task.id, text, period: task.period, doneAt: task.doneAt }); ids.add(task.id);
    if (result.length === MAX_TASKS) break;
  }
  return result;
}
function periodStart(period, now) {
  const hourOffset = period === 'semanal' ? WEEK_RESET.hour * 3600000 : 0;
  const localDay = Math.floor((now - BRT - hourOffset) / DAY) * DAY;
  const daysSinceStart = period === 'semanal' ? (new Date(localDay).getUTCDay() - WEEK_RESET.day + 7) % 7 : 0;
  return localDay - daysSinceStart * DAY + BRT + hourOffset;
}
const isDone = (task, now) => task.doneAt >= periodStart(task.period, now);
function addTask(tasks, value, { makeId, now }) {
  const text = clean(value.text);
  if (!text || text.length > MAX_TEXT) throw new Error('Escreva o objetivo (até 80 letras).');
  if (!PERIODS.includes(value.period)) throw new Error('Período inválido.');
  if (tasks.length >= MAX_TASKS) throw new Error('Limite de 40 objetivos.');
  const base = makeId();
  if (!validId(base)) throw new Error('Identificador inválido.');
  let id = base, suffix = 0;
  // Mesmo um gerador falso constante mantém os identificadores únicos, sem laço infinito.
  while (tasks.some(task => task.id === id)) id = `${base.slice(0, 35)}_${++suffix}`;
  return [...tasks, { id, text, period: value.period, doneAt: 0 }];
}
function toggleTask(tasks, id, done, { now }) {
  if (!tasks.some(task => task.id === id)) throw new Error('Objetivo não encontrado.');
  return tasks.map(task => task.id === id ? { ...task, doneAt: done ? now : 0 } : task);
}
function removeTask(tasks, id) {
  if (!tasks.some(task => task.id === id)) throw new Error('Objetivo não encontrado.');
  return tasks.filter(task => task.id !== id);
}
function nextResets(now) {
  return [
    { id: 'passe', label: 'Passe de Batalha', at: periodStart('diaria', now) + DAY },
    { id: 'torre', label: 'Torre e prêmio do Boss', at: nextTorreReset(now) },
    { id: 'semana', label: 'Virada semanal', at: periodStart('semanal', now) + 7 * DAY }
  ].sort((a, b) => a.at - b.at);
}
function autosOf(accounts) {
  // renderer.js: dailyLabels/pendingDaily; torre-auto.js: dayState. Só feita é concluída;
  // Só contas disponíveis, em andamento ou feitas participam do total da Torre.
  return [['passe', 'Pegar o Passe de Batalha'], ['vote', 'Votar no IdleHub'], ['torre', 'Entrar na Torre']].map(([id, text]) => {
    const eligible = accounts.filter(a => a.enabled && a.inMode && a.daily?.[id] && (id === 'torre' ? ['livre', 'andamento', 'feita'].includes(a.daily[id]) : !['fora', 'desconhecido', 'desconhecida'].includes(a.daily[id])));
    const done = eligible.filter(a => a.daily[id] === (id === 'torre' ? 'feita' : 'feito')).length;
    return { id, text, done, total: eligible.length, complete: eligible.length > 0 && done === eligible.length, own: false };
  });
}
function viewOf({ tasks, autos, now }) {
  const view = { resets: nextResets(now) };
  for (const period of PERIODS) {
    const items = period === 'diaria' ? autos.filter(a => a.total > 0).map(a => ({ ...a, complete: a.done === a.total, own: false })) : [];
    items.push(...tasks.filter(t => t.period === period).map(t => ({ id: t.id, text: t.text, done: isDone(t, now), own: true })));
    view[period] = { items, done: items.filter(i => i.own ? i.done : i.complete).length, total: items.length };
  }
  return view;
}
// A tarefa semanal também vence hoje quando a virada coincide com o fim do dia do jogo.
function dueToday(view) {
  const end = view.resets.find(r => r.id === 'passe').at;
  const weekly = view.resets.find(r => r.id === 'semana').at <= end;
  const pending = period => period.total - period.done;
  return pending(view.diaria) + (weekly ? pending(view.semanal) : 0);
}
module.exports = { dueToday, PERIODS, MAX_TASKS, MAX_TEXT, sanitizeTasks, periodStart, isDone, addTask, toggleTask, removeTask, nextResets, viewOf, autosOf };
