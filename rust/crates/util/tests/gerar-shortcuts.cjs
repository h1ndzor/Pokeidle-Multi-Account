// Gera tests/fixtures/shortcuts.json rodando o JS original. Entradas sinteticas.
const fs = require('node:fs');
const path = require('node:path');
const sc = require('../../../../src/shortcuts.js');
const cases = [];
cases.push({ op: 'keys', keys: sc.keys, defaults: sc.defaults });
const norm = ['Ctrl+K', 'ctrl+k', 'CTRL+K', 'Ctrl+Alt+F', 'Ctrl+Shift+A', 'Ctrl+Alt+Shift+Y', 'Ctrl+Shift+N', 'Ctrl+Shift+T', 'Ctrl+Shift+J', 'Ctrl+Shift+C', 'Ctrl+Shift+V', 'Ctrl+Alt+N', 'Ctrl+F', 'Alt+F', 'Ctrl++', 'Ctrl+BB', 'Ctrl+B', 'Ctrl+A+B', 'Ctrl+Ctrl+K', 'Ctrl+Alt+Alt+F', 'Ctrl+SHIFT+F', 'Ctrl+Alt+K', 'Ctrl+Alt+Á', '', 'Ctrl+', '+K', 'Ctrl+', 'a'.repeat(22), 'a'.repeat(23), 'Ctrl+Alt+Shift+Y', 'Control+K', 'Ctrl+Alt+M'];
for (const s of norm) cases.push({ op: 'normalize', entrada: s, normalize: sc.normalize(s) });
const pref = (over) => ({ palette: 'Ctrl+K', grid: 'Ctrl+Alt+G', columns: 'Ctrl+Alt+C', focus: 'Ctrl+Alt+F', collapse: 'Ctrl+Alt+J', painel: 'Ctrl+Alt+H', contas: 'Ctrl+Alt+N', atividade: 'Ctrl+Alt+A', ajustes: 'Ctrl+Alt+T', ultra: 'Ctrl+Alt+U', global: 'Ctrl+Alt+M', enabled: false, ...over });
const prefs = [
  pref({}), pref({ enabled: true }), pref({ palette: 'Ctrl+Alt+X' }), pref({ grid: 'Ctrl+K' }),
  pref({ palette: 'Ctrl+Alt+G' }), pref({ grid: 'Ctrl+Alt+G', columns: 'Ctrl+Alt+G' }),
  pref({ atividade: '' }), pref({ atividade: null }), pref({ atividade: 'Ctrl+K' }),
  { ...pref({}), extra: 1 }, (({ extra, ...p }) => { delete p.enabled; return p; })(pref({})),
  pref({ enabled: 'yes' }), pref({ ultra: 'ctrl+alt+u' }), pref({ global: 'Ctrl+Alt+X', atividade: 'Ctrl+Alt+X' })
];
for (const p of prefs) cases.push({ op: 'valid', entrada: p, valid: sc.valid(p) });
for (const [key, ctrl, alt, shift, meta] of [['K', 1, 0, 0, 0], ['K', 1, 1, 0, 0], ['k', 1, 0, 1, 0], ['N', 1, 0, 1, 0], ['F', 1, 0, 0, 0], ['F', 0, 1, 0, 0], ['Y', 1, 1, 1, 0], ['K', 0, 0, 0, 1], ['K', 0, 0, 0, 0], ['BB', 1, 0, 0, 0], ['Á', 1, 0, 0, 0], [5, 1, 0, 0, 0]])
  cases.push({ op: 'chord', key, ctrl: !!ctrl, alt: !!alt, shift: !!shift, meta: !!meta, chord: sc.chord(key, !!ctrl, !!alt, !!shift, !!meta) });
for (const p of [pref({}), pref({ grid: 'Ctrl+Alt+M', global: 'Ctrl+Alt+G' }), pref({ enabled: true })])
  for (const combo of ['Ctrl+K', 'Ctrl+Alt+M', 'Ctrl+Alt+G', 'Ctrl+Alt+Z'])
    cases.push({ op: 'localAction', pref: p, combo, localAction: sc.localAction(p, combo) });
for (const s of ['Ctrl+K', 'ctrl+alt+f', 'Ctrl+Shift+N', 'Ctrl+B', null]) cases.push({ op: 'accelerator', entrada: s, accelerator: sc.accelerator(s) });
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures', 'shortcuts.json'), JSON.stringify(cases) + '\n');
console.log(cases.length + ' casos');
