// Gera tests/fixtures/objective_alerts.json rodando o JS original. Entradas sinteticas.
const fs = require('node:fs');
const path = require('node:path');
const { createObjectiveAlerts } = require('../../../../src/objective-alerts');
const agora = 1767000000000;
const cenarios = [
  { nome: 'diaria-na-ultima-hora', ticks: [
    { t: agora + 35 * 60000, tarefas: [{ period: 'diaria', doneAt: 0 }] },
    { t: agora + 30 * 60000, tarefas: [{ period: 'diaria', doneAt: 0 }] },
    { t: agora + 10 * 60000, tarefas: [{ period: 'diaria', doneAt: 0 }] },
    { t: agora + 5 * 60000, tarefas: [{ period: 'diaria', doneAt: agora + 3500000 }] }
  ] },
  { nome: 'semanal', ticks: [
    { t: agora + 59 * 60000, tarefas: [{ period: 'semanal', doneAt: 0 }] },
    { t: agora + 59 * 60000, tarefas: [{ period: 'semanal', doneAt: 0 }] },
    { t: agora + 61 * 60000, tarefas: [{ period: 'semanal', doneAt: 0 }] }
  ] },
  { nome: 'sem-pendentes', ticks: [
    { t: agora + 59 * 60000, tarefas: [] },
    { t: agora + 59 * 60000, tarefas: [{ period: 'diaria', doneAt: agora }] },
    { t: agora + 59 * 60000, tarefas: [{ period: 'diaria', doneAt: agora + 100 }] }
  ] },
  { nome: 'duas', ticks: [
    { t: agora + 59 * 60000, tarefas: [{ period: 'diaria', doneAt: 0 }, { period: 'semanal', doneAt: 0 }] }
  ] }
];
const casos = cenarios.map(c => {
  const avisos = [];
  const alerts = createObjectiveAlerts({ tasks: () => c.ticks[0].tarefas, now: () => 0, notify: (m) => avisos.push(m) });
  // cada tick troca as tarefas e o relógio
  const lista = [];
  for (const tick of c.ticks) {
    const uma = createObjectiveAlerts({ tasks: () => tick.tarefas, now: () => tick.t, notify: (m) => lista.push(m) });
    // estado precisa persistir; usar o mesmo objeto: recriar não serve. Estratégia: injetar relógio mutável.
  }
  const mut = { tarefas: [], t: 0 };
  const alerta = createObjectiveAlerts({ tasks: () => mut.tarefas, now: () => mut.t, notify: (m) => lista.push(m) });
  for (const tick of c.ticks) { mut.tarefas = tick.tarefas; mut.t = tick.t; alerta.tick(); }
  return { nome: c.nome, ticks: c.ticks.map(x => ({ t: x.t, tarefas: x.tarefas })), avisos: lista };
});
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures/objective_alerts.json'), JSON.stringify({ casos }) + '\n');
console.log(casos.length + ' cenarios, ' + casos.reduce((n, c) => n + c.ticks.length, 0) + ' ticks');
