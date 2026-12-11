function memoryMb(metric, platform, privateSet) {
  const value = platform === 'win32' ? privateSet?.get(metric) : metric.memory?.workingSetSize / 1024;
  return Number.isFinite(value) && value >= 0 ? value : null;
}
function summarize(items, platform, privateSet) {
  let cpu = 0, memory = 0;
  for (const p of new Map(items.map(p => [p.pid, p])).values()) {
    cpu += p.cpu.percentCPUUsage;
    const mb = memoryMb(p, platform, privateSet);
    if (mb === null) memory = null;
    else if (memory !== null) memory += mb;
  }
  return {cpu, memory};
}
module.exports = { summarize, memoryMb };
