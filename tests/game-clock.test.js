'use strict';
// Robustez do relógio do jogo (UTC−3 fixo): viradas de dia, fronteira exata
// das 18:00 da Torre, virada de ano e entradas numéricas hostis.
const test = require('node:test');
const assert = require('node:assert/strict');
const { dayKey, hourOf, torreDayKey, nextTorreReset, TORRE_RESET_HOUR } = require('../src/game-clock');

const HORA = 3600000;
// 18:00 de Brasília = 21:00 UTC
const d1800 = (dia, mes = 0, ano = 2026) => Date.UTC(ano, mes, dia, 21, 0, 0);

test('dia do Passe muda à meia-noite de Brasília, não à do UTC', () => {
  assert.equal(dayKey(d1800(10)), '2026-01-10'); // 21:00 UTC = 18:00 BRT do mesmo dia
  assert.equal(dayKey(Date.UTC(2026, 0, 11, 0, 30)), '2026-01-10'); // 21:30 BRT de 10/01
  assert.equal(dayKey(Date.UTC(2026, 0, 11, 2, 59)), '2026-01-10'); // 23:59 BRT
  assert.equal(dayKey(Date.UTC(2026, 0, 11, 3, 0)), '2026-01-11'); // 00:00 BRT: virou
});

test('virada de ano e de mês em Brasília', () => {
  assert.equal(dayKey(Date.UTC(2027, 0, 1, 2, 59)), '2026-12-31');
  assert.equal(dayKey(Date.UTC(2027, 0, 1, 3, 0)), '2027-01-01');
  assert.equal(dayKey(0), '1969-12-31'); // época: já é 31/12 em Brasília
  assert.equal(dayKey(-HORA), '1969-12-31'); // −1 h = 20:00 BRT do dia 31
  assert.equal(dayKey(-22 * HORA), '1969-12-30'); // −22 h = 23:00 BRT do dia 30
});

test('hourOf dá a hora de Brasília com fração', () => {
  assert.equal(hourOf(d1800(10)), 18);
  assert.equal(hourOf(Date.UTC(2026, 0, 10, 21, 30)), 18.5);
  assert.equal(hourOf(Date.UTC(2026, 0, 10, 16, 30)), 13.5);
  assert.equal(hourOf(0), 21); // meia-noite UTC = 21:00 do dia anterior
});

test('dia da Torre: exatamente às 18:00 vira o dia novo; 1 ms antes é o dia anterior', () => {
  const t = d1800(10);
  assert.equal(torreDayKey(t), '2026-01-10');
  assert.equal(torreDayKey(t - 1), '2026-01-09');
  assert.equal(torreDayKey(t + HORA * 6), '2026-01-10'); // meia-noite BRT ainda é o dia da Torre que começou às 18h
  assert.equal(torreDayKey(d1800(11)), '2026-01-11');
  assert.equal(torreDayKey(d1800(1, 0, 2027) - 1), '2026-12-31'); // virada de ano na fronteira
});

test('próxima renovação: 1 ms antes volta para as 18:00 do mesmo dia; no instante já é o dia seguinte', () => {
  const t = d1800(10);
  assert.equal(nextTorreReset(t - 1), t);
  assert.equal(nextTorreReset(t), t + 24 * HORA);
  assert.equal(nextTorreReset(t + 24 * HORA - 1), t + 24 * HORA);
  assert.equal(nextTorreReset(t + 24 * HORA), t + 48 * HORA);
});

test('renovação atravessa a virada de ano sem horário de verão', () => {
  assert.equal(nextTorreReset(d1800(31, 11, 2026)), d1800(1, 0, 2027));
  assert.equal(nextTorreReset(d1800(31, 11, 2026) + 24 * HORA - 1), d1800(1, 0, 2027));
});

test('constante exportada e coerência dia da Torre × renovação', () => {
  assert.equal(TORRE_RESET_HOUR, 18);
  const t = Date.UTC(2026, 5, 15, 10, 0, 0); // 07:00 BRT: torreDayKey é o dia anterior e a renovação é hoje 18h
  assert.equal(torreDayKey(t), '2026-06-14');
  assert.equal(nextTorreReset(t), d1800(15, 5, 2026));
});

test('entrada numérica hostil: dia inválido lança RangeError em vez de inventar data', () => {
  assert.throws(() => dayKey(NaN), RangeError);
  assert.throws(() => dayKey('abc'), RangeError);
  assert.throws(() => torreDayKey(undefined), RangeError);
});

test('nextTorreReset de relógio inválido devolve NaN sem lançar (comportamento atual documentado)', () => {
  assert.ok(Number.isNaN(nextTorreReset(NaN)));
  assert.ok(Number.isNaN(nextTorreReset('abc')));
});

test('coerções numéricas reais: null vira época; número em texto vale', () => {
  assert.equal(dayKey(null), '1969-12-31'); // Number(null) = 0, comportamento atual documentado
  assert.equal(dayKey('1768078800000'), '2026-01-10'); // string numérica convertida
  assert.equal(hourOf('1768078800000'), 18);
});
