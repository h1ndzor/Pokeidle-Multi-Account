'use strict';
// Diferencial aleatório de src/hunt-decisao.js contra o Rust (crate hunt).
// Semente fixa (20261225) e PRNG mulberry32: entradas reproduzíveis.
// Mistura: entradas válidas que chegam à decisão final (maioria), estruturadas
// hostis (recusas) e valores profundos aleatórios (hostilidade total).
const fs = require('node:fs');
const path = require('node:path');
const { decidir, VETOS } = require('../../../../src/hunt-decisao');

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

const NUMEROS = [0, 1, -1, 0.5, 120, 600, 900, 200, 3600, 90000, 604800, 604800.5, 35.9,
  1e15, 9007199254740992, 9007199254740993, -9007199254740993, 1e21, 5e-324,
  1.7976931348623157e308, -1.7976931348623157e308, 1e9, 1e12, 10000, 10000.5, -5, 0.1];
const NUMSTR = ['1234', ' 42 ', '1.5', '1,5', '+7', '-3', '1e3', 'abc', '', '12abc', '0', '99999999999999999999'];
const SLUGS = ['out-2', 'out-5', 'out-5b', 'kanto-1', 'safari', 'johto', 'a', 'x'.repeat(41), 'OUT-2', 'out--2', 'out_2', ''];
const REGIOES = ['outland-2', 'outland-5', 'outland-9999', 'outland', 'kanto-1', 'johto', 'Kanto', 'outland-abc', '', 'a'.repeat(31), 'outland-0'];

function escalar() {
  const r = ale();
  if (r < 0.3) return inteiro(0, 120);
  if (r < 0.5) return escolha(NUMEROS);
  if (r < 0.62) return escolha(NUMSTR);
  if (r < 0.74) return escolha(['sim', 'true', '1', 'não', 'false', '', 'texto', '👑']);
  if (r < 0.86) return ale() < 0.5;
  return null;
}
function valorProfundo(nivel) {
  const r = ale();
  if (nivel <= 0 || r < 0.5) return escalar();
  if (r < 0.75) { const a = []; for (let i = 0, n = inteiro(0, 3); i < n; i++) a.push(valorProfundo(nivel - 1)); return a; }
  const o = {}; for (let i = 0, n = inteiro(0, 3); i < n; i++) o['k' + inteiro(0, 9)] = valorProfundo(nivel - 1); return o;
}

// --- linha de ranking: maioria válida de Outland, resto hostil ---
function linha(valida) {
  const l = {};
  if (valida) {
    const num = escolha([1, 2, 3, 5, 8, 13, 0, 9999]);
    l.regiao = 'outland-' + num;
    l.slug = 'out-' + num;
    l.nome = escolha(['O' + num, 'Outland ' + num, 'área ' + num]);
    l.nivel = inteiro(1, 100000);
    l.xpH = inteiro(0, 200000);
    l.ouroH = inteiro(0, 50000);
    l.abatesH = inteiro(0, 3000);
    l.shinyH = inteiro(0, 500);
    l.liberada = true;
    l.inviavel = false;
  } else {
    if (talvez(0.95)) l.regiao = escolha(REGIOES);
    if (talvez(0.9)) l.slug = talvez(0.8) ? escolha(SLUGS) : escalar();
    if (talvez(0.85)) l.nome = escolha(['veloz', 'misteriosa', 'o2', 'área 5', 'x'.repeat(45), '']);
    if (talvez(0.85)) l.nivel = talvez(0.7) ? inteiro(1, 100000) : escalar();
    for (const taxa of ['xpH', 'ouroH', 'abatesH', 'shinyH']) {
      if (!talvez(0.75)) continue;
      const r = ale();
      l[taxa] = r < 0.45 ? inteiro(0, 100000)
        : r < 0.6 ? escolha([0.5, 1234.5, 1e9, 999999999999, 1e15, 0])
        : r < 0.72 ? escolha(NUMSTR)
        : escalar();
    }
    if (talvez(0.9)) l.liberada = talvez(0.75) ? ale() < 0.8 : escalar();
    if (talvez(0.7)) l.inviavel = talvez(0.8) ? (ale() < 0.12) : escalar();
    if (talvez(0.4)) l.outland = talvez(0.6) ? inteiro(0, 10000) : escalar();
    if (talvez(0.15)) l.extra = valorProfundo(1);
  }
  return l;
}
function ranking(valida) {
  const r = ale();
  if (r < 0.8) {
    const linhas = Array.from({ length: inteiro(valida ? 1 : 0, 8) }, () => linha(valida && ale() < 0.8));
    return talvez(0.12) ? { linhas } : linhas;
  }
  if (r < 0.85) return { itens: Array.from({ length: inteiro(0, 4) }, () => linha(ale() < 0.5)) };
  return escalar();
}
function evento(valida) {
  if (valida) {
    const e = { ativo: ale() < 0.45, bonusXp: escolha([0, 50, 199, 200, 201, 500, 1000, 5000]), bonusFarm: inteiro(0, 200), bonusShiny: 0 };
    e.restaSegundos = e.ativo ? escolha([null, 0, 899, 900, 901, 3600, 604800]) : null;
    return e;
  }
  const e = {};
  e.ativo = talvez(0.85) ? ale() < 0.4 : escalar();
  for (const b of ['bonusXp', 'bonusFarm', 'bonusShiny']) {
    if (!talvez(0.9)) continue;
    e[b] = talvez(0.7) ? escolha([0, 50, 200, 500, 1000, 5000, 9999.5, 10000, 10001, -1, 0.5]) : escalar();
  }
  e.restaSegundos = talvez(0.85) ? escolha([null, 0, 30, 899, 900, 901, 3600, 604800, 604800.9, -1, 1e10]) : escalar();
  return e;
}
function config(valida) {
  if (valida) {
    const c = { plano: escolha(['farm', 'xp']), modo: ale() < 0.6 ? 'trocar' : 'sugerir' };
    if (talvez(0.5)) c.limiarXpEvento = escolha([200, 0, 500, 10000, 199, 201, 2.5]);
    if (talvez(0.5)) c.restanteMinimoEvento = escolha([900, 0, 3600, 899, 901]);
    if (talvez(0.5)) c.carenciaMinima = escolha([600, 120, 0, 300.5, 86400]);
    return c;
  }
  const c = {};
  if (talvez(0.9)) c.plano = talvez(0.8) ? escolha(['farm', 'xp', 'ambos', '', null]) : escalar();
  if (talvez(0.9)) c.modo = talvez(0.8) ? escolha(['trocar', 'sugerir', 'TROCAR', '', null]) : escalar();
  if (talvez(0.7)) c.limiarXpEvento = talvez(0.7) ? escolha([200, 0, 500, 10000, 10001, -5, 2.5]) : escalar();
  if (talvez(0.7)) c.restanteMinimoEvento = talvez(0.7) ? escolha([900, 0, 3600, 604800, 604801, -1]) : escalar();
  if (talvez(0.7)) c.carenciaMinima = talvez(0.7) ? escolha([600, 120, 119, 86400, 86401, 0, 300.5]) : escalar();
  return c;
}
function estado(valida) {
  if (valida) return {};
  if (talvez(0.5)) return {};
  const e = {};
  if (talvez(0.5)) e[escolha(VETOS)] = talvez(0.7) ? true : escalar();
  if (talvez(0.2)) e.extra = valorProfundo(1);
  return e;
}

// Entrada válida com perturbação ocasional de borda (carência, limiar, atual).
function entradaValida() {
  const e = {};
  e.config = config(true);
  e.evento = evento(true);
  e.ranking = ranking(true);
  const agora = inteiro(1_000_000_000, 1_800_000_000_000);
  e.agora = agora;
  const r = ale();
  if (r < 0.5) e.ultimaTroca = null;
  else if (r < 0.8) e.ultimaTroca = agora - inteiro(0, 1_200_000); // carência e bordas
  else e.ultimaTroca = agora + inteiro(0, 1000); // relógio atrasado
  e.atual = talvez(0.7) ? null : escolha(['out-2', 'out-5', 'out-8', 'kanto-1', 'safari']);
  e.estado = {};
  if (talvez(0.2)) { // perturba um campo de uma entrada válida
    const campo = escolha(['config', 'evento', 'ranking', 'agora', 'ultimaTroca', 'atual', 'estado']);
    e[campo] = campo === 'estado' ? { [escolha(VETOS)]: true } : escalar();
  }
  return e;
}
function entradaHostil() {
  const e = {};
  if (talvez(0.92)) e.config = config(false);
  if (talvez(0.92)) e.evento = evento(false);
  if (talvez(0.92)) e.ranking = ranking(false);
  if (talvez(0.92)) e.agora = talvez(0.85) ? inteiro(0, 1.8e12) : escalar();
  if (talvez(0.8)) e.ultimaTroca = talvez(0.7) ? inteiro(0, 1.8e12) : escolha([null, escalar()]);
  if (talvez(0.8)) e.atual = talvez(0.6) ? escolha(['out-2', 'out-5', 'kanto-1', 'OUT-2', ' out-2 ', 'a b', '']) : escalar();
  if (talvez(0.92)) e.estado = estado(false);
  return e;
}
function entrada() {
  const r = ale();
  if (r < 0.55) return entradaValida();
  if (r < 0.92) return entradaHostil();
  return valorProfundo(3);
}

const casos = [];
for (let i = 0; i < N; i++) {
  const ent = JSON.parse(JSON.stringify(entrada()));
  casos.push({ entrada: ent, saida: JSON.parse(JSON.stringify(decidir(ent))) });
}
const destino = path.join(__dirname, 'fixtures', 'diferencial_decisao.json');
fs.mkdirSync(path.dirname(destino), { recursive: true });
fs.writeFileSync(destino, JSON.stringify({ modulo: 'hunt-decisao', seed: SEED, casos: casos.length, lista: casos }));
console.log('casos:', casos.length, 'bytes:', fs.statSync(destino).size);
