// Filtra os dados da grade e recupera a geometria do relatório na área de trabalho.
const { cardOf } = require('./light-mode');

function reportOf({ accounts, usage }) {
  const mb = usage?.total?.memory;
  return {
    accounts: accounts.filter(a => a.enabled && a.inMode).map(cardOf),
    totalMb: Number.isFinite(mb) && mb >= 0 ? Math.round(mb) : null
  };
}

// A tela principal vem primeiro. Mantém a barra de título acessível inclusive após trocar de monitor.
function normalizeBounds(saved, displays) {
  const areas = displays.map(d => d.workArea);
  const size = (n, fallback, min, max) => Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback;
  const width = size(saved?.width, 300, 260, 520), height = size(saved?.height, 260, 160, 640);
  const x = saved?.x, y = saved?.y;
  const area = Number.isInteger(x) && Number.isInteger(y) && areas.find(a =>
    x < a.x + a.width && x + width > a.x && y < a.y + a.height && y + height > a.y);
  if (!area) {
    const a = areas[0] ?? { x: 0, y: 0, width };
    return { x: a.x + Math.max(0, a.width - width), y: a.y, width, height };
  }
  return { x: Math.max(area.x, Math.min(x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(y, area.y + area.height - height)), width, height };
}

module.exports = { reportOf, normalizeBounds };
