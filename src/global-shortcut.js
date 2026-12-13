// O Electron só recebe um acelerador validado. A ação é fixa, nunca vem da tela.
const { valid, accelerator } = require('./shortcuts');
const unavailable = 'Não foi possível registrar o atalho global. Outra aplicação pode estar usando a combinação.';

function createGlobalShortcut(native, blocked, toggle) {
  let active = null;
  function suspend() {
    if (!active) return;
    const old = active;
    active = null;
    native.unregister(old.key);
  }
  function register(key) {
    const entry = { key };
    let ok = false;
    try {
      ok = native.register(key, () => {
        // Ignora callbacks enfileirados antes de bloquear ou trocar o atalho.
        if (active === entry && !blocked()) toggle();
      });
    } catch { /* Registro indisponível neste sistema. */ }
    if (!ok) throw Error(unavailable);
    active = entry;
  }
  function apply(pref, persist = () => {}) {
    if (!valid(pref)) throw Error('Atalhos inválidos.');
    const next = pref.enabled && !blocked() ? accelerator(pref.global) : null;
    const previous = active?.key ?? null;
    if (next === previous) return persist();
    suspend();
    try {
      if (next) register(next);
      persist();
    } catch (error) {
      suspend();
      if (previous && !blocked()) register(previous);
      throw error;
    }
  }
  return { apply, suspend, registered: () => Boolean(active) };
}
module.exports = { createGlobalShortcut };
