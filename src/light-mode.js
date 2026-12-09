// Planeja o grid sem efeitos colaterais; o modo leve só liga com true.
// Cartões recebem apenas campos escalares permitidos, nunca o estado completo.
(() => {
const { pulseOf } = typeof module === 'undefined' ? window.PokePulse : require('./pulse');
const normalizeLight = value => value === true;
const normalizePinned = value => Array.isArray(value) && value.length === 4
  ? Array.from(value, flag => flag === true) : [false, false, false, false];
const integer = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
// Remove marcação e controles; a interface deve renderizar estes textos com textContent.
const plain = (value, limit = 60) => typeof value === 'string'
  ? value.replace(/<[^>]*>/g, '').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, limit) : '';

function planGrid({ light, order, enabled, focus, pinned }) {
  const available = [...new Set(order)].filter(id => enabled(id));
  const selected = available.includes(focus) ? focus : null;
  if (!normalizeLight(light)) return { draw: available, cards: [], focus: selected };
  const effective = selected ?? available[0] ?? null;
  const flags = normalizePinned(pinned);
  const draw = available.filter(id => id === effective || flags[id]);
  return { draw, cards: available.filter(id => !draw.includes(id)), focus: effective };
}

function cardOf({ id, name, color, state }) {
  const summary = state?.summary;
  const memory = state?.memory;
  const limit = state?.memoryLimit;
  const problem = plain(state?.problem, 120);
  const memoryPct = Number.isFinite(memory) && memory >= 0 && Number.isFinite(limit) && limit > 0
    ? Math.min(100, Math.round(memory / limit * 100)) : null;
  return {
    pulse: pulseOf(state == null ? state : { problem, slow: state.slow, place: state.place }),
    memoryPct,
    id: integer(id), name: plain(name), color: typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#888888',
    nick: plain(state?.nick), place: plain(state?.place), placeName: plain(state?.placeName), hunt: plain(state?.hunt),
    xpH: integer(summary?.xpH), goldH: integer(summary?.goldH), kills: integer(summary?.kills),
    captures: integer(summary?.captures), shinies: integer(summary?.shinies), drops: integer(summary?.drops),
    vote: Boolean(state?.vote), problem,
    memoryMb: typeof memory === 'number' && Number.isFinite(memory) && memory >= 0 ? integer(memory) : null,
    watching: Boolean(state?.watching), waiting: state == null
  };
}

if (typeof module !== 'undefined') module.exports = { normalizeLight, normalizePinned, planGrid, cardOf };
else window.PokeLight = { cardOf };
})();
