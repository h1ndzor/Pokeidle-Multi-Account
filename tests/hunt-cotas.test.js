'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  OBJETIVOS, DIA_MS, LACUNA_MAX_MS, estadoInicial, registrar, restante,
  escolherObjetivo, serializar, desserializar, sanear
} = require('../src/hunt-cotas');

const T = Date.parse('2026-12-18T21:10:00Z'); // 18:10 de Brasília, dia 2026-12-18
const diaDe = (estado, config) => JSON.parse(serializar(estadoInicial(estado, config))).dia;
const total = a => OBJETIVOS.reduce((s, k) => s + a[k], 0);

test('virada padrão às 18:00 de Brasília (UTC-3, sem DST) e configurável', () => {
  assert.deepEqual(OBJETIVOS, ['farm', 'ouro', 'shiny', 'xp']);
  assert.equal(diaDe(Date.parse('2026-12-18T20:30:00Z')), '2026-12-17', '17:30 antes da virada');
  assert.equal(diaDe(Date.parse('2026-12-18T21:00:00Z')), '2026-12-18', '18:00 em ponto já é o novo dia');
  assert.equal(diaDe(Date.parse('2026-01-15T21:00:00Z')), '2026-01-15');
  assert.equal(diaDe(Date.parse('2026-07-15T21:00:00Z')), '2026-07-15', 'mesmo deslocamento no verão');
  assert.equal(diaDe(Date.parse('2026-12-18T21:00:00Z'), { viradaHora: 0, viradaMinuto: 0, fusoMinutos: 0 }), '2026-12-18');
  assert.equal(diaDe(Date.parse('2026-12-17T23:59:59Z'), { viradaHora: 0, viradaMinuto: 0, fusoMinutos: 0 }), '2026-12-17');
  assert.equal(diaDe(Date.parse('2026-12-18T10:59:59Z'), { viradaHora: 6, fusoMinutos: -300 }), '2026-12-17');
  assert.equal(diaDe(Date.parse('2026-12-18T11:00:00Z'), { viradaHora: 6, fusoMinutos: -300 }), '2026-12-18');
  assert.equal(estadoInicial(NaN).dia, null);
});

test('conta o intervalo entre amostras e zera na virada sem creditar tempo antigo', () => {
  const t0 = Date.parse('2026-12-18T20:30:00Z'); // 17:30, dia 2026-12-17
  let s = estadoInicial(t0);
  assert.equal(s.dia, '2026-12-17');
  s = registrar(s, { agora: t0, objetivo: 'farm' });
  assert.equal(s.acumulado.farm, 0, 'primeira amostra só fixa a marca');
  s = registrar(s, { agora: t0 + 60000, objetivo: 'farm' });
  assert.equal(s.acumulado.farm, 60000);
  const vira = Date.parse('2026-12-18T21:00:30Z'); // 18:00:30, novo dia
  const depois = registrar(s, { agora: vira, objetivo: 'farm' });
  assert.deepEqual([depois.dia, depois.acumulado.farm], ['2026-12-18', 0]);
  const s3 = registrar(depois, { agora: vira + 30000, objetivo: 'farm' });
  assert.equal(s3.acumulado.farm, 30000);
});

test('lacuna maior que 5 min não conta; exatamente 5 min conta', () => {
  assert.equal(LACUNA_MAX_MS, 300000);
  let s = estadoInicial(T);
  s = registrar(s, { agora: T, objetivo: 'farm' });
  s = registrar(s, { agora: T + 300000, objetivo: 'farm' });
  assert.equal(s.acumulado.farm, 300000);
  s = registrar(s, { agora: T + 600001, objetivo: 'farm' });
  assert.equal(s.acumulado.farm, 300000, '300001 ms sem amostra não contam');
  s = registrar(s, { agora: T + 660001, objetivo: 'farm' });
  assert.equal(s.acumulado.farm, 360000);
  assert.equal(s.ultimaAmostra, T + 660001);
});

test('soma diária nunca passa de 24 h e o excedente não é creditado', () => {
  const dia = diaDe(T);
  const quase = {
    versao: 1, dia, acumulado: { farm: DIA_MS - 30000, ouro: 0, shiny: 0, xp: 0 },
    ultimaAmostra: T - 60000, ultimoObjetivo: 'farm'
  };
  let s = registrar(quase, { agora: T, objetivo: 'ouro' });
  assert.equal(s.acumulado.farm, DIA_MS - 30000);
  assert.equal(s.acumulado.ouro, 30000, 'só o espaço restante entra');
  assert.equal(total(s.acumulado), DIA_MS);
  s = registrar(s, { agora: T + 1000, objetivo: 'ouro' });
  assert.equal(s.acumulado.ouro, 30000);
  assert.equal(restante(s).total, 0);
  const gordo = sanear({ dia, acumulado: { farm: 90000000, ouro: 10000000, shiny: 5, xp: 5 } });
  assert.equal(total(gordo.acumulado), DIA_MS);
  assert.deepEqual([gordo.acumulado.farm, gordo.acumulado.ouro, gordo.acumulado.shiny, gordo.acumulado.xp],
    [DIA_MS, 0, 0, 0]);
});

test('relógio para trás não credita, mas a marca acompanha o relógio', () => {
  let s = estadoInicial(T);
  s = registrar(s, { agora: T + 10000, objetivo: 'farm' });
  let sb = registrar(s, { agora: T, objetivo: 'farm' });
  assert.equal(sb.acumulado.farm, 0);
  assert.equal(sb.ultimaAmostra, T);
  const sc = registrar(sb, { agora: T + 5000, objetivo: 'farm' });
  assert.equal(sc.acumulado.farm, 5000);
});

test('objetivo desconhecido não credita e interrompe o intervalo seguinte', () => {
  let s = estadoInicial(T);
  s = registrar(s, { agora: T, objetivo: 'farm' });
  s = registrar(s, { agora: T + 60000, objetivo: 'outro' });
  assert.equal(s.acumulado.farm, 0);
  assert.equal(s.ultimoObjetivo, null);
  s = registrar(s, { agora: T + 120000, objetivo: 'farm' });
  assert.equal(s.acumulado.farm, 60000, 'conta só desde a amostra desconhecida');
});

test('escolherObjetivo pega o de mais tempo faltando, com empate estável', () => {
  const fresco = estadoInicial(T);
  assert.deepEqual(restante(fresco), { farm: DIA_MS, ouro: DIA_MS, shiny: DIA_MS, xp: DIA_MS, total: DIA_MS });
  assert.equal(escolherObjetivo(fresco), 'farm');
  assert.equal(escolherObjetivo({ acumulado: { farm: 3600000, ouro: 0, shiny: 0, xp: 0 } }), 'ouro');
  assert.equal(escolherObjetivo({ acumulado: { farm: 100, ouro: 200, shiny: 300, xp: 50 } }), 'xp');
  assert.equal(escolherObjetivo({ acumulado: { farm: 3600000, ouro: 3600000, shiny: 3600000, xp: 3600000 } }), 'farm');
  const r = restante({ acumulado: { farm: 3600000, ouro: 60000 } });
  assert.equal(r.farm, DIA_MS - 3600000);
  assert.equal(r.ouro, DIA_MS - 60000);
  assert.equal(r.total, DIA_MS - 3660000);
  assert.equal(restante(null).total, DIA_MS);
  assert.equal(escolherObjetivo('lixo'), 'farm');
});

test('estado é JSON puro: serializar/desserializar, roundtrip e lixo não lança', () => {
  let s = estadoInicial(T);
  s = registrar(s, { agora: T, objetivo: 'shiny' });
  s = registrar(s, { agora: T + 60000, objetivo: 'shiny' });
  const texto = serializar(s);
  assert.equal(typeof texto, 'string');
  assert.deepEqual(desserializar(texto), s);
  assert.deepEqual(desserializar(JSON.parse(texto)), s);
  assert.deepEqual(desserializar('não é json'), sanear(null));
  assert.deepEqual(desserializar('x'.repeat(200000)), sanear(null));
  assert.deepEqual(desserializar(null), sanear(null));
  const getter = {};
  Object.defineProperty(getter, 'acumulado', { enumerable: true, get() { throw new Error('boom'); } });
  assert.deepEqual(sanear(getter), sanear(null));
  assert.deepEqual(sanear([1, 2]), sanear(null));
  const mal = sanear({ dia: 'ontem', acumulado: { farm: NaN, ouro: Infinity, shiny: -1, xp: '5' },
    ultimaAmostra: NaN, ultimoObjetivo: 'outro' });
  assert.deepEqual([mal.dia, total(mal.acumulado), mal.ultimaAmostra, mal.ultimoObjetivo], [null, 0, null, null]);
});

test('entradas hostis nunca lançam e nada é mutado', () => {
  const estado = { versao: 1, dia: diaDe(T), acumulado: { farm: 1000, ouro: 0, shiny: 0, xp: 0 },
    ultimaAmostra: T - 1000, ultimoObjetivo: 'farm' };
  const amostra = { agora: T, objetivo: 'farm' };
  const antesEstado = structuredClone(estado), antesAmostra = structuredClone(amostra);
  const novo = registrar(estado, amostra);
  assert.deepEqual(estado, antesEstado);
  assert.deepEqual(amostra, antesAmostra);
  assert.equal(novo.acumulado.farm, 2000);
  const getter = {};
  Object.defineProperty(getter, 'agora', { enumerable: true, get() { throw new Error('boom'); } });
  const configArmadilha = {};
  Object.defineProperty(configArmadilha, 'fusoMinutos', { enumerable: true, get() { throw new Error('boom'); } });
  const entradas = [
    [null, null], [undefined, undefined], ['x', 'y'], [[], []], [estado, null], [estado, []],
    [estado, { agora: NaN, objetivo: 'farm' }], [estado, { agora: '1', objetivo: 'farm' }],
    [estado, { agora: Infinity, objetivo: 'farm' }], [estado, { agora: -1, objetivo: 'farm' }],
    [estado, { agora: 1e20, objetivo: 'farm' }], [estado, getter],
    [estado, { agora: T, objetivo: { toString() { throw new Error('boom'); } } }]
  ];
  for (const [e, a] of entradas) assert.doesNotThrow(() => registrar(e, a));
  assert.doesNotThrow(() => registrar(estado, amostra, configArmadilha));
  for (const v of [null, undefined, 1, 'x', [], () => {}, { get x() { throw new Error('boom'); } }]) {
    assert.doesNotThrow(() => { estadoInicial(v); registrar(v, amostra); restante(v); escolherObjetivo(v);
      serializar(v); desserializar(v); });
  }
  assert.equal(registrar(estado, amostra, configArmadilha).acumulado.farm, 1000, 'config inválida não credita');
});
