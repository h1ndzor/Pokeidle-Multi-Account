const { test } = require('node:test');
const assert = require('node:assert/strict');
const { flushWithLimit } = require('../src/session-flush');

test('gravação de todas na primeira rodada não repete nada', async () => {
  let calls = 0;
  const store = () => { calls++; return Promise.resolve(); };
  const result = await flushWithLimit({ stores: [store, store], attempts: 2, timeoutMs: 50 });
  assert.deepEqual(result, { failed: 0, tried: 1 });
  assert.equal(calls, 2);
});

test('conta que falhou tenta de novo e sai do resultado', async () => {
  let calls = 0;
  const result = await flushWithLimit({
    stores: [() => Promise.resolve(), () => (++calls === 1 ? Promise.reject(Error('ENOSPC')) : Promise.resolve())],
    attempts: 2, timeoutMs: 50
  });
  assert.deepEqual(result, { failed: 0, tried: 2 });
  assert.equal(calls, 2, 'a conta que gravou na primeira não tenta de novo');
});

test('falha persistente esgota as tentativas sem lançar', async () => {
  const result = await flushWithLimit({ stores: [() => Promise.reject(Error('disco'))], attempts: 3, timeoutMs: 50 });
  assert.deepEqual(result, { failed: 1, tried: 3 });
});

test('gravação presa conta como falha pelo prazo e o fim não fica esperando', async () => {
  const result = await flushWithLimit({ stores: [() => Promise.resolve(), () => new Promise(() => {})], attempts: 2, timeoutMs: 20 });
  assert.deepEqual(result, { failed: 1, tried: 2 });
});

test('uma conta presa não impede a resposta das outras', async () => {
  const result = await flushWithLimit({ stores: [() => new Promise(() => {}), () => Promise.resolve()], attempts: 1, timeoutMs: 20 });
  assert.deepEqual(result, { failed: 1, tried: 1 });
});

test('sem contas não há rodada nenhuma (nada a fazer não é tudo gravado)', async () => {
  assert.deepEqual(await flushWithLimit({ stores: [], attempts: 2, timeoutMs: 50 }), { failed: 0, tried: 0 });
});
