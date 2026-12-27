// Gera fixtures/mobile_audit.json rodando src/mobile-audit.js com sequências sorteadas.
'use strict';
const path = require('node:path');
const { sorteio, gravar } = require('./gerar-comum.cjs');
const { createMobileAudit } = require('../../../../src/mobile-audit');
const r = sorteio(17), roteiros = [];
const EVENTOS = ['on', 'off', 'open', 'approved', 'approved', 'approved', 'denied', 'timeout', 'access', 'access', 'access', 'refused', 'refused', 'expired', 'revoked', 'first', 'count', 'inventado', 'toString', 'action-asked', 'action-done', 'action-denied', 'action-expired', 'action-cancelled', 'action-off'];
for (let n = 0; n < 80; n++) {
  let sai = []; const a = createMobileAudit({ appLog: { info: (o, t) => sai.push(['info', o, t]), warn: (o, t) => sai.push(['warn', o, t]) } }), passos = [];
  for (let i = 0; i < 40; i++) {
    const evento = r.chance(0.08) ? 'FLUSH' : r.um(EVENTOS), id = r.chance(0.1) ? null : 'ID-SECRETO-' + r.inteiro(1, 6), detalhe = r.um([null, '', 'Pausar hunt automática da conta 1']);
    if (evento === 'FLUSH') a.flush(); else a.record(evento, id ?? undefined, detalhe ?? undefined);
    passos.push({ evento, id, detalhe, sai }); sai = [];
  }
  roteiros.push(passos);
}
gravar(path.join(__dirname, 'fixtures'), 'mobile_audit', { roteiros });
