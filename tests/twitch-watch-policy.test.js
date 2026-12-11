const test = require('node:test');
const assert = require('node:assert/strict');
const { planWatch } = require('../src/twitch-watch-policy');
const choice = (channel, account = 0) => ({ enabled: true, account, channel });
const options = (...choices) => ({ enabled: true, acceptedRisk: true, choices });

test('nenhum destino por padrão ou sem consentimento e opt-in estritos', () => {
  assert.deepEqual(planWatch(), []);
  for (const patch of [{ enabled: 1 }, { acceptedRisk: false }, { choices: {} }]) {
    assert.deepEqual(planWatch({ ...options(choice('live_a')), ...patch }), []);
  }
});

test('ignora contas, canais e opções individuais inválidos', () => {
  assert.deepEqual(planWatch(options(null, choice('x'), choice('live_a', -1), choice('live_a', 4),
    choice('live_a', '1'), { ...choice('live_a'), enabled: false }, choice('LIVE_B', 3))), ['live_b']);
});

test('dois destinos no total, sem duplicação entre contas nem mutação das escolhas', () => {
  const config = options(choice('live_a'), choice('LIVE_A', 2), choice('live_b', 1), choice('live_c', 3));
  const before = structuredClone(config);
  assert.deepEqual(planWatch(config), ['live_a', 'live_b']);
  assert.deepEqual(config, before);
});
