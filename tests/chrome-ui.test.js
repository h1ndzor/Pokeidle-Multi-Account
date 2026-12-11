// Contratos de apresentação, preferência e isolamento das novas superfícies.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { allowed } = require('../src/command-guard');
const { normalizeRail } = require('../src/ui-layout');
const { railItems, statusLabels } = require('../src/chrome-ui');
const format = require('../src/format');

test('a origem concede somente o comando e o valor listados', () => {
  const sections = ['summary', 'activity', 'objectives', 'twitch', 'kick', 'lives', 'dailies', 'settings'];
  for (const origin of ['rail', 'status', 'ui', undefined]) {
    for (const command of ['open-section', 'rail-collapse', 'close-panels', 'report-toggle', 'report-focus', 'update', 'state', 'command-overlay', 'focus-collapse', '__proto__']) {
      for (const value of [...sections, null, {}, ['summary'], 1, 'updates', true, false, undefined]) {
        const expected = origin === 'ui' && (['command-overlay','rail-collapse','focus-collapse'].includes(command) && typeof value === 'boolean' || command === 'report-focus' && Number.isInteger(value) && value >= 0 && value <= 3) || origin === 'rail' && (command === 'open-section' && sections.includes(value) ||
          command === 'rail-collapse' && typeof value === 'boolean' || ['close-panels', 'report-toggle'].includes(command) && value === undefined || command === 'report-focus' && Number.isInteger(value) && value >= 0 && value <= 3) ||
          origin === 'status' && command === 'report-toggle' && value === undefined;
        assert.equal(allowed(origin, command, value), expected);
      }
    }
  }
});
test('preferência do trilho só aceita um booleano explícito', () => {
  for (const value of [null, undefined, true, [], 'sim', { collapsed: 'true' }, { collapsed: 1 }, { collapsed: false }]) {
    assert.deepEqual(normalizeRail(value), { collapsed: false });
  }
  assert.deepEqual(normalizeRail({ collapsed: true }), { collapsed: true });
});
test('trilho mostra seção ativa, marcadores e atalhos condicionais', () => {
  const items = railItems({ active: 'activity', activity: 3, objectives: 2, lives: 1, ready: true, compact: true });
  assert.equal(items.find(i => i.active).badge, 3);
  assert.equal(items.find(i => i.id === 'objectives').badge, 2);
  assert.equal(items.at(-1).label, 'Expandir trilho');
  assert.deepEqual(items.map(i => i.id), ['summary', 'accounts', 'objectives', 'activity', 'twitch', 'dailies', 'settings', 'report', 'collapse']);
  assert.ok(!railItems({}).some(i => ['update', 'lives'].includes(i.id)));
});
test('status formata métricas em português e distingue ausência de zero', () => {
  assert.deepEqual(statusLabels({ total: { cpu: 1.23, memory: 1234 }, count: 1, version: '1' }, format),
    { cpu: 'CPU 1,2%', memory: 'RAM 1.234 MB', count: '1 conta aberta', version: 'v1' });
  assert.equal(statusLabels({ count: 0 }, format).cpu, 'CPU —');
});
for (const name of ['rail', 'status']) test(name + ': HTML usa CSP local e scripts externos', () => {
  const read = id => fs.readFileSync(require.resolve('../src/' + id + '.html'), 'utf8');
  const csp = html => html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  const html = read(name);
  assert.equal(csp(html), csp(read('index')));
  assert.doesNotMatch(html, /\s(?:style|on\w+)\s*=/i);
  for (const [script] of html.matchAll(/<script\b[^>]*>[\s\S]*?<\/script>/gi)) assert.match(script, /^<script src="[\w-]+\.js"><\/script>$/);
});

test('trilho filtra campos e só expande as contas disponíveis', () => {
  const { railAccounts } = require('../src/rail-accounts');
  const accounts = railAccounts({ order: [1, 0, 2], accountCount: 2, accounts: [{ enabled: false }, { enabled: true, name: 'Sol', game: { problem: 'texto privado' } }] });
  assert.deepEqual(accounts, [{ id: 1, name: 'Sol', xpText: '—', pulse: 'problem' }]);
  assert.ok(railItems({ accounts }).find(i => i.id === 'account-1'));
  assert.equal(railItems({ accounts }).find(i => i.id === 'accounts').badge, '!');
  assert.ok(!railItems({ accounts, compact: true }).find(i => i.id === 'account-1'));
});
