const test = require('node:test');
const assert = require('node:assert/strict');
const { completed, draft, changes } = require('../src/setup');
const { allowed } = require('../src/command-guard');

test('primeiro uso, migração e marca estritamente booleana', () => {
  assert.equal(completed(false), false);
  assert.equal(completed(true, {setupDone:false}), false);
  for (const setupDone of [undefined, true, null, 0, 'false', []])
    assert.equal(completed(true, {setupDone}), true);
});
test('assistente: apenas UI desbloqueada e nenhum dado no comando', () => {
  for (const cmd of ['setup-open','setup-finish']) {
    assert.ok(allowed('ui', cmd));
    assert.ok(!allowed('ui', cmd, undefined, true));
    assert.ok(!allowed('rail', cmd));
    assert.ok(!allowed('ui', cmd, {extra:1}));
  }
});
const state = {accountCount:4, alerts:true, autoRecover:true, profile:null,
  accounts:[0,1,2,3].map(id => ({id, name:'C'+id, color:'#abcdef', manualEnabled:true}))};
test('refazer preserva contas não consecutivas e perfil personalizado', () => {
  const current = {...state, accounts:state.accounts.map(a => ({...a, manualEnabled:a.id !== 1}))};
  assert.deepEqual(draft(current).order, [0,2,3,1]);
  assert.deepEqual(changes(current, draft(current)), []);
});
test('1 a 4 contas: comandos respeitam o limite da grade e ligam a quantidade pedida', () => {
  for (const n of [3,4]) for (let mask=0; mask<2**n; mask++) for (let count=1; count<=4; count++) {
    const current = {...state, accountCount:n, accounts:state.accounts.map(a => ({...a, manualEnabled:Boolean(mask & (1<<a.id))}))};
    const data = {...draft(current), count};
    const active = current.accounts.map(a=>a.manualEnabled);
    let limit = n;
    for (const [cmd, value] of changes(current, data)) {
      if (cmd === 'account-count') { limit=value; active[3]=value===4; }
      else { assert.equal(cmd,'enabled'); assert.ok(value.id<limit); active[value.id]=value.enabled; }
    }
    assert.deepEqual(active, current.accounts.map(a=>data.order.slice(0,count).includes(a.id)));
  }
});
test('só envia nome ativo, preserva cor e recuperação e aplica perfil O1', () => {
  const data = draft(state);
  data.names[0]='  Sol '; data.names[3]='Lua'; data.count=3;
  data.alerts=false; data.profile='Noite';
  assert.deepEqual(changes(state,data), [['account-count',3],['identity',{id:0,name:'Sol',color:'#abcdef'}],
    ['health-options',{alerts:false,autoRecover:true}],['profile-apply','Noite']]);
  assert.equal(state.accounts[0].name,'C0');
});
