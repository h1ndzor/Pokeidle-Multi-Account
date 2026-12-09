// Dados de diagnóstico e janela de confirmação; sem acesso ao estado do jogo.
(() => {
  function about(appVersion, versions = {}) {
    const clean = value => typeof value === 'string' && value.length <= 48 &&
      /^\d+(?:\.\d+){2,3}(?:[-+][a-zA-Z0-9.-]+)?$/.test(value) ? value : 'indisponível';
    return { appVersion: clean(appVersion), electron: clean(versions.electron),
      chrome: clean(versions.chrome), node: clean(versions.node) };
  }
  function confirmation(schedule = setTimeout, cancel = clearTimeout) {
    let pending;
    function reset() {
      if (!pending) return;
      cancel(pending.timer);
      pending.restore();
      pending = null;
    }
    return { reset, press(key, arm) {
      const accepted = pending?.key === key;
      reset();
      if (!accepted) pending = { key, restore: arm(), timer: schedule(reset, 5000) };
      return accepted;
    } };
  }
  const api = { about, confirmation };
  if (typeof module !== 'undefined') module.exports = api;
  else window.PokeSettings = api;
})();
