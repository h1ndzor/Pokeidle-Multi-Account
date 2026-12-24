// Gera tests/fixtures/hidden-economy.json rodando o JS original. Entradas sinteticas.
const fs = require('node:fs');
const path = require('node:path');
const { normalize, shouldHide, apply } = require('../../../../src/hidden-economy.js');
const cases = [];
for (const v of [true, false, 1, 0, 'true', 'false', null, undefined, {}, []]) cases.push({ op: 'normalize', entrada: v === undefined ? null : v, normalize: normalize(v) });
for (const enabled of [true, false, 1, 'sim', null])
  for (const visible of [true, false])
    for (const minimized of [true, false])
      cases.push({ op: 'shouldHide', enabled: enabled === undefined ? null : enabled, visible, minimized, shouldHide: shouldHide(enabled, { isVisible: () => visible, isMinimized: () => minimized }) });
for (const planned of [true, false])
  for (const hide of [true, false]) {
    let got = null;
    apply({ setVisible: v => { got = v; } }, planned, hide);
    cases.push({ op: 'apply', plannedVisible: planned, hide, setVisible: got });
  }
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures', 'hidden-economy.json'), JSON.stringify(cases) + '\n');
console.log(cases.length + ' casos');
