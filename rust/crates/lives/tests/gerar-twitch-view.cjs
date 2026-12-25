// Gera fixtures/twitch_view.json rodando src/twitch-view.js no fuso de Brasília.
'use strict';
process.env.TZ = 'America/Sao_Paulo';
const js = require('../../../../src/twitch-view');
const { gravar } = require('./gerar-comum.cjs');

const base = { acceptedRisk: true, enabled: true, autoClaim: true, channel: 'Canal', connected: true, watching: true, playing: true,
  points: 1234567, claimable: true, lastReadAt: Date.UTC(2026, 11, 25, 2, 59, 59, 999), claims: 1234, lastClaimAt: Date.UTC(2026, 11, 25, 3, 0, 0), error: '' };
const estados = [undefined, {}, [], 'x', 5, base];
const variar = {
  acceptedRisk: [false, 1, null], enabled: [false, 'x'], autoClaim: [false, 1], channel: ['', 'ab', 'á'.repeat(3), 'a'.repeat(25), 'a'.repeat(26), 7, null],
  connected: [false, 1, 'x', null], watching: [false, 1, 'sim', 0, null], playing: [false, 1], points: [0, -5, 1.2345, 1e15, 1e21, '5', null], claimable: [false, 1],
  lastReadAt: [0, -1, 1.9, 8.64e15, 8.65e15, -8.65e15, '0', null, Date.UTC(2026, 0, 1, 15, 4, 5)], claims: [0, null, '3', -1, 1.5, 1e6], lastClaimAt: [0, null, 999, 1e20],
  error: [null, 'nao-conectado', 'canal-invalido', 'risco-nao-aceito', 'leitura-falhou', 'outro', 'toString', 0, false, [], 'Olá']
};
for (const [k, vs] of Object.entries(variar)) for (const v of vs) {
  estados.push({ ...base, [k]: v }, { ...base, watching: false, [k]: v });
}
for (const k of Object.keys(base)) { const e = { ...base }; delete e[k]; estados.push(e); }
gravar('twitch_view', { casos: estados.map(v => ({ v, saida: js.viewOf(v), config: js.configFrom(v) })) });
