// Filtra os dados da grade e recupera a geometria do relatório na área de trabalho.
const { cardOf } = require('./light-mode');
const { MINI_HEIGHT, miniWidth } = require('./mini-report');

function reportOf({ accounts, usage }) {
  const mb = usage?.total?.memory;
  return {
    accounts: accounts.filter(a => a.enabled && a.inMode).map(cardOf),
    totalMb: Number.isFinite(mb) && mb >= 0 ? Math.round(mb) : null
  };
}

// A tela principal vem primeiro. Mantém a barra de título acessível inclusive após trocar de monitor.
// A marca saved.mini distingue o tamanho salvo de cada modo; x/y continuam no mesmo reportBounds.
function normalizeBounds(saved, displays, mode = {}) {
  const mini = mode.mini === true, areas = displays.map(d => d.workArea);
  const sameMode = mini ? saved?.mini === true : saved?.mini !== true;
  const size = (n, fallback, min, max) => Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback;
  const desiredWidth = mini ? miniWidth(mode.accounts) : size(sameMode ? saved?.width : undefined, 300, 260, 520);
  const desiredHeight = mini ? MINI_HEIGHT : size(sameMode ? saved?.height : undefined, 260, 160, 640);
  const x = saved?.x, y = saved?.y;
  const intersects = a => Number.isInteger(x) && Number.isInteger(y) &&
    x < a.x + a.width && x + desiredWidth > a.x && y < a.y + a.height && y + desiredHeight > a.y;
  const found = areas.find(intersects), area = found ?? areas[0] ?? { x: 0, y: 0, width: desiredWidth, height: desiredHeight };
  // Na faixa, a largura calculada também cede para um monitor estreito: nenhuma parte fica fora da área útil.
  const width = mini ? Math.min(desiredWidth, area.width) : desiredWidth;
  const height = mini ? Math.min(desiredHeight, area.height) : desiredHeight;
  if (!found) return { x: area.x + Math.max(0, area.width - width), y: area.y, width, height };
  return { x: Math.max(area.x, Math.min(x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(y, area.y + area.height - height)), width, height };
}

module.exports = { reportOf, normalizeBounds };
