'use strict';

// Uma instância por servidor. O identificador só indexa os até quatro pares
// ativos em memória; nunca entra no texto. appLog já carimba a hora local.
const events = new Map([
  ['on', 'Servidor ligado'],
  ['off', 'Servidor desligado'],
  ['open', 'Pareamento aberto'],
  ['approved', 'Pareamento aprovado'],
  ['denied', 'Pareamento negado'],
  ['timeout', 'Pareamento expirado'],
  ['first', 'Primeiro acesso'],
  ['count', 'Acessos no período'],
  ['refused', 'Recusas no período'],
  ['expired', 'Autorização expirada'],
  ['revoked', 'Autorização revogada']
]);

function createMobileAudit({ appLog }) {
  const devices = new Map();
  let ordinal = 0, refusals = 0;
  function write(event, device, count) {
    const level = event === 'refused' || event === 'denied' ? 'warn' : 'info';
    const suffix = (device ? ' · aparelho ' + device.number : '') + (count ? ': ' + count : '');
    try { appLog[level]('celular', events.get(event) + suffix); } catch { /* não afetar a autorização */ }
  }
  function flushDevice(device) {
    if (device.count) write('count', device, device.count);
    device.count = 0;
  }
  function flush() {
    for (const device of devices.values()) flushDevice(device);
    if (refusals) write('refused', null, refusals);
    refusals = 0;
  }
  function record(event, id) {
    let device = devices.get(id);
    switch (event) {
      case 'off':
        flush();
        devices.clear();
        break;
      case 'on': case 'open': case 'denied': case 'timeout':
        device = null;
        break;
      case 'approved':
        if (device || devices.size >= 4 || typeof id !== 'string') return;
        device = { number: ++ordinal, seen: false, count: 0 };
        devices.set(id, device);
        break;
      case 'access':
        if (!device) return;
        if (!device.seen) write('first', device);
        device.seen = true;
        device.count++;
        return;
      case 'refused':
        refusals++;
        return;
      case 'expired': case 'revoked':
        if (!device) return;
        devices.delete(id);
        flushDevice(device);
        break;
      default: return;
    }
    write(event, device);
  }
  return { record, flush };
}

module.exports = { createMobileAudit };
