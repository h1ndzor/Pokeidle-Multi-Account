// Gera tests/fixtures/objectives.json rodando o JS original. Entradas sinteticas.
const fs = require('node:fs');
const path = require('node:path');
const js = require('../../../../src/objectives');
const NULO = '__undefined__';
const agora = 1767000000000; // 2026-12-29 ~07:20 UTC
const periodos = ['diaria', 'semanal'];
const tempos = [0, 1, 43200000, 86399999, 86400000, 10800000, agora, agora + 3600000, agora - 86400000, agora + 86400000, agora + 7 * 86400000, -1000000000, 5e15, 123.45];
const periodStartCases = [];
for (const p of periodos) for (const t of tempos) periodStartCases.push({ period: p, now: t, saida: js.periodStart(p, t) });
const tarefas = [
  { id: 'a1', text: 'Pegar shiny', period: 'diaria', doneAt: 0 },
  { id: 'a2', text: 'Votar', period: 'diaria', doneAt: agora },
  { id: 'b1', text: 'Torre', period: 'semanal', doneAt: agora - 1000 },
  { id: 'b2', text: 'Ligar o modo <b>econômico</b>', period: 'semanal', doneAt: agora - 86400000 },
  { id: 'c1', text: 'x'.repeat(80), period: 'diaria', doneAt: 0 },
  { id: 'c2', text: 'x'.repeat(81), period: 'diaria', doneAt: 0 },
  { id: 'c3', text: '  texto com acento çã  ', period: 'diaria', doneAt: 0 },
  { id: 'c4', text: 'com\ntab e \x01 controle', period: 'diaria', doneAt: 0 },
  { id: 'd1', text: 'sem fechamento <b', period: 'diaria', doneAt: 0 },
  { id: 'e1', text: 'ok', period: 'diaria', doneAt: -1 },
  { id: 'e2', text: 'ok', period: 'anual', doneAt: 0 },
  { id: 'e3', text: 'ok', period: 'semanal', doneAt: 'x' },
  { id: '', text: 'ok', period: 'diaria', doneAt: 0 },
  { id: 'a'.repeat(40), text: 'ok', period: 'diaria', doneAt: 0 },
  { id: 'a'.repeat(41), text: 'ok', period: 'diaria', doneAt: 0 },
  { id: 'tem. ponto', text: 'ok', period: 'diaria', doneAt: 0 },
  { id: 'dup', text: 'primeira', period: 'diaria', doneAt: 0 },
  { id: 'dup', text: 'segunda', period: 'semanal', doneAt: 0 },
  null, 42, {}, { id: 'so-id' }, { text: 'sem id', period: 'diaria' }, { id: 'x9', period: 'diaria', doneAt: 0 }
];
const sanitizeCases = [];
for (const t of tarefas) sanitizeCases.push({ uma: t === undefined ? NULO : (t === null ? null : t), saida: js.sanitizeTasks([t]) });
sanitizeCases.push({ lista: tarefas, saida: js.sanitizeTasks(tarefas) });
sanitizeCases.push({ lista: null, saida: js.sanitizeTasks(null) });
sanitizeCases.push({ lista: 'x', saida: js.sanitizeTasks('x') });

const addErros = [];
const base = js.sanitizeTasks([{ id: 'z1', text: 'base', period: 'diaria', doneAt: 0 }]);
const tentativas = [
  { text: '', period: 'diaria' }, { text: '   ', period: 'diaria' }, { text: 'ok', period: 'bimestral' },
  { period: 'diaria' }, { text: 'ok' }, { text: 'ok', period: 'diaria' },
  { text: 'ok', period: 'diaria' }, { text: 'ok', period: 'semanal' }
];
const idsFake = [() => 'novo1', () => 'z1', () => 'z1', () => 'tem espaço', () => '', () => 'ok1', () => 'z1', () => 'z1'];
for (let i = 0; i < tentativas.length; i++) {
  const passo = { texto: tentativas[i], base: base.length };
  try { const r = js.addTask(base, tentativas[i], { makeId: idsFake[i], now: agora }); passo.saida = r; }
  catch (e) { passo.erro = e.message; }
  addErros.push(passo);
}
let cheio = [];
for (let i = 0; i < 40; i++) cheio = js.addTask(cheio, { text: 't' + i, period: 'diaria' }, { makeId: () => 'id' + i, now: agora });
const passoCheio = { texto: { text: 'vai falhar', period: 'diaria' } };
try { js.addTask(cheio, passoCheio.texto, { makeId: () => 'mais', now: agora }); } catch (e) { passoCheio.erro = e.message; }
addErros.push(passoCheio);
const passoSuffix = { texto: { text: 'ok', period: 'diaria' } };
passoSuffix.saida = js.addTask(base, passoSuffix.texto, { makeId: () => 'z1', now: agora }).map(t => t.id).join(',');
addErros.push(passoSuffix);

const toggleCases = [];
for (const id of ['z1', 'nada']) for (const done of [true, false]) {
  const passo = { id, done };
  try { passo.saida = js.toggleTask(base, id, done, { now: agora }).map(t => [t.id, t.doneAt]); }
  catch (e) { passo.erro = e.message; }
  toggleCases.push(passo);
}
const removeCases = [];
for (const id of ['z1', 'nada']) {
  const passo = { id };
  try { passo.saida = js.removeTask(base, id).map(t => t.id); } catch (e) { passo.erro = e.message; }
  removeCases.push(passo);
}
const resetsCases = tempos.map(t => ({ now: t, saida: js.nextResets(t) }));

const contas = [
  { enabled: true, inMode: true, daily: { passe: 'pendente', vote: 'pendente', torre: 'livre' } },
  { enabled: true, inMode: true, daily: { passe: 'feito', vote: 'feito', torre: 'feita' } },
  { enabled: true, inMode: false, daily: { passe: 'feito', vote: 'pendente', torre: 'andamento' } },
  { enabled: false, inMode: true, daily: { passe: 'pendente', vote: 'pendente', torre: 'feita' } },
  { enabled: true, inMode: true, daily: { passe: 'fora', vote: 'desconhecido', torre: 'desconhecida' } },
  { enabled: true, inMode: true, daily: { passe: 'desconhecida', vote: 'qualquer', torre: 'livre' } },
  { enabled: true, inMode: true }, { enabled: true, inMode: true, daily: null }, { daily: null }, {}
];
const autosCases = contas.map((uma, i) => ({ contas: [uma], saida: js.autosOf([uma]) }));
autosCases.push({ contas, saida: js.autosOf(contas) });
// autosOf lança no JS com elemento null/undefined (a.enabled de null) e com não-array; nada disso vai para a fixture.

const minhas = js.sanitizeTasks(tarefas.filter(Boolean));
const viewCases = tempos.slice(0, 8).map(t => {
  const autos = js.autosOf(contas);
  const view = js.viewOf({ tasks: minhas, autos, now: t });
  return { now: t, saida: view, hoje: js.dueToday(view) };
});
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures/objectives.json'), JSON.stringify({
  periodStart: periodStartCases, sanitize: sanitizeCases, add: addErros, toggle: toggleCases, remove: removeCases,
  resets: resetsCases, autos: autosCases, view: viewCases, tarefas: tarefas, contas: contas, agora
}) + '\n');
console.log(periodStartCases.length + sanitizeCases.length + addErros.length + toggleCases.length + removeCases.length + resetsCases.length + autosCases.length + viewCases.length + ' casos');
