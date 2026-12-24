// Gera tests/fixtures/twitch_watch_policy.json rodando o JS original. Entradas sinteticas.
const fs = require('node:fs');
const path = require('node:path');
const { planWatch, MAX_CHANNELS } = require('../../../../src/twitch-watch-policy');
const escolhas = [
  [], [{ enabled: true, account: 0, channel: 'CanalLongo' }], [{ enabled: true, account: 3, channel: 'abc' }],
  [{ enabled: true, account: 4, channel: 'abc' }], [{ enabled: true, account: -1, channel: 'abc' }],
  [{ enabled: true, account: 1.5, channel: 'abc' }], [{ enabled: true, account: '1', channel: 'abc' }],
  [{ enabled: false, account: 0, channel: 'abc' }], [{ account: 0, channel: 'abc' }],
  [{ enabled: true, channel: 'ab' }], [{ enabled: true, account: 0, channel: 'a_1-b' }],
  [{ enabled: true, account: 0, channel: 'a.b' }], [{ enabled: true, account: 0, channel: 123 }],
  [{ enabled: true, account: 0 }], [null], [{ enabled: true, account: 0, channel: 'ABC' }],
  [{ enabled: true, account: 0, channel: 'aa' }, { enabled: true, account: 1, channel: 'bb' }, { enabled: true, account: 2, channel: 'cc' }],
  [{ enabled: true, account: 0, channel: 'aa' }, { enabled: true, account: 1, channel: 'AA' }, { enabled: true, account: 2, channel: 'bb' }],
  [{ enabled: true, account: 0, channel: 'inv' }, { enabled: true, account: 1, channel: 'canal_valido' }, { enabled: true, account: 2, channel: 'outro' }],
  [{ enabled: true, account: 0, channel: 'aa' }]];
const cabecalhos = [
  undefined, {}, { acceptedRisk: true }, { acceptedRisk: true, enabled: true },
  { acceptedRisk: true, enabled: true, choices: 'x' }, { acceptedRisk: true, enabled: true, choices: null },
  { acceptedRisk: false, enabled: true, choices: [] }, { acceptedRisk: 1, enabled: true, choices: [] },
  { acceptedRisk: true, enabled: 1, choices: [] }, { acceptedRisk: true, enabled: false, choices: [] }];
const cases = [];
for (const cab of cabecalhos) for (const choices of escolhas) {
  const base = (cab && typeof cab === 'object') ? { ...cab, choices } : cab;
  const saida = planWatch(base === undefined ? undefined : base);
  cases.push({ entrada: base === undefined ? '__undefined__' : base, saida });
}
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures/twitch_watch_policy.json'), JSON.stringify({ max: MAX_CHANNELS, casos: cases }) + '\n');
console.log(cases.length + ' casos');
