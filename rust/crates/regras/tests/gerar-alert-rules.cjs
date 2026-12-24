// Gera tests/fixtures/alert_rules.json rodando o JS original. Entradas sinteticas.
const fs = require('node:fs');
const path = require('node:path');
const { valid, create } = require('../../../../src/alert-rules');
const NULO = '__undefined__';
const regras = [
  null, undefined, 42, 'x', {}, [],
  [{ enabled: true, type: 'xpH', account: 0, limit: 1000, minutes: 5 }],
  [{ enabled: false, type: 'xpH', account: 0, limit: 1000, minutes: 5 }],
  [{ enabled: true, type: 'goldH', account: -1, limit: 1, minutes: 60 }],
  [{ enabled: true, type: 'missing', account: 3, limit: 1000, minutes: 10 }],
  [{ enabled: true, type: 'drop', account: 0, limit: 1000, minutes: 15 }],
  [{ enabled: true, type: 'drop', account: 0, limit: 1000, minutes: 5 }],
  [{ enabled: true, type: 'drop', account: 0, limit: 1000, minutes: 30 }],
  [{ enabled: true, type: 'xpH', account: 0, limit: 1000000000, minutes: 5 }],
  [{ enabled: true, type: 'xpH', account: 0, limit: 1000000001, minutes: 5 }],
  [{ enabled: true, type: 'xpH', account: 0, limit: 0, minutes: 5 }],
  [{ enabled: true, type: 'xpH', account: 0, limit: 0.5, minutes: 5 }],
  [{ enabled: true, type: 'xpH', account: 0.0, limit: 1000, minutes: 5 }],
  [{ enabled: true, type: 'xpH', account: 1, limit: 1000, minutes: 7 }],
  [{ enabled: true, type: 'xpH', account: 0, limit: 1000, minutes: 5, extra: 1 }],
  [{ enabled: true, type: 'xpH', account: 0, limit: 1000 }],
  [{ enabled: true, type: 'XP', account: 0, limit: 1000, minutes: 5 }],
  [{ enabled: 'true', type: 'xpH', account: 0, limit: 1000, minutes: 5 }],
  ['x'], [null],
  [{ enabled: true, type: 'xpH', account: 0, limit: 1000, minutes: 5 },
   { enabled: true, type: 'goldH', account: 1, limit: 500, minutes: 15 },
   { enabled: true, type: 'missing', account: -1, limit: 999, minutes: 30 },
   { enabled: true, type: 'drop', account: 2, limit: 7, minutes: 60 }],
  [{ enabled: true, type: 'xpH', account: 0, limit: 1000, minutes: 5 },
   { enabled: true, type: 'goldH', account: 1, limit: 500, minutes: 15 },
   { enabled: true, type: 'missing', account: -1, limit: 999, minutes: 30 },
   { enabled: true, type: 'drop', account: 2, limit: 7, minutes: 60 },
   { enabled: true, type: 'drop', account: 2, limit: 7, minutes: 5 }],
  [{ enabled: true, type: 'drop', account: 2, limit: 7, minutes: 5 },
   { enabled: true, type: 'drop', account: 2, limit: 7, minutes: 5 },
   { enabled: true, type: 'drop', account: 2, limit: 7, minutes: 5 },
   { enabled: true, type: 'drop', account: 2, limit: 7, minutes: 5 },
   { enabled: true, type: 'drop', account: 2, limit: 7, minutes: 5 },
   { enabled: true, type: 'drop', account: 2, limit: 7, minutes: 5 }],
  [{ enabled: true, type: 'xpH', account: 0, limit: 9007199254740991, minutes: 60 }]
];
const validCases = regras.map(r => ({ regras: r === undefined ? NULO : r, saida: valid(r) }));

// amostragem com estado: uma instância, sequência de chamadas
const alertas = create();
const seqRegras = regras[23]; // 4 regras válidas
const seqRegras2 = regras[6];
const passos = [
  { r: seqRegras, id: 0, d: { xpH: 500, goldH: 100, missing: false }, t: 0 },
  { r: seqRegras, id: 0, d: { xpH: 500 }, t: 100000 },
  { r: seqRegras, id: 0, d: { xpH: 500 }, t: 300000 },
  { r: seqRegras, id: 0, d: { xpH: 2000 }, t: 400000 },
  { r: seqRegras, id: 0, d: { xpH: 2000 }, t: 2000000 },
  { r: seqRegras, id: 1, d: { xpH: 500 }, t: 2100000 },
  { r: seqRegras, id: 0, d: { missing: true }, t: 2500000 },
  { r: seqRegras, id: 0, d: {}, t: 3000000 },
  { r: seqRegras, id: 0, d: { xpH: 500 }, t: 3100000 },
  { r: seqRegras, id: 0, d: { xpH: 950 }, t: 3110000 },
  { r: seqRegras, id: 0, d: { xpH: 946 }, t: 3200000 },
  { r: seqRegras, id: 0, d: { xpH: 2000 }, t: 3210000 },
  { r: seqRegras, id: 2, d: { drop: true }, t: 5000 },
  { r: seqRegras, id: 2, d: { drop: false }, t: 6000 },
  { r: seqRegras, id: 2, d: { drop: true }, t: 1200000 },
  { r: seqRegras, id: 2, d: { drop: true }, t: 2400000 },
  { r: seqRegras, id: 2, d: { drop: true }, t: 4200000 },
  { r: seqRegras2, id: 3, d: { drop: true }, t: 10 },
  { r: seqRegras2, id: 3, d: { drop: false }, t: 20 },
  { r: seqRegras2, id: 'x', d: { drop: true }, t: 30 },
  { r: seqRegras2, id: -1, d: { drop: true }, t: 40 },
  { r: seqRegras2, id: 4, d: { drop: true }, t: 50 },
  { r: seqRegras2, id: 3, d: { drop: true }, t: -5 },
  { r: seqRegras2, id: 3, d: { drop: true }, t: Infinity },
  { r: seqRegras2, id: 3, d: { drop: true }, t: NaN },
  { r: seqRegras2, id: 3, d: { drop: true }, t: 100 },
  { r: seqRegras2, id: 3, d: { drop: true }, t: 50 },
  { r: seqRegras2, id: 3, d: { drop: true }, t: 100 },
  { r: seqRegras2, id: 3, d: { xpH: 1e15 }, t: 200 },
  { r: seqRegras2, id: 3, d: { xpH: 9007199254740992 }, t: 300 },
  { r: seqRegras2, id: 3, d: { xpH: '500' }, t: 400 },
  { r: seqRegras2, id: 3, d: { xpH: -1 }, t: 500 },
  { r: seqRegras2, id: 3, d: null, t: 600 },
  { r: seqRegras2, id: 3, d: undefined, t: 700 },
  { r: seqRegras2, id: 3, d: [], t: 800 },
  { r: seqRegras2, id: 3.0, d: { drop: true }, t: 900 }
];
const amostras = passos.map(p => {
  const saida = alertas.sample(p.r, p.id, p.d === undefined ? undefined : p.d, p.t);
  return { r: p.r, id: p.id, d: p.d === undefined ? NULO : p.d, t: (Number.isFinite(p.t) ? p.t : (Number.isNaN(p.t) ? '__nan__' : p.t > 0 ? '__inf__' : '__neginf__')),
    avisos: saida.map(a => ({ tipo: a.tipo, texto: a.texto })) };
});
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures/alert_rules.json'), JSON.stringify({ valid: validCases, amostras }) + '\n');
console.log(validCases.length + amostras.length + ' casos');
