'use strict';
// Diferencial aleatório de src/torre-escolha.js contra o Rust (crate torre).
// Semente fixa (20261225) e PRNG mulberry32: entradas reproduzíveis.
// A fixture guarda cada entrada normalizada por JSON junto da saída do JS original.
const fs = require('node:fs');
const path = require('node:path');
const { decidir } = require('../../../../src/torre-escolha');

const SEED = 20261225;
const N = 4000;

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const ale = mulberry32(SEED);
const inteiro = (min, max) => min + Math.floor(ale() * (max - min + 1));
const escolha = (lista) => lista[Math.floor(ale() * lista.length)];
const talvez = (p) => ale() < p;

const NUMEROS = [0, 1, -1, 0.5, 35, 34.99999999999999, 99.99999999999999, 100, 100.00000000000001,
  1e15, 9007199254740992, 9007199254740993, -9007199254740993, 1e21, 5e-324,
  1.7976931348623157e308, -1.7976931348623157e308, 1e7, 3, 7, 2, -5, 0.1];
const STRINGS = ['chefe', 'comum', 'CHEFE', 'Comum', ' chefe', 'chefe ', 'chefe\n', 'boss', 'floor',
  '', '0', '35', '1', 'a', 'é', '👑', 'x'.repeat(41), '\t'];
function escalar() {
  const r = ale();
  if (r < 0.35) return inteiro(0, 120);
  if (r < 0.55) return escolha(NUMEROS);
  if (r < 0.75) return escolha(STRINGS);
  if (r < 0.85) return ale() < 0.5;
  return null;
}
function valorProfundo(nivel) {
  const r = ale();
  if (nivel <= 0 || r < 0.5) return escalar();
  if (r < 0.75) {
    const a = [];
    for (let i = 0, n = inteiro(0, 3); i < n; i++) a.push(valorProfundo(nivel - 1));
    return a;
  }
  const o = {};
  for (let i = 0, n = inteiro(0, 3); i < n; i++) o['k' + inteiro(0, 9)] = valorProfundo(nivel - 1);
  return o;
}

// Entrada estruturada da torre: maioria coerente (exercita as escolhas), resto hostil.
function membro(i) {
  const hpMax = talvez(0.7) ? escolha([100, 80, 3, 1, 1e300, 7]) : escalar();
  const hp = talvez(0.7) && typeof hpMax === 'number' && hpMax > 0
    ? escolha([hpMax, Math.floor(hpMax / 2), 0, hpMax * 0.35, Math.min(hpMax, 34.99999999999999)])
    : escalar();
  const p = { id: talvez(0.85) ? inteiro(1, 40) : escalar(), hp, hpMax };
  if (typeof hp === 'number' && typeof hpMax === 'number' && hpMax > 0 && hp >= 0 && hp <= hpMax) {
    p.caido = hp === 0;
    if (talvez(0.12)) p.caido = !p.caido;
  } else if (talvez(0.5)) {
    p.caido = escolha([true, false, 0, 1, 'true', null]);
  }
  if (talvez(0.8)) p.temAoE = talvez(0.85) ? ale() < 0.5 : escalar();
  if (talvez(0.6)) p.poder = talvez(0.8) ? inteiro(1, 9000) : escalar();
  if (talvez(0.6)) p.nivel = talvez(0.8) ? inteiro(1, 200) : escalar();
  return p;
}
function entradaTorre() {
  const e = {};
  e.tipoAndar = talvez(0.85) ? escolha(['chefe', 'comum']) : escalar();
  const n = inteiro(0, 6);
  e.equipe = Array.from({ length: n }, (_, i) => membro(i + 1));
  if (talvez(0.9)) e.principalId = talvez(0.8) ? inteiro(1, 40) : escalar();
  if (talvez(0.55)) {
    e.politica = talvez(0.6)
      ? { limiarDefesaPct: escolha([35, 0, 100, 50, 12.5]), vivosMinimosParaAoE: escolha([3, 1, 5, 0, -1, 2.5, 9007199254740993]) }
      : valorProfundo(2);
  }
  if (talvez(0.1)) e.extra = valorProfundo(2);
  return e;
}
function entrada() { return talvez(0.25) ? valorProfundo(3) : entradaTorre(); }

const casos = [];
for (let i = 0; i < N; i++) {
  const ent = JSON.parse(JSON.stringify(entrada())); // fixture guarda exatamente o que o JS viu
  casos.push({ entrada: ent, saida: JSON.parse(JSON.stringify(decidir(ent))) });
}
const destino = path.join(__dirname, 'fixtures', 'diferencial_escolha.json');
fs.mkdirSync(path.dirname(destino), { recursive: true });
fs.writeFileSync(destino, JSON.stringify({ modulo: 'torre-escolha', seed: SEED, casos: casos.length, lista: casos }));
console.log('casos:', casos.length, 'bytes:', fs.statSync(destino).size);
