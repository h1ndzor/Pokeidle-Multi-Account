// Confere os estados e a prioridade do pulso compartilhado.
const test = require('node:test');
const assert = require('node:assert/strict');
const { pulseOf, PULSES } = require('../src/pulse');
const cases = [
  ['nulo aguarda', null, 'waiting'],
  ['indefinido aguarda', undefined, 'waiting'],
  ['problema vence lentidão e caça', { problem: ' erro ', slow: true, place: 'hunt' }, 'problem'],
  ['lentidão vence caça', { slow: true, place: 'hunt' }, 'slow'],
  ['caça normal está bem', { place: 'hunt' }, 'ok'],
  ['lugar desconhecido está ocupado', { place: 'outro' }, 'busy'],
  ['problema com espaços é ignorado', { problem: '   ', place: 'hunt' }, 'ok'],
  ['lentidão exige verdadeiro', { slow: 1 }, 'busy'],
  ['problema não textual é ignorado', { problem: 1 }, 'busy']
];
for (const [name, state, expected] of cases) test(name, () => assert.equal(pulseOf(state), expected));
test('lista todos os pulsos na ordem esperada', () => {
  assert.deepEqual(PULSES, ['ok', 'slow', 'problem', 'busy', 'waiting']);
});
test('expõe a API na página sem require', () => {
  const context = { window: {} };
  require('node:vm').runInNewContext(require('node:fs').readFileSync(require.resolve('../src/pulse'), 'utf8'), context);
  assert.equal(context.window.PokePulse.pulseOf(null), 'waiting');
});
