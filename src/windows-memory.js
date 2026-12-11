// Somente contadores locais; nenhum nome de processo/conta é coletado.
const { execFile } = require('node:child_process');
const path = require('node:path');
const { promisify } = require('node:util');
const run = promisify(execFile);
const period = 20000;
async function readWorkingSet(pids) {
  if (!pids.length || !pids.every(n => Number.isSafeInteger(n) && n > 0)) throw Error('PID inválido');
  const filter = pids.map(n => 'IDProcess=' + n).join(' OR ');
  const script = "$ErrorActionPreference='Stop'; Get-CimInstance -ClassName Win32_PerfFormattedData_PerfProc_Process -Filter '" + filter +
    "' -Property IDProcess,WorkingSetPrivate | ForEach-Object { if ($null -eq $_.WorkingSetPrivate) { throw 'counter' }; '{0}:{1}' -f $_.IDProcess,$_.WorkingSetPrivate }";
  const { stdout } = await run(path.win32.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 5000, maxBuffer: 65536 });
  return parse(stdout, pids);
}
function parse(stdout, pids) {
  const values = new Map();
  for (const line of stdout.trim().split(/\r?\n/)) {
    const m = /^(\d+):(\d+)$/.exec(line);
    if (!m || !pids.includes(+m[1]) || values.has(+m[1]) || !Number.isSafeInteger(+m[2])) throw Error('Contador inválido');
    values.set(+m[1], +m[2] / 1048576);
  }
  if (values.size !== pids.length) throw Error('Leitura incompleta');
  return values;
}
function sampler(metrics, failed, read = readWorkingSet, now = Date.now) {
  let snapshot, pending = false;
  return {
    async refresh() {
      if (pending) return;
      pending = true;
      try {
        const identities = new Map(metrics().map(m => [m.pid, m.creationTime]));
        const values = await read([...identities.keys()]);
        snapshot = { identities, values, at: now() };
      } catch { snapshot = null; failed(); } finally { pending = false; }
    },
    get(m) {
      if (snapshot && now() - snapshot.at <= period + 5000 && snapshot.identities.get(m.pid) === m.creationTime)
        return snapshot.values.get(m.pid);
    }
  };
}
module.exports = { sampler, parse, period };
