// Compartilha a prioridade do pulso entre o Node e a página.
(() => {
  const PULSES = Object.freeze(['ok', 'slow', 'problem', 'busy', 'waiting']);
  function pulseOf(state) {
    if (state == null) return 'waiting';
    if (typeof state.problem === 'string' && state.problem.trim()) return 'problem';
    if (state.slow === true) return 'slow';
    return state.place === 'hunt' ? 'ok' : 'busy';
  }
  const api = { pulseOf, PULSES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.PokePulse = api;
})();
