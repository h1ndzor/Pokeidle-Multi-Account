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
  const api = { capsuleOf };
  if (node) module.exports = api;
  else window.PokeBar = api;
})();
