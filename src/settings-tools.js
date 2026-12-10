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
  // Registro de erros: a tela recebe do processo principal só texto (já limpo); qualquer outra coisa vale como vazio.
  const LOG_EMPTY = 'Nenhum evento registrado ainda.';
  function logText(value) { return typeof value === 'string' ? value.replace(/\r/g, '').trim() : ''; }
  const api = { about, confirmation, logText, LOG_EMPTY };
  if (typeof module !== 'undefined') module.exports = api;
  else window.PokeSettings = api;
})();
