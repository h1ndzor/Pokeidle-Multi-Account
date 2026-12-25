// Gera fixtures/twitch_farm.json rodando src/twitch-farm.js com entradas sintéticas.
'use strict';
const js = require('../../../../src/twitch-farm');
const { sorteio, copia, gravar } = require('./gerar-comum.cjs');
const r = sorteio(11);

const bons = { acceptedRisk: true, enabled: true, autoClaim: true, channel: 'Canal_1' };
const configs = [undefined, null, {}, [], [1, 2, 3, 4], 'x', 5, true, bons];
for (const [k, vs] of Object.entries({ acceptedRisk: [false, 1, null, 'true'], enabled: [false, 0, 'x'], autoClaim: [false, null, 1],
  channel: ['', 'ab', 'abc', 'a'.repeat(25), 'a'.repeat(26), 'a-b', 'çãoo', ' abc', 'abc\n', null, 7, ['abc']] })) for (const v of vs) configs.push({ ...bons, [k]: v });
configs.push({ ...bons, extra: 1 }, { acceptedRisk: true, enabled: true, autoClaim: false }, { acceptedRisk: true, enabled: true, autoClaim: false, outro: '' });

const pontos = [undefined, null, 5, [], '', ' ', '0', '7', '007', '1.234', '12.345.678', '1234.567', '1.2345', '1.23', '1..234', '.123', '1,5', '1,', ',5', '1,5 mil', '1,5mil', '1,5 MI', '1,5 mi', '1,5K', '1,5m',
  '1,2345 mil', '1,2340 mil', '1,2340000 mi', '1,2340001 mi', '1,0', '1,01', '1.234,5 mil', '12 k', '12  k', '12\u00a0mil', '12\u0085mil', '\ufeff12 mil\u2003', '12 mill', '12 bi', '-1', '+1', '1e3', '１２', '9007199254740991',
  '9007199254740992', '9.007.199.254.740.991', '9007199254740,991 k', '9007199254740,992 k', '9'.repeat(64), '0'.repeat(64), '0'.repeat(65), ' '.repeat(60) + '1234', ' '.repeat(61) + '1234', '1 2', '1\n', 'k', 'mil', '1 \u212a', '1.234.567 pontos', '100 😀'];
const partes = ['1', '12', '123', '0', '.', '.234', ',', ',5', ',50', ' ', '\u00a0', 'k', 'M', 'mil', 'Mi', '000', 'x'];
for (let i = 0; i < 1500; i++) { let s = ''; for (let k = r.inteiro(1, 6); k; k--) s += r.um(partes); pontos.push(s); }

const leituras = [undefined, null, {}, [], 'x', { playing: true, points: 3, claimable: true }, { playing: 1, points: '3', claimable: 'true' }];
for (const p of [0, -0, -1, 1.5, 1e12, 1e12 + 1, 1e300, null, true, [3], 12.0]) leituras.push({ playing: true, points: p, claimable: false });

// Roteiros: cada passo guarda se houve onChange, o retorno e o estado.
const roteiros = [];
const canais = ['canal', 'CANAL', 'outro', '', 'x'];
for (let n = 0; n < 60; n++) {
  let agora = 1000, mudou = 0;
  const farm = js.createTwitchFarm({ now: () => agora, onChange: s => { mudou++; if (JSON.stringify(s) !== JSON.stringify(farm.state())) throw Error('onChange fora de hora'); } });
  const passos = [{ op: 'state', mudou: false, estado: copia(farm.state()) }];
  for (let k = 0; k < 40; k++) {
    const op = r.um(['configure', 'configure', 'setConnected', 'setConnected', 'startWatching', 'startWatching', 'stopWatching', 'applyReading', 'applyReading', 'applyReading', 'claimed', 'claimed', 'readingFailed']);
    let v;
    if (op === 'configure') v = r.chance(0.8) ? { ...bons, enabled: r.chance(0.9), autoClaim: r.chance(0.5), channel: r.um(canais) } : r.um(configs);
    if (op === 'setConnected') v = r.um([true, true, true, false, 1, null]);
    if (op === 'applyReading') v = r.um(leituras);
    agora = r.chance(0.05) ? NaN : 1000 * k + 0.5 * (k % 2);
    mudou = 0;
    const retorno = farm[op](v);
    if (JSON.stringify(retorno) !== JSON.stringify(farm.state())) throw Error('retorno diferente do estado');
    passos.push({ op, v, agora: Number.isNaN(agora) ? 'NaN' : agora, mudou: mudou === 1, estado: copia(farm.state()) });
  }
  roteiros.push(passos);
}
gravar('twitch_farm', {
  constantes: { PARTITION: js.PARTITION, CONSENT_TEXT: js.CONSENT_TEXT },
  configs: configs.map(v => ({ v, valido: js.validCommandConfig(v), normal: js.normalizeConfig(v) })),
  pontos: pontos.map(v => ({ v, saida: js.parsePoints(v) })),
  leituras: leituras.map(v => ({ v, saida: js.sanitizeReading(v) })),
  roteiros
});
