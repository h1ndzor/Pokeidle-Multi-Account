const test = require('node:test');
const assert = require('node:assert/strict');
const { createGlobalShortcut } = require('../src/global-shortcut');
const { defaults } = require('../src/shortcuts');
const pref = { ...defaults, enabled: true };
const key = 'Control+Alt+M';
function setup() {
  const mock = { keys: new Map(), calls: 0, blocked: false,
    register(k, cb) {
      assert.equal(this.keys.size, 0);
      if (k === 'Control+Alt+Y') return false;
      if (k === 'Control+Alt+V') throw Error('ocupado');
      this.keys.set(k, cb); return true;
    },
    unregister(k) { this.keys.delete(k); }
  };
  const controller = createGlobalShortcut(mock, () => mock.blocked, () => mock.calls++);
  return { mock, ...controller };
}
test('global: desligado por padrão, suspenso no bloqueio e sem callbacks antigos', () => {
  const { mock, apply, suspend } = setup();
  apply(defaults);
  assert.equal(mock.keys.size, 0);
  mock.blocked = true;
  apply(pref);
  assert.equal(mock.keys.size, 0);
  mock.blocked = false;
  apply(pref);
  const old = mock.keys.get(key);
  old();
  mock.blocked = true;
  old();
  suspend();
  assert.equal(mock.keys.size, 0);
  mock.blocked = false;
  apply(pref);
  old();
  assert.equal(mock.calls, 1);
  mock.keys.get(key)();
  assert.equal(mock.calls, 2);
  apply(defaults);
  assert.equal(mock.keys.size, 0);
});
test('global: conflito e falha de persistência restauram a combinação anterior', () => {
  const { mock, apply } = setup();
  apply(pref);
  let writes = 0;
  for (const global of ['Ctrl+Alt+V','Ctrl+Alt+Y','Alt+F4']) {
    assert.throws(() => apply({ ...pref, global }, () => writes++));
    assert.deepEqual([...mock.keys.keys()], [key]);
  }
  assert.equal(writes, 0);
  const changed = { ...pref, global: 'Ctrl+Shift+M' };
  assert.throws(() => apply(changed, () => { throw Error('disco'); }), /disco/);
  assert.deepEqual([...mock.keys.keys()], [key]);
  apply(changed);
  assert.deepEqual([...mock.keys.keys()], ['Control+Shift+M']);
});
