'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const r = require('../src/lives-recompensas');

for (const action of r.actions) {
  test(action + ': consentimento, limite, recuperação e pausa após três falhas', () => {
    const config = { enabled:true, acceptedRisk:true, [action]:true };
    let gate = r.initial();
    assert.ok(r.due(action, config, gate, 0));
    for (const k of Object.keys(config)) for (const value of [false, 1, 'true']) {
      assert.ok(!r.due(action, { ...config, [k]:value }, gate, 0));
    }
    gate = r.finish(action, gate, undefined, 100);
    assert.equal(gate.next, 100 + (action === 'dailyKick' ? 600000 : 60000));
    assert.ok(!r.due(action, config, gate, gate.next - 1));
    assert.ok(r.due(action, config, gate, gate.next));
    const now = gate.next;
    gate = r.finish(action, gate, action === 'mostrarPontos' ? null : 'idle', now);
    assert.equal(gate.failures, 0);
    assert.equal(gate.next, now + (action === 'dailyKick' ? 600000 : 30000));
    for (let i = 1; i <= 3; ++i) {
      gate = r.finish(action, gate, { raw:'privado' }, gate.next);
      assert.equal(gate.failures, i);
      assert.equal(r.due(action, config, gate, gate.next + 999999), i < 3);
      assert.doesNotMatch(JSON.stringify(gate), /privado/);
    }
  });
}

test('Daily: uma abertura, uma confirmação, 20 h de carência; sem confirmação duplicada', () => {
  const gate = r.finish('dailyKick', r.initial(), 'tracker', 0);
  assert.equal(gate.next, 5000);
  assert.equal(gate.follow, true);
  assert.equal(r.finish('dailyKick', gate, 'tracker', 5000).failures, 1);
  const end = r.finish('dailyKick', gate, 'clicked', 5000);
  assert.equal(end.next, 72005000);
  assert.equal(end.follow, false);
  assert.deepEqual(end.patch, { ultimoResgate:new Date(5000).toISOString() });
});

test('saldo não aceita texto, objetos nem valores fora da faixa', () => {
  for (const v of [1e12 + 1, -1, 1.5, NaN, '1', {}, Infinity, false]) {
    const result = r.finish('mostrarPontos', r.initial(), v, 0);
    assert.deepEqual(result.patch, { pontos:null });
    assert.equal(result.failures, 1);
  }
  for (const v of [0, 42, 1e12]) assert.equal(r.finish('mostrarPontos', r.initial(), v, 0).patch.pontos, v);
});

test('expressões fechadas, sem rede, credenciais, eventos ou scripts externos', () => {
  for (const platform of ['kick','twitch']) for (const action of r.actions) {
    if (action === 'dailyKick' && platform === 'twitch') continue;
    const script = r.rewardScript(platform, action);
    assert.doesNotMatch(script, /fetch|WebSocket|XMLHttpRequest|cookie|Storage|dispatchEvent|innerHTML|eval|postMessage|window\.open/);
    if (action === 'mostrarPontos') assert.doesNotMatch(script, /\.click\(/);
  }
  assert.throws(() => r.rewardScript('twitch','dailyKick'));
  assert.throws(() => r.rewardScript('kick','resgatarBonus'));
  assert.throws(() => r.rewardScript('other','autoBau'));
});

for (const action of ['autoBau','dailyKick']) {
  test(action + ': busca vazia não apaga falha de execução, não simula resgate e respeita carência', () => {
    const failed = r.finish(action, r.initial(), undefined, 0);
    const miss = r.finish(action, failed, 'missing', failed.next);
    assert.equal(miss.failures, 1);
    assert.equal(miss.misses, 1);
    assert.ok(miss.next >= failed.next + r.interval(action));
    assert.equal(miss.patch.ultimoResgate, undefined);
    const idle = r.finish(action, miss, 'idle', miss.next);
    assert.equal(idle.misses, 0);
    assert.equal(idle.failures, 0);
  });
}
