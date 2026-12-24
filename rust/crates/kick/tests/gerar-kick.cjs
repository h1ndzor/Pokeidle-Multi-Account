// Gera tests/fixtures/kick_priority.json rodando o JS original. Entradas sintéticas.
const fs = require('node:fs');
const path = require('node:path');
const { validPriority, chooseLive } = require('../../../../src/kick-priority');
const lists = [null, 1, 'ab', {}, [], ['ab'], ['a'], ['a'.repeat(25)], ['a'.repeat(26)], ['aa', 'aa'], ['A1'], ['ab\n'], ['áa'],
  ['a.b'], ['a b'], [12], [null], ['beta', 'alpha'], ['offline', 'beta'], ['offline'], ['../beta'], ['_c-2', 'ab'],
  Array.from({ length: 10 }, (_, i) => 'canal_' + i), Array.from({ length: 11 }, (_, i) => 'ch' + i)];
const lives = [[], ['popular', 'Beta', 'alpha'], ['BETA', 'beta'], ['Ábc', 'popular', 'canal_9']];
const cases = [];
for (const list of lists) for (const names of lives) {
  const eligible = names.map(name => ({ name }));
  const chosen = chooseLive(eligible, list);
  cases.push({ list, names, valid: validPriority(list), chosen: chosen === undefined ? null : eligible.indexOf(chosen) });
}
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures', 'kick_priority.json'), JSON.stringify(cases) + '\n');
console.log(cases.length + ' casos');
