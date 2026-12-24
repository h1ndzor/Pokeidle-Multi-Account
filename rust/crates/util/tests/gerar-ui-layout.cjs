// Gera tests/fixtures/ui-layout.json rodando o JS original. Entradas sinteticas.
const fs = require('node:fs');
const path = require('node:path');
const ul = require('../../../../src/ui-layout.js');
const cases = [];
cases.push({ op: 'constantes', COMPACT_WIDTH: ul.COMPACT_WIDTH, VIEW_MODES: ul.VIEW_MODES });
const rails = [{ collapsed: true }, { collapsed: false }, {}, null, [], 'x', 1, { collapsed: 1 }, { collapsed: true, extra: 2 }, undefined];
for (const r of rails) cases.push({ op: 'normalizeRail', entrada: r === undefined ? null : r, normalizeRail: ul.normalizeRail(r) });
for (const v of ['colunas', 'grid', null, 'Colunas', 'compacto', '', 0]) cases.push({ op: 'normalizeViewMode', entrada: v, normalizeViewMode: ul.normalizeViewMode(v) });
const frames = [
  { width: 2048, height: 1200, headerHidden: false, settingsOpen: false, collapsed: false },
  { width: 2048, height: 1200, headerHidden: true, settingsOpen: false, collapsed: false },
  { width: 2048, height: 1200, headerHidden: false, settingsOpen: true, collapsed: false },
  { width: 1100, height: 800, headerHidden: false, settingsOpen: false, collapsed: false },
  { width: 1099, height: 800, headerHidden: false, settingsOpen: false, collapsed: false },
  { width: 800, height: 600, headerHidden: false, settingsOpen: false, collapsed: false },
  { width: 800, height: 600, headerHidden: false, settingsOpen: false, collapsed: true },
  { width: 56, height: 100, headerHidden: false, settingsOpen: false, collapsed: false },
  { width: 0, height: 0, headerHidden: false, settingsOpen: false, collapsed: false },
  { width: 0, height: 10, headerHidden: false, settingsOpen: false, collapsed: true },
  { width: 2000, height: 26, headerHidden: false, settingsOpen: false, collapsed: false },
  { width: 2000, height: 25, headerHidden: false, settingsOpen: false, collapsed: false },
  { width: 2000, height: 1, headerHidden: false, settingsOpen: true, collapsed: false },
  { width: 1000, height: 500, headerHidden: 1, settingsOpen: 0, collapsed: 1 }
];
for (const f of frames) cases.push({ op: 'frame', entrada: f, frame: ul.frame(f) });
const slots = [];
for (const count of [3, 4]) for (const index of [0, 1, 2, 3, -1, 5, 1.5]) for (const width of [100, 101, 1024])
  slots.push({ mode: 'grid', count, index, width, top: 0, height: 50 });
for (const mode of ['grid', 'colunas', 'x']) for (const count of [3, 4]) for (const index of [0, 1, 2, 3])
  slots.push({ mode, count, index, width: 101, left: 10, top: 7, height: 101 });
for (const s of slots) {
  let out, erro = null;
  try { out = ul.slotRect(s); } catch (e) { erro = e.constructor.name; out = null; }
  cases.push({ op: 'slotRect', entrada: s, slotRect: out, erro });
}
const contents = [
  { x: 56, y: 49, width: 1992, height: 725, collapsed: false },
  { x: 56, y: 49, width: 1992, height: 725, collapsed: true },
  { x: 0, y: 0, width: 100, height: 100, collapsed: false },
  { x: 0, y: 0, width: 101, height: 100, collapsed: false },
  { x: 0, y: 0, width: 105, height: 100, collapsed: false },
  { x: 0, y: 0, width: 138, height: 100, collapsed: false },
  { x: 0, y: 0, width: 140, height: 100, collapsed: false },
  { x: 0, y: 0, width: 20, height: 100, collapsed: true },
  { x: 0, y: 0, width: 139, height: 100, collapsed: true }
];
for (const c of contents) cases.push({ op: 'focusRects', entrada: c, focusRects: ul.focusRects(c, c.collapsed) });
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures', 'ui-layout.json'), JSON.stringify(cases) + '\n');
console.log(cases.length + ' casos');
