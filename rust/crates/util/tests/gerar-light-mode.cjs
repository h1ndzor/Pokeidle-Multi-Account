// Gera tests/fixtures/light-mode.json rodando o JS original. Entradas sinteticas.
const fs = require('node:fs');
const path = require('node:path');
const { normalizeLight, normalizePinned, planGrid, cardOf } = require('../../../../src/light-mode.js');
const cases = [];
for (const v of [true, false, 1, 'sim', null, undefined]) cases.push({ op: 'normalizeLight', entrada: v === undefined ? null : v, normalizeLight: normalizeLight(v) });
for (const v of [[true, false, true, false], [1, 0, 'x', null], [true, true], [], null, 'x', { 0: true }]) cases.push({ op: 'normalizePinned', entrada: v, normalizePinned: normalizePinned(v) });
const pedidos = [
  { light: false, order: [0, 1, 2, 3], enabled: [0, 1, 2, 3], focus: 1, pinned: [false, false, false, false] },
  { light: false, order: [0, 1, 2, 3], enabled: [0, 2], focus: 1, pinned: [false, false, false, false] },
  { light: false, order: [0, 1, 2, 3], enabled: [0, 2], focus: null, pinned: null },
  { light: true, order: [0, 1, 2, 3], enabled: [0, 1, 2, 3], focus: 1, pinned: [false, true, false, true] },
  { light: true, order: [0, 1, 2, 3], enabled: [0, 1, 2, 3], focus: null, pinned: [true, false, false, false] },
  { light: true, order: [0, 1, 2, 3], enabled: [1, 3], focus: null, pinned: [true, false, false, false] },
  { light: true, order: [0, 1, 2, 3], enabled: [], focus: 2, pinned: [true, true, true, true] },
  { light: true, order: [3, 2, 1, 0], enabled: [0, 1, 2, 3], focus: 2, pinned: [true, false, false, false] },
  { light: true, order: [1, 1, 2], enabled: [1, 2], focus: null, pinned: [false, false, false, false] },
  { light: true, order: [], enabled: [], focus: null, pinned: null },
  { light: true, order: [0, 1, 2, 3], enabled: [0, 1, 2, 3], focus: 9, pinned: [false, true, false, false] },
  { light: 'sim', order: [0, 1], enabled: [0, 1], focus: 0, pinned: [true, false, false, false] },
  { light: true, order: [0, 1, 2, 3], enabled: [0, 1, 2, 3], focus: '2', pinned: [true, true, true, true] }
];
for (const p of pedidos) cases.push({ op: 'planGrid', entrada: { ...p, enabled: p.enabled }, planGrid: planGrid({ light: p.light, order: p.order, enabled: id => p.enabled.includes(id), focus: p.focus, pinned: p.pinned }) });
const tags = '<script>alert(1)</script>';
const estados = [
  null,
  {},
  { summary: {}, memory: 50, memoryLimit: 100, nick: 'Ana', place: 'hunt', problem: 'ok' },
  { summary: { xpH: 1234.9, goldH: -5, kills: 'x', captures: 7.2, shinies: 0, drops: 1e3 }, memory: 250, memoryLimit: 100, nick: tags + 'Jo<o>ão', place: 'lobby', slow: true, problem: '  ' },
  { nick: '  '.repeat(40) + 'fim', place: 'hunt', vote: 1, watching: 'x' },
  { nick: 'Á'.repeat(70), problem: 'p'.repeat(130) + ' fim', memory: 75.5, memoryLimit: 150.25 },
  { nick: '.mouse'.repeat(12), problem: tags + 'x'.repeat(115) + 'fim', memory: 0, memoryLimit: 100 },
  { nick: 'z\u0007\u001f\u007fy', color: '#abc123' },
  { summary: { xpH: 1e21 }, memory: 1.5, memoryLimit: 3, vote: '', watching: false, waiting: true },
  { color: '#GGGGGG' }, { color: 'red' }, { color: '#ABCDEF' }, { color: '#abc12g' }, { color: 123 },
  { memory: -5, memoryLimit: 100 }, { memory: 50, memoryLimit: 0 }, { memory: 50 }, { memory: '50', memoryLimit: 100 },
  { place: 'hunt', slow: false, problem: 'quebrou' }, { place: 'hunt', slow: 1 }
];
const ids = [3, 3.7, -2, '3', 0];
const nomes = ['Conta ' + tags + 'Um', 'A'.repeat(65), '', null, 'Çento'];
for (const id of ids) for (const name of nomes) for (const state of [estados[2], estados[10]])
  cases.push({ op: 'cardOf', entrada: { id, name, color: state.color === undefined ? '#888888' : state.color, state }, cardOf: cardOf({ id, name, color: state.color === undefined ? '#888888' : state.color, state }) });
for (const state of estados) cases.push({ op: 'cardOf', entrada: { id: 0, name: 'N', color: '#888888', state }, cardOf: cardOf({ id: 0, name: 'N', color: '#888888', state }) });
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures', 'light-mode.json'), JSON.stringify(cases) + '\n');
console.log(cases.length + ' casos');
