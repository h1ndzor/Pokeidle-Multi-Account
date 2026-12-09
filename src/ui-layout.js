// Barra de cima e área da interface (index.html), que fica numa view acima das contas.
// Fechadas, as Configurações ocupam só a barra. Abertas, a interface cobre a janela inteira,
// com fundo transparente: o painel desce por cima das telas, que não mudam de tamanho.
const COMPACT_WIDTH = 1100; // Mesmo breakpoint do CSS (--toolbar-height).

function frame({ width, height, headerHidden, settingsOpen }) {
  const bar = width <= COMPACT_WIDTH ? 74 : 44;
  if (headerHidden) return { bar, top: 0, ui: null, overlay: false };
  const overlay = Boolean(settingsOpen);
  return { bar, top: bar, ui: { x: 0, y: 0, width, height: overlay ? Math.max(bar, height) : bar }, overlay };
}

const VIEW_MODES = ['grid', 'colunas'];

function normalizeViewMode(value) { return value === 'colunas' ? 'colunas' : 'grid'; }

// Divide a área sem perder pixels nas bordas, inclusive em medidas ímpares.
function slotRect({ mode, count, index, width, top, height }) {
  if (![3, 4].includes(count) || !Number.isInteger(index) || index < 0 || index >= count) throw new RangeError('Posição inválida');
  if (mode === 'colunas' || count === 3) {
    const x = Math.floor(index * width / count);
    return { x, y: top, width: Math.floor((index + 1) * width / count) - x, height };
  }
  const left = Math.floor(width / 2);
  const upper = Math.floor(height / 2);
  return { x: index % 2 ? left : 0, y: top + (index > 1 ? upper : 0),
    width: index % 2 ? width - left : left, height: index > 1 ? height - upper : upper };
}

module.exports = { frame, COMPACT_WIDTH, VIEW_MODES, normalizeViewMode, slotRect };
