'use strict';
// Diferencial aleatório das operações assinadas do celular (clique/navegação remota:
// validOp/parseIntentOp/parseConfirmOp de src/mobile-actions.js) contra o Rust (crate remoto).
// Semente fixa (20261225), PRNG mulberry32. A porta recebe &str: a fixture só tem texto.
const fs = require('node:fs');
const path = require('node:path');
const { parseIntentOp, parseConfirmOp, validOp } = require('../../../../src/mobile-actions');
const SEED = 20261225;
function mulberry32(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const ale = mulberry32(SEED);
const inteiro = (min, max) => min + Math.floor(ale() * (max - min + 1));
const escolha = l => l[Math.floor(ale() * l.length)];
const AC = ['hunt.pause', 'hunt.resume', 'alerts.mute', 'alerts.unmute'];
const ALFA_ID = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
const id22 = () => Array.from({ length: 22 }, () => ALFA_ID[inteiro(0, 63)]).join('');
// Alfabeto em ARRAY: escolha por índice em string partiria '𝄞' em surrogate solto,
// que o JSON da fixture não pode guardar (serde_json recusa; divergência documentada).
const ALFABETO = ['a', 'c', 'o', '-', 'i', 'n', 't', 'e', 'ç', 'é', '𝄞', ' ', '/', ':', '.', '_', '0', '1', 'X', 'r', 's', 'p', 'm'];
function textoAleatorio(n) { let s = ''; for (let i = 0; i < n; i++) s += escolha(ALFABETO); return s; }
function mutar(s) {
  const ops = inteiro(1, 2);
  for (let i = 0; i < ops; i++) {
    const op = inteiro(0, 5), p = inteiro(0, s.length);
    if (op === 0) s = s.slice(0, p) + escolha(['x', 'X', '.', '-', '/', '1', '0', 'ç', 'é', '𝄞', ' ', ':']) + s.slice(p);
    else if (op === 1 && s.length) s = s.slice(0, p) + s.slice(p + 1);
    else if (op === 2) s = s.toUpperCase();
    else if (op === 3) s = s + escolha(['', '/', '.1', 'x', 'ç']);
    else if (op === 4) s = escolha(['', ' ', '\n', '\t']) + s;
    else if (s.length) s = s.slice(0, p) + escolha(['x', 'ç', '𝄞', '/', '-', '.', ' ']) + s.slice(p + 1);
  }
  return s;
}
function idMutado() {
  const n = escolha([20, 21, 22, 23, 24]);
  let s = Array.from({ length: n }, () => escolha([...ALFA_ID.split(''), '.', '+', ' ', 'ç', 'é', '𝄞'])).join('');
  return ale() < 0.2 ? s.toUpperCase() : s;
}
function opString() {
  const x = ale();
  if (x < 0.28) return 'acao-intencao/' + escolha(AC) + '/' + inteiro(0, 3);
  if (x < 0.46) return 'acao-intencao/' + mutar(escolha(AC)) + '/' + escolha(['0', '1', '2', '3', '4', '00', '-1', 'a', '', '0/1', '2 ', '１', '03']);
  if (x < 0.6) return 'acao-confirmar/' + id22();
  if (x < 0.74) return 'acao-confirmar/' + idMutado();
  if (x < 0.82) return escolha(['snapshot', 'Snapshot', 'snapshot ', ' snapshot', 'snapshots', 'snapshot\t', 'snapshot\n', 'SNAPSHOT']);
  if (x < 0.92) return mutar(escolha(['acao-intencao/hunt.pause/1', 'acao-confirmar/abcdefghijklmnopqrstu1', 'snapshot', 'acao-intencao/alerts.mute/3']));
  return textoAleatorio(inteiro(1, 40));
}
const ops = [];
for (let i = 0; i < 2500; i++) {
  const op = opString();
  const it = parseIntentOp(op);
  const cf = parseConfirmOp(op);
  ops.push([op, it ? [it.action, it.account] : null, cf, validOp(op)]);
}
for (const a of AC) for (const n of [0, 1, 2, 3]) ops.push(['acao-intencao/' + a + '/' + n, [a, n], null, true]);
const pasta = path.join(__dirname, 'fixtures');
fs.mkdirSync(pasta, { recursive: true });
const dados = { seed: SEED, ops };
const texto = '{\n"seed":20261225,\n"ops":[\n' + ops.map(v => JSON.stringify(v)).join(',\n') + '\n]\n}\n';
fs.writeFileSync(path.join(pasta, 'diferencial2_mobile_ops.json'), texto);
console.log('ops=' + ops.length + ' validos=' + ops.filter(o => o[3]).length + ' (' + Buffer.byteLength(texto) + ' bytes)');
