'use strict';
// Diferencial aleatório da guarda de preferências (src/preferences-guard.js)
// contra o Rust (crate preferencias). Semente fixa (20261225), PRNG mulberry32.
// Gravação em disco: quando o app pode salvar e o nome da cópia preservada.
const fs = require('node:fs');
const path = require('node:path');
const guarda = require('../../../../src/preferences-guard');
const SEED = 20261225;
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
const RAWS = ['{}', '{"a":1}', '[]', 'null', '1', '"x"', 'true', '', '  ', '{', '\ufeff{}',
  ' {"a":[1,2]} ', '{"a":1,"a":2}', "{'a':1}", '{"a":1,}', 'NaN', '{"a":9007199254740993}',
  '{"2":1,"b":2,"1":3}', '{"n":0.1000000000000000055511151231257827021181583404541015625}',
  '{"n":12345678901234567890123}', '{"a":{"b":{"c":[1,2,{"d":null}]}}}', '"texto"', 'false',
  '{"a":"\u0000"}', '{"a":1e999}', '{"a":-0}', '[1,2,3]', '{"":1}', '{"a b":2}',
  '{"\u00e9":1}', '{"a":01}', '{"a":+1}', '{"a":.5}', '{"a":"b\"c"}', '{"a":"\ud83d\ude0e"}'];
function cruAleatorio() {
  const r = ale();
  if (r < 0.5) {
    const n = inteiro(0, 4);
    const partes = [];
    for (let i = 0; i < n; i++) {
      const chave = escolha(['a', 'b', '1', '2', '10', 'k', 'k1', 'é', '0']);
      const valor = escolha(['1', '0', '"x"', 'true', 'false', 'null', '[1,2]', '{}', '{"z":1}', '2.5', '-3', '1e3', '9007199254740993']);
      partes.push(JSON.stringify(chave) + ':' + valor);
    }
    const cru = talvez(0.7) ? '{' + partes.join(',') + '}' : '[' + partes.join(',') + ']';
    return talvez(0.15) ? cru.slice(0, Math.max(0, cru.length - inteiro(1, 3))) : cru;
  }
  if (r < 0.7) return escolha(RAWS);
  return escolha(['{', '}', 'x', '{"a":', 'null.', 'verdade', '\u0000', '  {"a":1}  ',
    '{"a":1}\n', '\n{"a":1}', '{"a":1}x', '00', '-', '+', '.']);
}
const aberturas = [];
for (let i = 0; i < 1500; i++) {
  const cru = cruAleatorio();
  aberturas.push({ cru, saida: JSON.stringify(guarda.startRead({ raw: cru })) });
}
const CODIGOS = ['ENOENT', 'EACCES', 'EISDIR', 'EIO', 'EXDEV', '', 'outro', 'enoent', null];
const erros = CODIGOS.map((codigo) => ({ codigo, saida: JSON.stringify(guarda.startRead({ error: codigo === null ? {} : { code: codigo } })) }));
const partes = [];
for (let i = 0; i < 300; i++) {
  const p = { exists: ale() < 0.7, readable: ale() < 0.8, valid: ale() < 0.7 };
  p.saida = JSON.stringify(guarda.classifyStart(p));
  partes.push(p);
}
const BASES = ['preferences.json', 'preferences', '.json', 'a.b.c', 'x.', '', 'noext', 'a.JSON', 'p.json.bak', '.', '..'];
const CARIMBOS = ['', '2026-12-24T10:00:00.000Z', 'é 👑/\\:', 'z'.repeat(60), 'abc', 'a-b-c', '  ', '2026_12', '×'.repeat(45), '---'];
const nomes = [];
for (let i = 0; i < 1200; i++) {
  const base = escolha(BASES); const carimbo = escolha(CARIMBOS); const ocupados = inteiro(0, 101);
  let n = 0;
  nomes.push({ base, carimbo, ocupados, saida: guarda.uniqueCopyName(base, carimbo, () => n++ < ocupados) });
}
const MOTIVOS = ['unreadable', 'invalid', '', 'outro', 'UNREADABLE', 'Invalid', ' toString',
  'toString', 'constructor', 'valueOf', 'hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable',
  'toLocaleString', '__proto__', '__defineGetter__', '__defineSetter__', '__lookupGetter__',
  '__lookupSetter__', 'hasOwn', 'reason', 'x'];
const sequencias = [];
for (let s = 0; s < 800; s++) {
  const carimbo = escolha(CARIMBOS);
  const g = guarda.createPreferencesGuard({ stamp: carimbo, exists: () => n++ < ocupados });
  const ocupados = inteiro(0, 6);
  let n = 0;
  const ops = []; const estados = []; const copias = [];
  for (let k = 0, total = inteiro(1, 12); k < total; k++) {
    const r = ale();
    if (r < 0.45) { const motivo = escolha(MOTIVOS); ops.push({ op: 'suspend', motivo }); g.suspend(motivo); }
    else if (r < 0.7) { ops.push({ op: 'resume' }); g.resume(); }
    else if (r < 0.9) { ops.push({ op: 'canSave' }); }
    else { ops.push({ op: 'copyName' }); copias.push(g.copyName(() => n++ < ocupados)); }
    estados.push([g.suspended, g.reason, g.canSave()]);
  }
  sequencias.push({ carimbo, ocupados, ops, estados, copias });
}
const destino = path.join(__dirname, 'fixtures', 'diferencial_guarda.json');
fs.mkdirSync(path.dirname(destino), { recursive: true });
fs.writeFileSync(destino, JSON.stringify({ modulo: 'preferences-guard', seed: SEED, aberturas: aberturas.length, erros: erros.length, partes: partes.length, nomes: nomes.length, sequencias: sequencias.length, aberturasLista: aberturas, errosLista: erros, partesLista: partes, nomesLista: nomes, sequenciasLista: sequencias }));
console.log('aberturas:', aberturas.length, 'erros:', erros.length, 'partes:', partes.length, 'nomes:', nomes.length, 'sequencias:', sequencias.length, 'bytes:', fs.statSync(destino).size);
