// Resume o pulso e a experiência da conta sem depender do DOM.
(() => {
  const node = typeof module !== 'undefined' && module.exports;
  const format = node ? require('./format') : window.PokeFormat;
  const pulses = node ? require('./pulse') : window.PokePulse;
  function capsuleOf(account) {
    const game = account?.game;
    const pulse = !account?.enabled ? 'off' : account.health?.problem === true || Boolean(game?.problem) ? 'problem' : pulses.pulseOf(game);
    const summary = game?.summary;
    const metric = (n, formatter) => Number.isFinite(n) && n >= 0 ? formatter(n) : '—';
    const xpText = metric(summary?.xpH, format.compact), goldText = metric(summary?.goldH, format.compact);
    return { pulse, attention: pulse === 'problem', xpText, goldText,
      title: 'XP/h: ' + metric(summary?.xpH, format.full) + ' · Gold/h: ' + metric(summary?.goldH, format.full) };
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
