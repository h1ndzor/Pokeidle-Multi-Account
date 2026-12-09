// Formata números em português no Node e na página, sem dependências.
(() => {
  const short = new Intl.NumberFormat('pt-BR', { notation: 'compact', compactDisplay: 'short', maximumFractionDigits: 1 });
  const long = new Intl.NumberFormat('pt-BR');
  const valid = value => Number.isFinite(value) ? value : 0;
  const compact = value => short.format(valid(value)).replace(/\u00a0/g, ' ');
  const full = value => long.format(valid(value));
  const api = { compact, full };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.PokeFormat = api;
})();
