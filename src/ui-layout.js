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

module.exports = { frame, COMPACT_WIDTH };
