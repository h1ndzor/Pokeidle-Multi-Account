const test=require('node:test'),a=require('node:assert/strict'),p=require('../src/period-summary');
test('domingo envia semana fechada e troca depois da hora',()=>{
 a.deepEqual(p.period(new Date(2026,11,13,22),true,22).filter((_,i)=>i===0||i===6),['2026-12-06','2026-12-12']);
 a.deepEqual(p.period(new Date(2026,11,13,21),false,22),['2026-12-11']);
});
test('não expõe conta no modo privado nem estima por taxa',()=>{
 const s=p.format({},['2026-11-01'],true,4);a.match(s,/XP: indisponível/);a.doesNotMatch(s,/Conta/);
 a.equal(p.validPref({...p.defaults,secret:'x'}),false);a.equal(p.validPref({...p.defaults,hour:24}),false);
});
test('reserva persistente e retomada de um período com leituras; sem rede',t=>{
 const fs=require('node:fs'),dir=fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'period-')),file=dir+'/stats';
 t.after(()=>fs.rmSync(dir,{recursive:true}));const store=p.open(file,fs),at=+new Date(2026,11,1,15);
 const read=(n,dt)=>store.sample(0,{inGame:true,nick:'oculto',session:{ms:dt,gold:n,xpTreinador:2*n}},true,at+dt,7);
 read(10,0);read(20,20000);store.record(0,2,at);store.record(0,0,at);
 const keys=store.due('daily',new Date(2026,11,12),22);a.deepEqual(keys,['2026-12-01']);a.match(store.message(keys,false,1),/XP: 20 · gold: 10 · abates: 1 · shinies: 1/);
 a.equal(store.claim('daily',keys),true);a.equal(p.open(file,fs).claim('daily',keys),false);a.doesNotMatch(fs.readFileSync(file,'utf8'),/oculto/);
 fs.writeFileSync(file,'{"estranho":0}');a.throws(()=>p.open(file,fs).message(keys,true,1));
});
test('backup e IPC recusam campos extras, perfis auxiliares e bloqueio',()=>{
 const b=require('../src/backup'),g=require('../src/command-guard'),v={daily:true,weekly:false,hour:6};
 a.deepEqual(b.exportOf({periodSummary:v,remote:{chat:'123'},periodStats:{}}).preferencias,{periodSummary:v});
 a.deepEqual(b.exportOf({periodSummary:{...v,token:'x'}}).preferencias,{});
 for(const [cmd,value] of [['period-options',v],['period-test',undefined]]){
 a.ok(g.allowed('ui',cmd,value));a.ok(!g.allowed('ui',cmd,value,true));a.ok(!g.allowed('rail',cmd,value));}
});
