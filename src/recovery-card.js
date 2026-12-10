// Cartão apenas para falhas de página ou conexão confirmadas; login e alertas continuam interativos.
function recoveryOf(health, monitored, previous, now) {
  const reason = health?.problem === true ? health.message : ['offline', 'silent'].includes(monitored?.kind) ? monitored.text : '';
  if (!reason) return null;
  return { reason: String(reason).slice(0, 120), since: previous?.since ?? now };
}
module.exports = { recoveryOf };
