// Electron MemoryInfo (KiB): no Windows privateBytes é PrivateUsage (commit privado),
// NÃO o working set privado residente. Não misture as duas métricas no mesmo total.
function summarize(items, platform) {
  const key = platform === 'win32' ? 'privateBytes' : 'workingSetSize';
  let cpu = 0, memory = 0;
  for (const p of new Map(items.map(p => [p.pid, p])).values()) {
    cpu += p.cpu.percentCPUUsage;
    const kb = p.memory?.[key];
    if (!Number.isFinite(kb) || kb < 0) memory = null;
    else if (memory !== null) memory += kb / 1024;
  }
  return {cpu, memory};
}
module.exports = { summarize };
