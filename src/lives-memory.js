'use strict';

const { memoryMb } = require('./process-usage');
const PERIOD = 30000, COOLDOWN = 600000;

// Uma amostra para todas as janelas. As carências sobrevivem a reaberturas e
// ao liga/desliga do vigia, sem publicar nem gravar os identificadores.
function createLivesMemory({ metrics, os, privateSet, platform = process.platform, now = Date.now, warn } = {}) {
  const cooldowns = new Map();
  let nextCheck = null, nextWarning = 0, warning = false;

  function reset() {
    nextCheck = null;
    warning = false;
  }
  function start() {
    if (nextCheck === null) nextCheck = now() + PERIOD;
  }
  function tick(active) {
    if (nextCheck === null) return false;
    const time = now();
    if (time < nextCheck) return false;
    nextCheck = time + PERIOD;
    const previous = warning;
    try {
      const total = os.totalmem(), free = os.freemem();
      warning = total > 0 && free >= 0 && total - free > total * 0.85;
      if (warning && time >= nextWarning) {
        nextWarning = time + COOLDOWN;
        warn('Uso de memória do sistema acima de 85%.');
      }
    } catch { warning = false; }

    for (const [id, until] of cooldowns) if (until <= time) cooldowns.delete(id);
    let byPid;
    try { byPid = new Map(metrics().map(m => [m.pid, m])); }
    catch { return previous !== warning; }
    for (const [id, entry] of active) {
      if (cooldowns.has(id)) continue;
      try {
        const pid = entry.window.pid();
        if (!Number.isSafeInteger(pid) || pid <= 0) continue;
        const metric = byPid.get(pid);
        if (!metric || !(memoryMb(metric, platform, privateSet) > 500)) continue;
        if (!entry.window.reload()) continue;
        cooldowns.set(id, time + COOLDOWN);
        warn('Recarga solicitada: processo de live acima de 500 MB.');
      } catch {} // Processo encerrado ou em navegação: não fechar nem criar janela.
    }
    return previous !== warning;
  }
  return { start, reset, tick, warning: () => warning };
}

module.exports = { createLivesMemory };
