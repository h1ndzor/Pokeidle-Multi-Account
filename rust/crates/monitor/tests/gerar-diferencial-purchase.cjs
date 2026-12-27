'use strict';
// Diferencial aleatório de purchaseText (src/game-watch.js) contra o Rust
// (crate monitor). Semente fixa (20261225), PRNG mulberry32. Quando o original
// lança, a saída fica null (o Rust devolve None).
const fs = require('node:fs');
const path = require('node:path');
const { purchaseText } = require('../../../../src/game-watch');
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
const MOEDAS = ['orb', 'Orbs', 'GEMA', 'gemas', 'Gems', 'diamante', 'Diamantes', 'DIAMANTE',
  'coin', 'Coins', 'moeda', '', ' orb ', 'orbs orb', 'gemas!', null, 0, 1, true, {}, [], '💎', 'orbsd'];
const ITENS = ['Boss Token', '1× Boss Token', '12 x Fragmento de Chave', '3×TM Disk', 'Peça de TM',
  'x'.repeat(41), 'x'.repeat(39), ' 🎫 ticket mistico ', 'é bom', '👑', 'a\tb', 'a\nb', 'a\u0000b',
  '', '7', '0', '1x', 'X1 × y', '2xx3', '10 × ×', '×', '× 5 z'];
function numeroGasto() {
  const r = ale();
  if (r < 0.3) return inteiro(0, 5000);
  if (r < 0.45) return escolha([0, 1, 999999, 1234567, 1e15, 1e21, 1.9e15, 999999999999999.5]);
  if (r < 0.6) return escolha(['1234', ' 42 ', '1.5', '-3', '1e3', 'abc', '', '0', '99999999999999999999']);
  if (r < 0.7) return escolha([-1, -0.5, 0.5, 0.999, 1.5]);
  if (r < 0.8) return null;
  if (r < 0.9) return talvez(0.5);
  return escolha([{}, [], '💎']);
}
function compra() {
  if (talvez(0.03)) return escolha([null, 'x', 1, [], true]); // original lança: saída null
  const p = {};
  if (talvez(0.95)) p.currency = escolha(MOEDAS);
  if (talvez(0.95)) p.item = talvez(0.8) ? escolha(ITENS) : numeroGasto();
  if (talvez(0.95)) p.price = numeroGasto();
  if (talvez(0.95)) p.qty = numeroGasto();
  if (talvez(0.1)) p.extra = 'ignorado';
  return p;
}
const normalizar = (v) => JSON.parse(JSON.stringify(v === undefined ? null : v));
const casos = [];
for (let i = 0; i < N; i++) {
  const ent = compra();
  const e = ent === null || typeof ent !== 'object' || Array.isArray(ent) ? ent : normalizar(ent);
  let saida;
  try { saida = normalizar(purchaseText(e)) ?? null; } catch { saida = null; }
  casos.push({ entrada: normalizar(e), saida });
}
const destino = path.join(__dirname, 'fixtures', 'diferencial_purchase.json');
fs.mkdirSync(path.dirname(destino), { recursive: true });
fs.writeFileSync(destino, JSON.stringify({ modulo: 'game-watch:purchaseText', seed: SEED, casos: casos.length, lista: casos }));
console.log('casos:', casos.length, 'bytes:', fs.statSync(destino).size);