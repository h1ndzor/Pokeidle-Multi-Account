// Confere a formatação pt-BR observada no Intl do Node, inclusive entradas inválidas.
const test = require('node:test');
const assert = require('node:assert/strict');
const { compact, full } = require('../src/format');

test('formata zero', () => assert.equal(compact(0), '0'));
test('formata centenas', () => assert.equal(compact(999), '999'));
test('abrevia milhares com espaço comum', () => assert.equal(compact(1500), '1,5 mil'));
test('abrevia milhões', () => assert.equal(compact(1500000), '1,5 mi'));
test('abrevia bilhões', () => assert.equal(compact(2646425271), '2,6 bi'));
test('abrevia trilhões', () => assert.equal(compact(1.2e12), '1,2 tri'));
test('substitui valores inválidos por zero', () => {
  for (const value of [NaN, Infinity, -Infinity, '1500', 'x', null, undefined]) {
    assert.equal(compact(value), '0');
    assert.equal(full(value), '0');
  }
});
test('preserva o sinal dos negativos', () => {
  assert.equal(compact(-5), '-5');
  assert.equal(compact(-1500), '-1,5 mil');
  assert.equal(full(-1500), '-1.500');
});
test('mostra o valor completo com separadores de milhar', () => assert.equal(full(2646425271), '2.646.425.271'));
