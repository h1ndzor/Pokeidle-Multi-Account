// Gera tests/fixtures/pulse.json rodando o JS original. Entradas sinteticas.
const fs = require('node:fs');
const path = require('node:path');
const { pulseOf, PULSES } = require('../../../../src/pulse');
const estados = [
  null, undefined, {}, { problem: '' }, { problem: '  ' }, { problem: 'x' }, { problem: 'x', slow: true },
  { problem: 'x', place: 'hunt' }, { slow: true }, { slow: false }, { slow: 1 }, { place: 'hunt' },
  { place: 'shop' }, { place: 'Hunt' }, { problem: 'x', slow: false, place: 'hunt' }, { slow: 'true' },
  { problem: ' sim ' }, { problem: 0 }, { problem: false }, { place: null }, { slow: null },
  { problem: 'a', slow: true, place: 'hunt' }, 1, 'x', [], true
];
const cases = estados.map(state => ({ state: state === undefined ? null : state, ausente: state === undefined, saida: pulseOf(state) }));
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures/pulse.json'), JSON.stringify({ pulses: PULSES, casos: cases }) + '\n');
console.log(cases.length + ' casos');
