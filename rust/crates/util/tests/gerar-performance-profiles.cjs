// Gera tests/fixtures/performance-profiles.json rodando o JS original. Entradas sinteticas.
const fs = require('node:fs');
const path = require('node:path');
const pp = require('../../../../src/performance-profiles.js');
const cfg = (lightMode, economy, keepAwake, memEnabled, profile) => ({ lightMode, economy, keepAwake, memory: { enabled: memEnabled }, performanceProfile: profile });
const casos = [
  cfg(false, false, false, true, 'Equilibrado'), cfg(true, true, false, true, 'Economia'),
  cfg(false, false, false, false, 'Máximo'), cfg(true, true, true, true, 'Noite'),
  cfg(true, false, false, false, 'Jogando'), cfg(true, false, false, true, 'Jogando'),
  cfg(false, false, false, true, 'Inexistente'), cfg(false, false, false, true, 'equilibrado'),
  cfg(1, false, false, true, 'Equilibrado'), cfg(false, false, false, 1, 'Equilibrado'),
  cfg(false, false, false, true, 'Economia'), { lightMode: false, economy: false, keepAwake: false, performanceProfile: 'Equilibrado' },
  cfg(true, true, true, true, null), cfg(true, true, true, false, 'Máximo')
];
const cases = [];
for (const c of casos) {
  for (const op of ['active', 'describe', 'snapshot']) {
    let out = null, erro = null, erroMsg = null;
    try { out = op === 'active' ? pp.active(c) : op === 'describe' ? pp.describe(c) : pp.snapshot(c); } catch (e) { erro = e.constructor.name; erroMsg = e.message; }
    cases.push({ op, config: c, saida: out === undefined ? null : out, erro, erroMsg });
  }
  for (const id of ['Equilibrado', 'Economia', 'Máximo', 'Noite', 'Jogando', 'Outro', null, 1]) {
    const c2 = JSON.parse(JSON.stringify(c));
    let antes = null, ret = null, erro = null, erroMsg = null;
    try { ret = pp.apply(c2, id); antes = JSON.parse(JSON.stringify(c2)); } catch (e) { erro = e.constructor.name; erroMsg = e.message; }
    cases.push({ op: 'apply', config: c, id, retorno: ret === undefined ? null : ret, configDepois: antes, erro, erroMsg });
  }
  const c3 = JSON.parse(JSON.stringify(c));
  const snap = { values: [true, false, true, false], id: 'Jogando' };
  let erro = null, erroMsg = null;
  try { pp.restore(c3, snap); } catch (e) { erro = e.constructor.name; erroMsg = e.message; }
  cases.push({ op: 'restore', config: c, snapshot: snap, configDepois: erro ? null : c3, erro, erroMsg });
}
for (const id of ['Equilibrado', 'Outro', null]) cases.push({ op: 'valid', id, valid: pp.valid(id) });
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures', 'performance-profiles.json'), JSON.stringify(cases) + '\n');
console.log(cases.length + ' casos');
