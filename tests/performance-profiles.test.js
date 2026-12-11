const test = require('node:test'), assert = require('node:assert/strict');
const p = require('../src/performance-profiles'), {allowed} = require('../src/command-guard');
const {summarize} = require('../src/process-usage');
const config = () => ({performanceProfile:null, lightMode:false, economy:false, keepAwake:true, memory:{enabled:false, hours:2, limitMb:800}});
test('Cada perfil aplica a prévia e desfaz para o estado personalizado anterior', () => {
  const c = config(), old = structuredClone(c);
  assert.equal(p.describe(c).length,5);
  for (const {id,changes} of p.describe(c)) {
    const before = p.apply(c,id);
    assert.equal(p.active(c),id);
    assert.ok(changes.length);
    assert.deepEqual(p.describe(c).find(i=>i.id===id).changes,[]);
    p.restore(c,before); assert.deepEqual(c,old);
  }
});
test('Alteração manual personaliza, perfil incompatível ou desconhecido não é carregado', () => {
  const c=config(); p.apply(c,'Economia'); c.economy=false; assert.equal(p.active(c),null);
  c.performanceProfile='constructor'; assert.equal(p.active(c),null);
});
test('Somente a UI aplica um ID conhecido ou desfaz sem argumento', () => {
  for (const bad of ['__proto__', {}, true, 0, null, '']) {
    assert.throws(()=>p.apply(config(),bad)); assert.equal(allowed('ui','profile-apply',bad),false);
    assert.equal(allowed('ui','profile-undo',bad),false);
  }
  assert.ok(allowed('ui','profile-apply','Jogando')); assert.ok(allowed('ui','profile-undo'));
  for(const origin of ['status','rail','report','recovery','focus-column']) {
    assert.equal(allowed(origin,'profile-apply','Noite'),false); assert.equal(allowed(origin,'profile-undo'),false);
  }
});
test('Backup só transporta perfil conhecido ou Personalizado', () => {
  const {exportOf,parseBackup} = require('../src/backup');
  for(const id of ['Noite',null,'estranho']) {
    const b=exportOf({performanceProfile:id});
    assert.equal(parseBackup(JSON.stringify(b)).preferencias.performanceProfile,id==='estranho'?undefined:id);
  }
});
test('Uso por PID: privado no Windows, residente quando disponível, sem dupla contagem ou soma parcial', () => {
  const a={pid:1,cpu:{percentCPUUsage:2},memory:{privateBytes:3072,workingSetSize:4096}};
  const b={...a,pid:2};
  assert.deepEqual(summarize([a,a,b],'win32',{get: m => m.pid === 1 ? 1 : 2}),{cpu:4,memory:3});
  assert.equal(summarize([a,b],'darwin').memory,8);
  assert.equal(summarize([a,{...b,memory:{workingSetSize:1}}],'win32').memory,null);
  assert.equal(summarize([{...a,memory:undefined}],'linux').memory,null);
});
