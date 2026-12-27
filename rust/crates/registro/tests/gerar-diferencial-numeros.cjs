'use strict';
// Diferencial aleatório do leitor de JSON do registro (Js::parse) contra o
// JSON.parse do Node. Semente fixa (20261225), PRNG mulberry32.
// Escapes de surrogate ficam fora (divergência consciente da porta).
const fs = require('node:fs');
const path = require('node:path');
const SEED = 20261225;
const N = 3000;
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
const MANTISSAS = ['1', '1.5', '0.1', '123', '123456789012345678901234567890', '1.7976931348623157',
  '2.2250738585072011', '9007199254740993', '007', '0', '3.14159', '9.9'];
const EXPOENTES = ['', 'e0', 'e1', 'e308', 'e309', 'e999', 'e-308', 'e-309', 'e-999', 'E5', 'e+2', 'e-0', 'e1000', 'e100000'];
const INVALIDOS = ['01', '+1', '.5', '1.', '1e', '1e+', '--1', '0x10', 'Infinity', 'NaN', '-Infinity', '1e2.5', '1 2'];
function numeroTexto() {
  const r = ale();
  if (r < 0.5) return escolha(MANTISSAS) + escolha(EXPOENTES);
  if (r < 0.65) return '-' + escolha(MANTISSAS) + escolha(EXPOENTES);
  if (r < 0.75) return String(inteiro(0, 1e6));
  if (r < 0.85) return escolha(['0', '-0', '5e-324', '1e-323', '-5e-324', '2.5e-20']);
  return escolha(INVALIDOS);
}
function envolver(valor) {
  const r = ale();
  if (r < 0.35) return valor;
  if (r < 0.6) return '[' + valor + (talvez(0.4) ? ',' + numeroTexto() : '') + ']';
  if (r < 0.85) return '{"a":' + valor + (talvez(0.3) ? ',"b":' + numeroTexto() : '') + '}';
  return '{"a":{"b":[' + valor + ']},"c":' + numeroTexto() + '}';
}
const casos = [];
for (let i = 0; i < N; i++) {
  const texto = envolver(numeroTexto());
  let saida;
  try { saida = JSON.stringify(JSON.parse(texto)); } catch { saida = null; }
  casos.push({ texto, saida });
}
const destino = path.join(__dirname, 'fixtures', 'diferencial_numeros.json');
fs.mkdirSync(path.dirname(destino), { recursive: true });
fs.writeFileSync(destino, JSON.stringify({ modulo: 'registro:Js.parse-numeros', seed: SEED, casos: casos.length, lista: casos }));
console.log('casos:', casos.length, 'bytes:', fs.statSync(destino).size);