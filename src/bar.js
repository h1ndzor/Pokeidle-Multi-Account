// Resume o pulso e a experiência da conta sem depender do DOM.
(() => {
  const node = typeof module !== 'undefined' && module.exports;
  const format = node ? require('./format') : window.PokeFormat;
  const pulses = node ? require('./pulse') : window.PokePulse;
  function capsuleOf(account) {
    const game = account?.game;
    const pulse = !account?.enabled ? 'off' : account.health?.problem === true || Boolean(game?.problem) ? 'problem' : pulses.pulseOf(game);
    const summary = game?.summary;
    return { pulse, attention: pulse === 'problem', xpText: summary ? format.compact(summary.xpH) : '', xpTitle: summary ? 'XP/h: ' + format.full(summary.xpH) : '' };
  }
  function activeMode(state) {
    return Number.isInteger(state?.selected) && state.selected >= 0 ? 'foco' : state?.viewMode === 'colunas' ? 'colunas' : 'grid';
  }
  function modeLabel(state) {
    const mode = activeMode(state);
    if (mode === 'foco') return `${typeof state?.name === 'string' ? state.name : 'Conta'} ampliada`;
    if (state?.accountCount === 3) return '3 contas · três colunas';
    return mode === 'colunas' ? '4 contas · colunas' : '4 contas · grid 2 × 2';
  }
  const api = { capsuleOf, activeMode, modeLabel };
  if (node) module.exports = api;
  else window.PokeBar = api;
})();
