// Só um comando explícito escolhe lives. Uma janela travada pode repetir o mesmo canal uma vez.
'use strict';
const { normalizeConfig, key, capacity, select, channel } = require('./lives-policy');

const { createLivesMemory } = require('./lives-memory');
const rewards = require('./lives-recompensas');

function createLivesRunner({ openWindow, official, changed, memory, now = Date.now, rewardError = () => {}, setTimer = setInterval, clearTimer = clearInterval }) {
  let logoutStatus = 'idle';
  const active = new Map();
  // Limites por canal, inclusive após recarregar. Daily é da sessão Kick, não do canal.
  const limits = new Map();
  const guard = createLivesMemory(memory);
  let config = normalizeConfig(), error = '', login = null, timer = null;
  const limitKey = (id, action) => action === 'dailyKick' ? action : action + ':' + id;
  function state() {
    const lives = [];
    let firstKick = true;
    for (const [id, entry] of active) {
      const daily = firstKick && entry.live.platform === 'kick';
      if (daily) firstKick = false;
      let seletorNaoEncontrado = false;
      const erro = rewards.actions.map(action => {
        if (!config[action] || (action === 'dailyKick' && !daily)) return '';
        const gate = limits.get(limitKey(id, action));
        const warning = rewards.missingWarning(action, gate?.misses);
        if (warning) seletorNaoEncontrado = true;
        return warning || rewards.failure(action, gate?.failures);
      }).filter(Boolean).join(' ');
      lives.push({ ...entry.live, status: entry.status, ...entry.rewards, erro, seletorNaoEncontrado });
    }
    return { ...config, logoutStatus, error, memoryWarning: guard.warning(), lives };
  }
  function close(id) {
    const entry = active.get(id);
    if (!entry) return;
    active.delete(id);
    for (const action of rewards.actions) {
      const gate = limits.get(limitKey(id, action));
      if (gate?.owner === entry) cancel(gate);
    }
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
  function cancel(gate) {
    // Mesmo cancelado, um script já enviado pode ter clicado.
    if (gate.follow) gate.next = Math.max(gate.next, now() + rewards.interval(gate.action));
    gate.owner = null;
    gate.follow = false;
    gate.request = null;
  }
  function disableActions(next) {
    for (const gate of limits.values()) {
      if (!next[gate.action]) {
        cancel(gate);
        gate.failures = 0;
        gate.misses = 0;
      }
    }
    for (const entry of active.values()) {
      if (!next.mostrarPontos) entry.rewards.pontos = null;
      if (!next.autoBau) entry.rewards.bauPronto = false;
      if (!next.autoBau && !next.dailyKick) entry.rewards.ultimoResgate = null;
    }
  }
  function stop() {
    config = normalizeConfig();
    disableActions(config);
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
  async function reward(id, entry, action) {
    if (!config[action]) return;
    const key = limitKey(id, action);
    if (!limits.has(key)) limits.set(key, { ...rewards.initial(), action });
    const gate = limits.get(key);
    if (gate.request || !rewards.due(action, config, gate, now())) return;
    const request = gate.request = Symbol();
    gate.owner = entry;
    gate.next = now() + rewards.interval(action);
    let result;
    try { result = await entry.window.reward(action, gate.follow); } catch {} // Não propagar erro remoto.
    if (gate.request !== request) return;
    gate.request = null;
    const { patch, ...outcome } = rewards.finish(action, gate, result, now());
    const previous = gate.failures;
    const previousWarning = rewards.missingWarning(action, gate.misses);
    Object.assign(gate, outcome);
    if (!gate.follow) gate.owner = null;
    if (active.get(id) !== entry || !config[action]) return;
    if (gate.failures === 3) rewardError(rewards.failure(action, gate.failures));
    const warning = rewards.missingWarning(action, gate.misses);
    if (warning && !previousWarning) rewardError(warning);
    if (previousWarning !== warning || previous !== gate.failures || Object.keys(patch).some(k => entry.rewards[k] !== patch[k])) {
      Object.assign(entry.rewards, patch);
      changed();
    }
  }
  function tick() {
    const removed = prune(official());
    if (guard.tick(active) || removed) changed();
    let daily = true;
    for (const [id, entry] of active) {
      const firstKick = daily && entry.live.platform === 'kick';
      if (firstKick) daily = false;
      if (entry.window.isReady?.() === false) continue;
      void probe(id, entry);
      void reward(id, entry, 'mostrarPontos');
      void reward(id, entry, 'autoBau');
      if (firstKick) void reward(id, entry, 'dailyKick');
    }
  }

  function start(live, retry = false, previouslyReady = false) {
    const id = key(live);
    const entry = { live, rewards: rewards.empty(), busy: false, status: 'desconhecido' };
    active.set(id, entry);
    function closed(failed, { ready, stalled } = {}) {
      if (active.get(id) !== entry) return;
      close(id);
      // Fechar, desligar ou remover um canal já retirou a entrada do mapa.
      // Se ainda estava ativa, até um 'closed' sem crash foi inesperado.
      if (failed || ready) {
        const opened = previouslyReady || ready;
        const message = opened ? 'A live fechou ou travou depois de abrir.' : 'Não foi possível abrir a live.';
        if (stalled && !retry && config.enabled && config.acceptedRisk && official().some(row => key(row) === id)) {
          rewardError(message + ' Sem resposta. Tentando de novo.');
          start(live, true, opened);
        } else {
          error = message + (stalled ? ' Sem resposta. Tente abrir de novo.' : '');
          rewardError(error);
        }
      }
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

  async function logout(confirm, clear) {
    if (logoutStatus === 'clearing' || !confirm()) return;
    logoutStatus = 'clearing';
    try {
      stop();
      changed();
      await clear();
      logoutStatus = 'done';
    } catch {
      logoutStatus = 'failed';
      error = 'Não foi possível limpar todos os dados das Lives. Tente sair novamente.';
    } finally { changed(); }
  }

  // O guard já verificou o formato. Nunca usar um destino da UI para abrir uma janela.
  function command(name, value) {
    if (logoutStatus === 'clearing') return;
    logoutStatus = 'idle';
    error = '';
    if (name === 'lives-app-config') {
      const next = normalizeConfig(value);
      if (!next.enabled || next.quality160 !== config.quality160) stop();
      // Somente o formato legado conserva max para a tela anterior.
      if (Object.hasOwn(value, 'max')) next.max = value.max;
      disableActions(next);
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
  return { command, state, stop, logout };
}
module.exports = { createLivesRunner };
