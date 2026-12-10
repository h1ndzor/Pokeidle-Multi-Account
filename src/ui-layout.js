// Geometria das superfícies locais e das contas, em pixels da janela.
const COMPACT_WIDTH = 1100;

function normalizeRail(value) {
  return { collapsed: !Array.isArray(value) && value?.collapsed === true };
}
function frame({ width, height, headerHidden, settingsOpen, collapsed }) {
  const full = { x: 0, y: 0, width, height };
  if (headerHidden) return { rail: null, status: null, bar: null, ui: null, content: full, overlay: false };
  const x = Math.min(width, collapsed || width < COMPACT_WIDTH ? 56 : 208);
  const rail = { ...full, width: x };
  const right = width - x;
  const bottom = Math.min(height, 26);
  const status = { x, y: height - bottom, width: right, height: bottom };
  // A media query mede a view local, não a largura externa da janela.
  const bar = { x, y: 0, width: right, height: Math.min(status.y, right <= COMPACT_WIDTH ? 74 : 49) };
  const content = { x, y: bar.height, width: right, height: status.y - bar.height };
  return { rail, status, bar, content, ui: settingsOpen ? { ...bar, height: status.y } : bar, overlay: Boolean(settingsOpen) };
}
const VIEW_MODES = ['grid', 'colunas'];

function normalizeViewMode(value) { return value === 'colunas' ? 'colunas' : 'grid'; }

// Divide a área sem perder pixels nas bordas, inclusive em medidas ímpares.
function slotRect({ mode, count, index, width, left: offset = 0, top, height }) {
  if (![3, 4].includes(count) || !Number.isInteger(index) || index < 0 || index >= count) throw new RangeError('Posição inválida');
  if (mode === 'colunas' || count === 3) {
    const x = Math.floor(index * width / count);
    return { x: offset + x, y: top, width: Math.floor((index + 1) * width / count) - x, height };
  }
  const left = Math.floor(width / 2);
  const upper = Math.floor(height / 2);
  return { x: offset + (index % 2 ? left : 0), y: top + (index > 1 ? upper : 0),
    width: index % 2 ? width - left : left, height: index > 1 ? height - upper : upper };
}

function focusRects(content, collapsed) {
  const width = Math.min(content.width, collapsed ? 28 : Math.round(content.width / 5));
  const game = { ...content, width: content.width - width };
  return { game, column: { ...content, x: game.x + game.width, width } };
}

module.exports = { focusRects, frame, normalizeRail, COMPACT_WIDTH, VIEW_MODES, normalizeViewMode, slotRect };
