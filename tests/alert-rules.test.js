const test=require('node:test'),assert=require('node:assert/strict'),{valid,create}=require('../src/alert-rules');
const rule={enabled:true,type:'xpH',account:-1,limit:100,minutes:5};
test('preferências fechadas e densas',()=>{
 for(const bad of [null,Array(2),Array(6).fill(rule),[{...rule,limit:'1'}],[{...rule,type:'eval'}],[{...rule,extra:true}]]) assert.equal(valid(bad),false);
});
test('janela contínua, falha de leitura, reentrada e cooldown por conta',()=>{
 const e=create(), tick=(t,n=2)=>e.sample([rule],0,{xpH:n},t*60000).length;
 for(let t=0;t<5;t++)assert.equal(tick(t),0);
 assert.equal(tick(5),1);assert.equal(tick(6),0);tick(7,null);
 for(let t=8;t<=40;t++)assert.equal(tick(t),0);
 tick(41,101);for(let t=42;t<47;t++)assert.equal(tick(t),0);assert.equal(tick(47),1);
});
test('drop é evento, não estado; sem leitura exige janela observada',()=>{
 const e=create(), d=[{...rule,type:'drop'}];assert.equal(e.sample(d,0,{drop:true},0).length,1);assert.equal(e.sample(d,0,{drop:true},1).length,0);
 const m=[{...rule,type:'missing'}];for(let t of [0,4,5,6,7,8])assert.equal(e.sample(m,1,{missing:true},t*60000).length,0);
 assert.equal(e.sample(m,1,{missing:true},540000).length,1);
});
test('backup e interface autorizada',()=>{
 const {exportOf}=require('../src/backup'),{allowed}=require('../src/command-guard');
 assert.deepEqual(exportOf({alertRules:[rule]}).preferencias,{alertRules:[rule]});
 assert.deepEqual(exportOf({alertRules:[{...rule,x:''}]}).preferencias,{});
 for (const origin of ['rail','lock','status']) assert.equal(allowed(origin,'alert-rules',[rule]),false);
 assert.equal(allowed('ui','alert-rules',[rule],true),false);assert.equal(allowed('ui','alert-rules',[rule]),true);
});
