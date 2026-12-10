// Regras dos objetivos com relógio fixo, sem Electron.
const test = require('node:test');
const assert = require('node:assert/strict');
const o = require('../src/objectives');
const now = Date.parse('2026-12-09T12:00:00Z');
const task = { id: 'a', text: 'Teste', period: 'diaria', doneAt: 0 };
const deps = { now, makeId: () => 'a' };
for (const value of [null, {}, 'lixo', [null, 42], [{ ...task, id: '!' }], [{ ...task, doneAt: '0' }], [{ ...task, doneAt: Infinity }], [{ ...task, period: 'mes' }], [{ ...task, text: 1 }]]) {
  test('Descarta dados inválidos: ' + JSON.stringify(value), () => assert.deepEqual(o.sanitizeTasks(value), []));
}
test('Limpa tags e controles', () => assert.equal(o.sanitizeTasks([{ ...task, text: ' <b>Oi</b>\u0000 ' }])[0].text, 'Oi'));
test('Descarta ids repetidos', () => assert.equal(o.sanitizeTasks([task, task]).length, 1));
test('Limita a quarenta', () => assert.equal(o.sanitizeTasks(Array.from({ length: 41 }, (_, i) => ({ ...task, id: String(i) }))).length, 40));
for (const [period, instant, expected] of [
  ['diaria', '2026-12-09T02:59:59Z', '2026-12-08T03:00:00Z'],
  ['diaria', '2026-12-09T03:00:00Z', '2026-12-09T03:00:00Z'],
  ['semanal', '2026-12-05T23:59:59-03:00', '2026-11-29T03:00:00Z'],
  ['semanal', '2026-12-06T00:00:00-03:00', '2026-12-06T03:00:00Z'],
  ['semanal', '2027-01-01T12:00:00Z', '2026-12-27T03:00:00Z']
]) test('Início em Brasília ' + instant + period, () => assert.equal(o.periodStart(period, Date.parse(instant)), Date.parse(expected)));
test('Virada semanal mantém UTC−3 fixo no início histórico do horário de verão', () => {
  // Em 04/11/2018, São Paulo adiantou o relógio à meia-noite.
  const before = Date.parse('2018-11-04T02:59:59Z');
  const reset = Date.parse('2018-11-04T03:00:00Z');
  assert.equal(o.periodStart('semanal', before), Date.parse('2018-10-28T03:00:00Z'));
  assert.equal(o.nextResets(before).find(r => r.id === 'semana').at, reset);
  assert.equal(o.periodStart('semanal', reset), reset);
  assert.equal(o.nextResets(reset).find(r => r.id === 'semana').at, Date.parse('2018-11-11T03:00:00Z'));
});
test('Objetivo semanal salvo conserva a marcação até a virada de domingo', () => {
  const before = Date.parse('2026-12-05T23:59:59-03:00');
  const reset = before + 1000;
  const [saved] = o.sanitizeTasks([{ ...task, period: 'semanal', doneAt: before }]);
  assert.equal(o.isDone(saved, before), true);
  assert.equal(o.isDone(saved, reset), false);
  assert.equal(saved.doneAt, before);
});
for (const period of o.PERIODS) test('Reinicia automaticamente ' + period, () => {
  const marked = { ...task, period, doneAt: now };
  assert.equal(o.isDone(marked, now), true);
  assert.equal(o.isDone(marked, now + (period === 'diaria' ? 1 : 7) * 86400000), false);
});
test('Adiciona sem mutar e garante ids únicos com gerador constante', () => {
  const tasks = [task];
  const result = o.addTask(tasks, task, deps);
  assert.equal(tasks.length, 1);
  assert.notEqual(result[1].id, task.id);
  assert.equal(result[1].doneAt, 0);
});
test('Rejeita texto vazio e longo', () => {
  for (const text of ['', ' ', 'a'.repeat(81)]) assert.throws(() => o.addTask([], { ...task, text }, deps), /Escreva o objetivo/);
});
test('Rejeita período inválido', () => assert.throws(() => o.addTask([], { ...task, period: 'mes' }, deps), /Período inválido/));
test('Rejeita a tarefa 41', () => assert.throws(() => o.addTask(Array(40).fill(task), task, deps), /Limite de 40/));
test('Marca e desmarca sem mutar', () => {
  const marked = o.toggleTask([task], 'a', true, deps);
  assert.equal(marked[0].doneAt, now);
  assert.equal(task.doneAt, 0);
  assert.equal(o.toggleTask(marked, 'a', false, deps)[0].doneAt, 0);
  assert.equal(marked[0].doneAt, now);
});
test('Remove sem mutar', () => {
  const tasks = [task];
  assert.deepEqual(o.removeTask(tasks, 'a'), []);
  assert.equal(tasks.length, 1);
});
test('Rejeita ids inexistentes', () => {
  assert.throws(() => o.removeTask([], 'x'), /Objetivo não encontrado/);
  assert.throws(() => o.toggleTask([], 'x', true, deps), /Objetivo não encontrado/);
});
for (const [instant, tower] of [
  ['2026-12-09T20:59:59Z', '2026-12-09T21:00:00Z'],
  ['2026-12-09T21:00:01Z', '2026-12-10T21:00:00Z']
]) test('Ordena próximos reinícios ' + instant, () => {
  const resets = o.nextResets(Date.parse(instant));
  assert.equal(resets.find(r => r.id === 'torre').at, Date.parse(tower));
  assert.equal(resets.find(r => r.id === 'passe').at, Date.parse('2026-12-10T03:00:00Z'));
  assert.equal(resets.find(r => r.id === 'semana').at, Date.parse('2026-12-13T03:00:00Z'));
  assert.deepEqual(resets.map(r => r.at), resets.map(r => r.at).sort((a, b) => a - b));
});
test('Conta tarefas próprias sem automáticos', () => {
  const v = o.viewOf({ tasks: [{ ...task, doneAt: now }], autos: [], now });
  assert.equal(v.diaria.done, 1); assert.equal(v.diaria.total, 1); assert.equal(v.semanal.total, 0);
});
test('Conta completos e omite automáticos vazios', () => {
  const v = o.viewOf({ tasks: [task], autos: [{ id: 'passe', done: 2, total: 2 }, { id: 'vote', done: 0, total: 0 }], now });
  assert.equal(v.diaria.done, 1); assert.equal(v.diaria.total, 2); assert.equal(v.diaria.items[0].own, false);
});
test('Ignora contas desligadas e fora do modo', () => {
  const daily = { passe: 'feito', vote: 'feito', torre: 'feita' };
  const autos = o.autosOf([{ enabled: true, inMode: true, daily }, { enabled: false, inMode: true, daily }, { enabled: true, inMode: false, daily }]);
  for (const a of autos) { assert.equal(a.total, 1); assert.equal(a.done, 1); assert.equal(a.complete, true); }
});
test('Ignora fora e desconhecidos sem transformar outros estados em feito', () => {
  const autos = o.autosOf([
    { enabled: true, inMode: true, daily: { passe: 'fora', vote: 'desconhecido', torre: 'desconhecida' } },
    { enabled: true, inMode: true, daily: { passe: 'pendente', vote: 'pendente', torre: 'andamento' } }
  ]);
  for (const a of autos) { assert.equal(a.total, 1); assert.equal(a.done, 0); }
});

test('Torre conta apenas livre andamento e feita', () => {
  const states = ['livre', 'andamento', 'feita', 'sem-tokens', 'fechada', 'desconhecida'];
  const result = require('../src/objectives').autosOf(states.map(torre => ({ enabled: true, inMode: true, daily: { torre } }))).find(item => item.id === 'torre');
  assert.equal(result.total, 3);
  assert.equal(result.done, 1);
});

test('selo soma semanais pendentes só no último dia da semana do jogo', () => {
  const { dueToday, viewOf } = require('../src/objectives');
  const tasks = [{ id: 'd', period: 'diaria' }, { id: 's', period: 'semanal' }];
  const due = date => dueToday(viewOf({ tasks, autos: [], now: Date.parse(date) }));
  assert.equal(due('2026-12-11T15:00:00Z'), 1);
  assert.equal(due('2026-12-12T15:00:00Z'), 2);
  assert.equal(due('2026-12-13T03:00:00Z'), 1);
});
