// Só um comando explícito abre lives. A sondagem pode fechar, nunca abrir ou substituir.
'use strict';
const { normalizeConfig, key, capacity, select, channel } = require('./lives-policy');

const { createLivesMemory } = require('./lives-memory');

function createLivesRunner({ openWindow, official, changed, memory, setTimer = setInterval, clearTimer = clearInterval }) {
  const active = new Map();
  const guard = createLivesMemory(memory);
  let config = normalizeConfig(), error = '', login = null, timer = null;
  const state = () => ({ ...config, error, memoryWarning: guard.warning(), lives: Array.from(active.values(), entry => ({
    ...entry.live, status: entry.status
  })) });
  function close(id) {
    const entry = active.get(id);
    if (!entry) return;
    active.delete(id);
    if (!active.size && timer !== null) {
      guard.reset();
      clearTimer(timer);
      timer = null;
    }
    entry.window?.destroy();
  }
  function closeLogin() {
    const previous = login;
    login = null;
    previous?.window?.destroy();
  }
  function stop() {
    config = normalizeConfig();
    error = '';
    closeLogin();
    for (const id of active.keys()) close(id);
  }

  async function probe(id, entry) {
    if (entry.busy) return;
    entry.busy = true;
    let status = 'desconhecido';
    try {
      const result = await entry.window.read();
      if (['tocando', 'pausado', 'mudo-no-player'].includes(result)) status = result;
    } catch {} finally { entry.busy = false; }
    if (active.get(id) === entry && entry.status !== status) {
      entry.status = status;
      changed();
    }
  }
  function prune(rows) {
    const valid = new Set(rows.map(key));
    const size = active.size;
    for (const id of active.keys()) if (!valid.has(id)) close(id);
    return size !== active.size;
  }
  function tick() {
    const removed = prune(official());
    if (guard.tick(active) || removed) changed();
    for (const [id, entry] of active) void probe(id, entry);
  }

  function start(live) {
    const id = key(live);
    const entry = { live, busy: false, status: 'desconhecido' };
    active.set(id, entry);
    function closed(failed) {
      if (active.get(id) !== entry) return;
      close(id);
      if (failed) error = 'Não foi possível abrir a live.';
      changed();
    }
    try {
      entry.window = openWindow(live, config.quality160, closed, config);
      if (active.has(id) && timer === null) {
        timer = setTimer(tick, 5000);
        if (config.memoryGuard) guard.start();
      }
    } catch { closed(true); }
  }
  function enter(platform) {
    closeLogin();
    const entry = login = {};
    function closed(failed) {
      if (login !== entry) return;
      login = null;
      if (failed) {
        error = 'Não foi possível abrir a janela de entrada.';
        changed();
      }
    }
    try { entry.window = openWindow({ platform }, false, closed); }
    catch { closed(true); }
  }

  // O guard já verificou o formato. Nunca usar um destino da UI para abrir uma janela.
  function command(name, value) {
    error = '';
    if (name === 'lives-app-config') {
      const next = normalizeConfig(value);
      if (!next.enabled || next.quality160 !== config.quality160) stop();
      // Somente o formato legado conserva max para a tela anterior.
      if (Object.hasOwn(value, 'max')) next.max = value.max;
      config = next;
      const reserve = capacity(config);
      for (const [id, entry] of active) {
        if (!reserve(entry.live.platform)) close(id);
        else entry.window.setOptions(config);
      }
      if (!config.memoryGuard) guard.reset();
      else if (active.size) guard.start();
    } else if (!config.enabled) {
      error = 'Aceite o risco e ligue Lives no app.';
    } else if (name === 'lives-app-login') {
      enter(value);
    } else if (name === 'lives-app-open') {
      const rows = official();
      prune(rows);
      const choices = select(config, rows, state().lives);
      if (!choices.length && !active.size) error = rows.length
        ? 'Aumente o limite de uma plataforma com live ativa.' : 'Nenhuma live oficial ativa no momento.';
      for (const live of choices) start(live);
    } else if (name === 'lives-app-close' || name === 'lives-app-reload') {
      const id = key({ platform: value.platform, channel: channel(value.platform, value.channel) });
      const live = active.get(id)?.live;
      if (!live) return;
      close(id);
      if (name === 'lives-app-reload') {
        if (official().some(row => key(row) === id)) start(live);
        else error = 'A live não está mais ativa.';
      }
    }
  }
  return { command, state, stop };
}
module.exports = { createLivesRunner };
