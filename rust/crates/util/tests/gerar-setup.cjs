// Gera tests/fixtures/setup.json rodando o JS original. Entradas sinteticas.
const fs = require('node:fs');
const path = require('node:path');
const { completed, draft, changes } = require('../../../../src/setup.js');
const acc = (id, manualEnabled, name, color) => ({ id, manualEnabled, name, color: color || '#' + (id + 1) + (id + 2) + (id + 3) + 'abc'.slice(0, 3) });
const state = (accountCount, manual, names, alerts, autoRecover, profile) => ({
  accounts: manual.map((m, i) => acc(i, m, names[i])),
  accountCount, alerts, autoRecover, profile
});
const cases = [];
for (const [exists, saved] of [[true, { setupDone: true }], [true, {}], [true, { setupDone: false }], [true, { setupDone: 0 }], [true, { setupDone: null }], [true, null], [false, { setupDone: true }], [false, { setupDone: false }], [true, { setupDone: 1 }]]) {
  const s = saved === null ? null : saved;
  cases.push({ op: 'completed', exists, saved: s, completed: completed(exists, s) });
}
const estados = [
  state(4, [true, true, true, true], ['Um', 'Dois', 'Três', 'Quatro'], true, true, 'equilibrado'),
  state(2, [true, true, false, false], ['Um', 'Dois', 'Três', 'Quatro'], false, false, null),
  state(3, [true, false, true, true], ['Ana', 'Bia', 'Clara', 'Duda'], true, false, 'máximo'),
  state(0, [false, false, false, false], ['', '', '', ''], false, true, null),
  state(4, [false, false, false, false], ['Um', 'Dois', 'Três', 'Quatro'], true, true, 'equilibrado')
];
for (const s of estados) cases.push({ op: 'draft', state: s, draft: draft(s) });
const data = (order, count, names, alerts, profile) => ({ order, count, names, alerts, profile });
const mudancas = [
  { st: estados[0], dt: data([0, 1, 2, 3], 4, ['Um', 'Dois', 'Três', 'Quatro'], true, 'equilibrado') },
  { st: estados[0], dt: data([3, 2, 1, 0], 4, ['Um', 'Dois', 'Três', 'Quatro'], true, 'equilibrado') },
  { st: estados[0], dt: data([0, 1, 2], 3, ['Um', 'Dois', 'Três', 'Quatro'], true, 'equilibrado') },
  { st: estados[0], dt: data([0, 1, 2, 3], 4, ['Um', '  Dois  ', 'Três', 'Quatro'], false, 'máximo') },
  { st: estados[0], dt: data([0, 1, 3, 2], 4, ['Um', 'Dois', 'Três', 'Quatro'], true, null) },
  { st: estados[1], dt: data([2, 3, 0, 1], 3, ['Um', 'Dois', 'Três', 'Quatro'], false, 'jogando') },
  { st: estados[1], dt: data([0, 1, 2, 3], 4, ['Um', 'Dois', 'Três', 'Quatro'], false, null) },
  { st: estados[2], dt: data([0, 2, 3, 1], 2, ['Ana', 'Bia', 'Clara', 'Duda'], true, 'máximo') },
  { st: estados[2], dt: data([0, 1, 2], 3, ['Ana', 'Bia', 'Nova', 'Duda'], true, 'máximo') },
  { st: estados[3], dt: data([], 0, ['', '', '', ''], false, null) },
  { st: estados[4], dt: data([1, 0, 2, 3], 4, ['Um', 'Dois', '  ', 'Quatro'], true, 'equilibrado') }
];
for (const { st, dt } of mudancas) {
  const stc = JSON.parse(JSON.stringify(st));
  cases.push({ op: 'changes', state: st, data: dt, changes: changes(stc, dt) });
}
{
  const s3 = { accounts: [acc(0, true, 'A'), acc(1, true, 'B'), acc(2, true, 'C')], accountCount: 3, alerts: true, autoRecover: false, profile: null };
  const d3 = data([0, 1, 2], 3, ['A', 'B', 'C'], true, null);
  let erro = null, out = null;
  try { out = changes(s3, d3); } catch (e) { erro = e.constructor.name; }
  cases.push({ op: 'changes', state: s3, data: d3, changes: out, erro });
}
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures', 'setup.json'), JSON.stringify(cases) + '\n');
console.log(cases.length + ' casos');
