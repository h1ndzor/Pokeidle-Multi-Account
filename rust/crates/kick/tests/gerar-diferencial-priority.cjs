'use strict';
// Diferencial aleatório de src/kick-priority.js contra o Rust (crate kick).
// Semente fixa (20261225) e PRNG mulberry32: entradas reproduzíveis.
const fs = require('node:fs');
const path = require('node:path');
const { validPriority, chooseLive } = require('../../../../src/kick-priority');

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

const BASES = ['lives', 'poketube', 'canal2', 'stream_a', 'stream-b', 'x', 'ab', 'a'.repeat(26), 'zz9', 'mix-1'];
function nomeElegivel() {
  const r = ale();
  if (r < 0.6) {
    const b = escolha(BASES);
    return b.length >= 2 && b.length <= 25 ? b : b.slice(0, 25);
  }
  if (r < 0.7) return escolha(BASES).toUpperCase();          // case: válido só se virar minúsculo? (maiúsculas são inválidas na lista, mas elegível pode ter)
  if (r < 0.78) return escolha(['Área', 'クリス', '👑x', 'İx', 'ß-1', 'a b', 'a\tb', 'a\nb', 'espaço']);
  if (r < 0.86) return escolha(['', 'a', 'A', '-', '_', '0', '9']);
  if (r < 0.93) return escolha(['x'.repeat(25), 'y'.repeat(26), 'z'.repeat(2)]);
  return escolha(['Lives-TV', 'POKETUBE_2', 'Mix-1', 'zz9']);
}
function itemLista(nomes) {
  const r = ale();
  if (r < 0.55 && nomes.length) { // prioridade alvo: nome da elegível, às vezes em maiúsculas
    const n = escolha(nomes);
    return ale() < 0.7 ? n.toLowerCase() : n;
  }
  if (r < 0.7) return escolha(['lives', 'poketube', 'canal-x', 'zz', 'OUT-2', 'a b', 'área', '', 'a'.repeat(26)]);
  if (r < 0.78) return ale() < 0.5;
  if (r < 0.84) return inteiro(0, 12);
  if (r < 0.9) return null;
  return escolha(['dup', 'dup', 'DUP', '_x', '-x', '0x']);
}
function lista(nomes) {
  const r = ale();
  if (r < 0.4) { // lista válida: subconjunto único em minúsculas
    const pool = Array.from(new Set(nomes.map(n => (typeof n === 'string' ? n.toLowerCase() : 'x')).filter(s => /^[a-z0-9_-]{2,25}$/.test(s))));
    const n = inteiro(0, Math.min(10, pool.length));
    const usados = new Set();
    const out = [];
    while (out.length < n && pool.length) {
      const s = pool[Math.floor(ale() * pool.length)];
      if (!usados.has(s)) { usados.add(s); out.push(s); }
      if (usados.size === pool.length) break;
    }
    return out;
  }
  const n = inteiro(0, 13);
  return Array.from({ length: n }, () => itemLista(nomes));
}
function valorBruto() {
  const r = ale();
  if (r < 0.4) return null;
  if (r < 0.55) return escolha([1, 'x', true, {}, [], 0]);
  const a = [];
  for (let i = 0, n = inteiro(0, 12); i < n; i++) a.push(escolha([1, null, {}, true, 'x']));
  return a;
}

const casos = [];
// Nota: com "eligible" não-array o original lança (eligible[0] de null); isso está
// fora da superfície do Rust (que recebe &[&str]), então aqui elegíveis é sempre lista.
for (let i = 0; i < N; i++) {
  const r = ale();
  const nomes = r < 0.16 ? [] : Array.from({ length: inteiro(1, 6) }, nomeElegivel);
  const lst = talvez(0.06) ? valorBruto() : lista(nomes);
  const elegiveis = nomes.map(n => ({ name: n, viewers: inteiro(0, 5000) }));
  const bruta = talvez(0.94) ? lst : valorBruto();
  const escolhida = chooseLive(elegiveis, bruta);
  casos.push({
    nomes,
    lista: JSON.parse(JSON.stringify(bruta)),
    valida: validPriority(bruta),
    escolhida: escolhida && typeof escolhida === 'object' ? escolhida.name : null,
  });
}
const destino = path.join(__dirname, 'fixtures', 'diferencial_priority.json');
fs.mkdirSync(path.dirname(destino), { recursive: true });
fs.writeFileSync(destino, JSON.stringify({ modulo: 'kick-priority', seed: SEED, casos: casos.length, lista: casos }));
console.log('casos:', casos.length, 'bytes:', fs.statSync(destino).size);
