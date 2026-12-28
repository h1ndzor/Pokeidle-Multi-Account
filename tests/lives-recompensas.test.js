'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const r = require('../src/lives-recompensas');

test('só o saldo fica agendado; baú e Daily não disparam nem com a opção ligada', () => {
  for (const action of ['autoBau', 'dailyKick']) {
    const config = { enabled: true, acceptedRisk: true, [action]: true, mostrarPontos: true };
    assert.equal(r.due(action, config, r.initial(), 0), false, action + ' não agenda');
    for (const platform of ['twitch', 'kick']) {
      assert.throws(() => r.rewardScript(platform, action), /Recompensa indisponível/);
    }
  }
  assert.ok(r.due('mostrarPontos', { enabled: true, acceptedRisk: true, mostrarPontos: true }, r.initial(), 0));
});

test('saldo: consentimento, limite, recuperação e pausa após três falhas', () => {
  const action = 'mostrarPontos';
  const config = { enabled: true, acceptedRisk: true, [action]: true };
  let gate = r.initial();
  assert.ok(r.due(action, config, gate, 0));
  for (const k of Object.keys(config)) for (const value of [false, 1, 'true']) {
    assert.ok(!r.due(action, { ...config, [k]: value }, gate, 0));
  }
  gate = r.finish(action, gate, undefined, 100);
  assert.equal(gate.next, 100 + 60000);
  assert.ok(!r.due(action, config, gate, gate.next - 1));
  assert.ok(r.due(action, config, gate, gate.next));
  const now = gate.next;
  gate = r.finish(action, gate, null, now);
  assert.equal(gate.failures, 0);
  assert.equal(gate.next, now + 30000);
  for (let i = 1; i <= 3; ++i) {
    gate = r.finish(action, gate, { raw: 'privado' }, gate.next);
    assert.equal(gate.failures, i);
    assert.equal(r.due(action, config, gate, gate.next + 999999), i < 3);
    assert.doesNotMatch(JSON.stringify(gate), /privado/);
  }
});

test('saldo não aceita texto, objetos nem valores fora da faixa', () => {
  for (const v of [1e12 + 1, -1, 1.5, NaN, '1', {}, Infinity, false]) {
    const result = r.finish('mostrarPontos', r.initial(), v, 0);
    assert.deepEqual(result.patch, { pontos: null });
    assert.equal(result.failures, 1);
  }
  for (const v of [0, 42, 1e12]) assert.equal(r.finish('mostrarPontos', r.initial(), v, 0).patch.pontos, v);
});

test('expressões fechadas, sem rede, credenciais, eventos ou scripts externos', () => {
  for (const platform of ['kick', 'twitch']) {
    const script = r.rewardScript(platform, 'mostrarPontos');
    assert.doesNotMatch(script, /fetch|WebSocket|XMLHttpRequest|cookie|Storage|dispatchEvent|innerHTML|eval|postMessage|window\.open|\.click\s*\(/);
  }
  assert.throws(() => r.rewardScript('kick', 'resgatarBonus'), /Recompensa inválida/);
  assert.throws(() => r.rewardScript('other', 'autoBau'), /Plataforma inválida/);
  const source = fs.readFileSync(require.resolve('../src/lives-recompensas'), 'utf8');
  assert.doesNotMatch(source, /\.click\s*\(|querySelectorAll\('button|safeButton|chest\(|function daily\(/);
});

for (const action of ['autoBau', 'dailyKick']) {
  test(action + ': sem busca de botão, sem resgate e sem carência', () => {
    const failed = r.finish(action, r.initial(), undefined, 0);
    const miss = r.finish(action, failed, 'missing', failed.next);
    assert.equal(miss.failures, 1);
    assert.equal(miss.misses, 1);
    assert.equal(miss.patch.ultimoResgate, undefined);
    assert.equal(r.initial().follow, false);
    assert.ok(r.interval(action) >= 30000);
  });
}
