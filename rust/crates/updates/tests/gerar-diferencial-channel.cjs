'use strict';
// Diferencial aleatório de src/update-channel.js contra o Rust (crate updates).
// Semente fixa (20261225) e PRNG mulberry32: entradas reproduzíveis.
// Foco: a regex de versão beta do original (navegação de download/canal).
const fs = require('node:fs');
const path = require('node:path');
const { valid, resolve, flags } = require('../../../../src/update-channel.js');
const SEED = 20261225;
const N = 6000;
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
const CANAIS = ['stable', 'beta', 'canary', 'STABLE', 'Beta', '', ' beta', 'beta ', 'betas', 'stablee', null, 0, 1, true, false, {}, [], undefined, '🚧'];
const VERSOES = ['1.2.3-beta', '1.2.3-beta.2', '1.2.3-beta.2.build1', '1.2.3-beta+meta.1', '1.2.3-beta.a-b+c.d',
  '1.2.3', '1.2.3-beta.', '1.2.3-beta.+x', '1.2.3-beta.x_y', 'v1.2.3-beta', '01.02.003-beta', '1.2.3-BETA',
  '1.2.3-betaa', '1.2.3-beta..2', '1.2.3-beta.2_x', '1.2.3-beta+', '1.2.3+', '1.2.3-beta.99999999999999',
  '1.2.3-beta.-', '1.2.3-beta.a..b', '', ' ', '1.2', '1.2.3.4-beta', '1.2.3-beta\u0000', '1.2.3-beta ',
  ' 1.2.3-beta', '1.2.3-beta\n', '99999999999.2.3-beta', '1.2.3-beta.' + 'a'.repeat(60), '🚀-beta',
  '1.2.3-beta+a+b', '1.2.3-rc.1', '1.2.3-alpha', '0.0.0-beta', '10.20.30-beta.40+50.60'];
function numero() { return escolha([String(inteiro(0, 999)), '0' + inteiro(0, 9), String(inteiro(0, 1e12)), '007']); }
function versaoAleatoria() {
  let v = numero() + '.' + numero() + '.' + numero();
  const r = ale();
  if (r < 0.55) v += '-beta' + (talvez(0.5) ? escolha(['2', 'a', 'ab-cd', '9', 'a.b', '', 'a..b', '.2', 'x_y', 'a-']) : '');
  if (r >= 0.4 && talvez(0.3)) v += '+' + escolha(['meta', 'm.1', 'a-b', '', 'm..2', 'm_1']);
  if (talvez(0.1)) v = escolha(['v', ' ', '', 'é']) + v;
  if (talvez(0.1)) v += escolha([' ', '.', '-', 'x', '\n']);
  return v;
}
function valorCanal() {
  if (talvez(0.85)) return escolha(CANAIS);
  const r = ale();
  if (r < 0.4) return inteiro(-1, 2);
  if (r < 0.7) return escolha(['Stable', 'BETA', 'betaa', 'beta🚧', '0']);
  if (r < 0.85) return {};
  return null;
}
const normalizar = (v) => JSON.parse(JSON.stringify(v === undefined ? null : v));
const casos = [];
for (let i = 0; i < N; i++) {
  const canal = valorCanal();
  const versao = talvez(0.55) ? escolha(VERSOES) : versaoAleatoria();
  const r = ale();
  if (r < 0.25) casos.push({ tipo: 'valid', entrada: normalizar(canal), valid: valid(canal) });
  else if (r < 0.85) casos.push({ tipo: 'resolve', entrada: normalizar(canal), versao: versao, resolve: resolve(canal, versao) });
  else casos.push({ tipo: 'flags', canal: normalizar(canal), flags: JSON.parse(JSON.stringify(flags(canal))) });
}
const destino = path.join(__dirname, 'fixtures', 'diferencial_update_channel.json');
fs.mkdirSync(path.dirname(destino), { recursive: true });
fs.writeFileSync(destino, JSON.stringify({ modulo: 'update-channel', seed: SEED, casos: casos.length, lista: casos }));
console.log('casos:', casos.length, 'bytes:', fs.statSync(destino).size);