// Gera tests/fixtures/update-channel.json rodando o JS original. Entradas sinteticas.
const fs = require('node:fs');
const path = require('node:path');
const { valid, resolve, flags } = require('../../../../src/update-channel.js');
const canais = ['stable', 'beta', 'canary', '', 'STABLE', null, 1, true, {}, []];
const versoes = ['1.2.3-beta', '1.2.3-beta.2', '1.2.3-beta.2.build1', '1.2.3-beta+meta.1', '1.2.3-beta.a-b+c.d',
  '1.2.3', '1.2.3-beta.', '1.2.3-beta.+x', 'v1.2.3-beta', '01.02.003-beta', '1.2.3-BETA', '1.2.3-betaa',
  '1.2.3-beta..2', '1.2.3-beta.2_x', '1.2.3-beta+', '', '1.2', '1.2.3.4-beta', null, 123, true, {}];
const cases = [];
for (const c of canais) cases.push({ entrada: c, valid: valid(c) });
for (const c of canais) for (const v of versoes) cases.push({ entrada: c, versao: v, resolve: resolve(c, v) });
for (const c of ['stable', 'beta', 'canary', null]) cases.push({ canal: c, flags: flags(c) });
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures', 'update-channel.json'), JSON.stringify(cases) + '\n');
console.log(cases.length + ' casos');
