// Saúde da página: só avisa e registra. Não existe mais recarga automática.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHealth } = require('../src/account-health');
function setup(log = () => {}) {
  const jobs = new Map(), calls = { notify: 0, reload: 0 };
  let id = 0;
  // autoRecover e reload são da versão antiga: passados de propósito, para provar que ninguém os usa.
  const health = createHealth({ options: () => ({ alerts: true, autoRecover: true }), online: () => true, reload: () => calls.reload++,
    notify: () => calls.notify++, changed: () => {}, log, later: (fn, delay) => { jobs.set(++id, { fn, delay }); return id; }, cancel: key => jobs.delete(key) });
  return { health, jobs, calls };
}
test('página com falha avisa uma vez por ocorrência e nunca agenda nem faz recarga, mesmo com a opção antiga ligada', () => {
  const x = setup();
  x.health.fail('falha'); x.health.fail('falha');
  assert.deepEqual([x.calls.notify, x.calls.reload, x.jobs.size], [1, 0, 0]);
  assert.deepEqual(x.health.state(), { problem: true, message: 'falha' });
});
test('o único temporizador é o que encerra a ocorrência 60 s depois de a página voltar', () => {
  const x = setup();
  x.health.fail('falha'); x.health.loaded();
  assert.deepEqual([...x.jobs.values()].map(job => job.delay), [60000]);
  x.health.fail('falha');
  assert.equal(x.calls.notify, 1, 'caiu de novo antes de 60 s: é a mesma ocorrência');
  x.health.loaded();
  for (const [key, job] of [...x.jobs]) { x.jobs.delete(key); job.fn(); }
  x.health.fail('falha');
  assert.deepEqual([x.calls.notify, x.calls.reload], [2, 0]);
});
test('recarga manual limpa o problema; conta desligada não avisa mais', () => {
  const x = setup();
  x.health.fail('falha'); x.health.manual();
  assert.equal(x.health.state().problem, false);
  x.health.stop(); x.health.fail('falha');
  assert.deepEqual([x.calls.notify, x.jobs.size], [1, 0]);
});
test('registro: uma linha quando o problema começa ou muda de motivo, e uma quando a página volta', () => {
  const lines = [], x = setup((...a) => lines.push(a));
  x.health.loaded(); assert.deepEqual(lines, [], 'carregou sem problema');
  x.health.fail('Erro: rede', 'código -105'); x.health.fail('Erro: rede', 'código -105');
  assert.deepEqual(lines, [['falha', 'Erro: rede', 'código -105']]);
  x.health.fail('Página sem responder'); assert.deepEqual(lines[1], ['falha', 'Página sem responder', '']);
  x.health.loaded(); x.health.loaded(); assert.deepEqual(lines[2], ['volta', 'Página carregada (caça não verificada)']); assert.equal(lines.length, 3);
  x.health.fail('Página sem responder'); assert.equal(lines.length, 4, 'o mesmo motivo depois de voltar é um problema novo');
  x.health.stop(); x.health.loaded(); x.health.fail('Página sem responder'); assert.equal(lines.length, 4, 'conta desligada não registra');
});
test('registro: recarga manual que dá certo também registra a volta', () => {
  const lines = [], x = setup((...a) => lines.push(a));
  x.health.fail('Erro: rede'); x.health.manual(); x.health.loaded();
  assert.deepEqual(lines, [['falha', 'Erro: rede', ''], ['volta', 'Página carregada (caça não verificada)']]);
});
