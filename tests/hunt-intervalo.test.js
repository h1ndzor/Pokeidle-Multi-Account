'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  PADRAO, HORA_MS, DIA_MS, INTERVALO_MIN_S, INTERVALO_MAX_S,
  criarEstado, pode, registrarAceite, serializar, desserializar, sanear
} = require('../src/hunt-intervalo');

const T = 1_000_000;

test('intervalo mínimo padrão de 600 s: consultar não grava e aceitar grava', () => {
  assert.deepEqual([PADRAO.intervaloMinimo, PADRAO.tetoHora, PADRAO.tetoDia], [600, 3, 12]);
  const estado = criarEstado();
  assert.deepEqual(estado, { versao: 1, aceitas: [] });
  const antes = structuredClone(estado);
  assert.deepEqual(pode(estado, T), { permitido: true, motivo: 'ok', esperaMs: 0 });
  assert.deepEqual(estado, antes, 'pode não grava carimbo');
  const aceito = registrarAceite(estado, T);
  assert.deepEqual(estado, antes, 'registrarAceite não muta a entrada');
  assert.deepEqual(aceito.aceitas, [T]);
  assert.deepEqual(pode(aceito, T + 1), { permitido: false, motivo: 'intervalo', esperaMs: 599999 });
  assert.deepEqual(pode(aceito, T + 599999), { permitido: false, motivo: 'intervalo', esperaMs: 1 });
  assert.deepEqual(pode(aceito, T + 600000), { permitido: true, motivo: 'ok', esperaMs: 0 });
});

test('teto por hora: conta a janela móvel e informa quando libera', () => {
  let s = criarEstado();
  const config = { tetoHora: 3, tetoDia: 100 };
  for (const t of [0, 600000, 1200000]) {
    assert.equal(pode(s, t, config).permitido, true);
    s = registrarAceite(s, t, config);
  }
  const bloqueado = pode(s, 1800000, config);
  assert.equal(bloqueado.permitido, false);
  assert.equal(bloqueado.motivo, 'tetoHora');
  assert.equal(bloqueado.esperaMs, HORA_MS - 1800000);
  assert.equal(pode(s, 3599999, config).motivo, 'tetoHora');
  assert.equal(pode(s, 3599999, config).esperaMs, 1);
  assert.equal(pode(s, 3600000, config).permitido, true);
});

test('teto por dia: conta a janela móvel e informa quando libera', () => {
  let s = criarEstado();
  const config = { tetoHora: 100, tetoDia: 2, intervaloMinimo: 120 };
  s = registrarAceite(s, 0, config);
  s = registrarAceite(s, 120000, config);
  const bloqueado = pode(s, 240000, config);
  assert.equal(bloqueado.permitido, false);
  assert.equal(bloqueado.motivo, 'tetoDia');
  assert.equal(bloqueado.esperaMs, DIA_MS - 240000);
  assert.equal(pode(s, DIA_MS - 1, config).motivo, 'tetoDia');
  assert.equal(pode(s, DIA_MS, config).permitido, true);
});

test('janela móvel com mais carimbos que o teto usa o carimbo certo', () => {
  const s = { versao: 1, aceitas: [0, 600000] };
  const config = { tetoHora: 1, tetoDia: 100, intervaloMinimo: 120 };
  const r = pode(s, 1200000, config);
  assert.equal(r.motivo, 'tetoHora');
  assert.equal(r.esperaMs, 600000 + HORA_MS - 1200000);
  assert.equal(pode(s, 600000 + HORA_MS, config).permitido, true);
});

test('intervalo é limitado entre 120 s e 24 h; teto zero bloqueia sem espera', () => {
  assert.deepEqual([INTERVALO_MIN_S, INTERVALO_MAX_S], [120, 86400]);
  let s = registrarAceite(criarEstado(), 0);
  assert.equal(pode(s, 119999, { intervaloMinimo: 1 }).motivo, 'intervalo');
  assert.equal(pode(s, 120000, { intervaloMinimo: 1 }).permitido, true);
  assert.equal(pode(s, 86399999, { intervaloMinimo: 999999 }).motivo, 'intervalo');
  assert.equal(pode(s, 86400000, { intervaloMinimo: 999999 }).permitido, true);
  assert.deepEqual(pode(criarEstado(), T, { tetoHora: 0 }), { permitido: false, motivo: 'tetoHora', esperaMs: null });
  assert.deepEqual(pode(criarEstado(), T, { tetoDia: 0 }), { permitido: false, motivo: 'tetoDia', esperaMs: null });
  assert.equal(pode(criarEstado(), T, { tetoHora: 'x', tetoDia: NaN }).permitido, true);
});

test('relógio para trás: não libera, não recua carimbo e não gera espera negativa', () => {
  let s = registrarAceite(criarEstado(), 1_000_000);
  const r = pode(s, 900_000);
  assert.equal(r.permitido, false);
  assert.equal(r.motivo, 'intervalo');
  assert.equal(r.esperaMs, 700_000);
  s = registrarAceite(s, 900_000);
  assert.deepEqual(s.aceitas, [1_000_000, 1_000_000], 'carimbo novo não recua');
  assert.equal(pode(s, 1_000_000).motivo, 'intervalo');
  assert.equal(pode(s, 1_600_000).permitido, true);
  const antigo = { versao: 1, aceitas: [5_000_000] };
  assert.equal(pode(antigo, 100_000).motivo, 'intervalo');
  assert.equal(pode(antigo, 5_600_000).permitido, true);
  assert.equal(pode(antigo, 100_000).esperaMs, 600000 - (100000 - 5000000));
});

test('estado saneado: lista bagunçada, lixo, duplicados e teto de memória', () => {
  const sujo = sanear({ aceitas: [300, 'x', NaN, Infinity, -1, null, 100, 300] });
  assert.deepEqual(sujo.aceitas, [100, 300, 300]);
  assert.deepEqual(sanear(null), { versao: 1, aceitas: [] });
  assert.deepEqual(sanear([1, 2]), { versao: 1, aceitas: [] });
  const getter = {};
  Object.defineProperty(getter, 'aceitas', { enumerable: true, get() { throw new Error('boom'); } });
  assert.deepEqual(sanear(getter), { versao: 1, aceitas: [] });
  const grande = Array.from({ length: 5000 }, (_, i) => i + 1);
  const s = sanear({ aceitas: grande });
  assert.equal(s.aceitas.length, 2000);
  assert.equal(s.aceitas[0], 3001);
  assert.equal(s.aceitas.at(-1), 5000);
  const futuro = sanear({ aceitas: [10, 20, 30] });
  assert.deepEqual(pode(futuro, 30).motivo, 'intervalo');
});

test('serializar/desserializar: roundtrip JSON e entradas ruins não lançam', () => {
  let s = criarEstado();
  s = registrarAceite(s, T);
  const texto = serializar(s);
  assert.equal(typeof texto, 'string');
  assert.deepEqual(desserializar(texto), s);
  assert.deepEqual(desserializar(JSON.parse(texto)), s);
  assert.deepEqual(desserializar('não é json'), criarEstado());
  assert.deepEqual(desserializar('['.repeat(300000)), criarEstado());
  assert.deepEqual(desserializar(null), criarEstado());
  assert.deepEqual(desserializar({ aceitas: 'x' }), criarEstado());
});

test('entradas hostis nunca lançam; inválidas não gravam', () => {
  const s = registrarAceite(criarEstado(), 50_000);
  const antes = structuredClone(s);
  for (const agora of [NaN, Infinity, -1, '1', null, undefined, {}, [], 1e20])
    assert.deepEqual(registrarAceite(s, agora), antes, String(agora));
  for (const estado of [null, undefined, 'x', [], 5, { aceitas: 'x' }]) {
    assert.doesNotThrow(() => { pode(estado, T); registrarAceite(estado, T); serializar(estado); desserializar(estado); });
  }
  const armadilha = {};
  Object.defineProperty(armadilha, 'tetoHora', { enumerable: true, get() { throw new Error('boom'); } });
  assert.deepEqual(pode(s, 1_000_000, armadilha), { permitido: false, motivo: 'invalido', esperaMs: null });
  assert.doesNotThrow(() => registrarAceite(s, 1_000_000, armadilha));
  assert.deepEqual(s, antes, 'nada foi mutado');
  const getter = {};
  Object.defineProperty(getter, 'agora', { enumerable: true, get() { throw new Error('boom'); } });
  assert.doesNotThrow(() => pode(s, getter));
  assert.equal(registrarAceite(criarEstado(), 0).aceitas.length, 1);
});
