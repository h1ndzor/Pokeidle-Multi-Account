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
test('reabertura, senha e silêncio: despacha uma vez por tipo, só totais',async t=>{
 const fs=require('node:fs'),dir=fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'resume-'));
 t.after(()=>fs.rmSync(dir,{recursive:true}));const file=dir+'/stats',s=p.open(file,fs);
 s.record(0,0,+new Date(2026,11,12,14));s.flush();
 let locked=true,now=new Date(2026,11,14,2);const sent=[];
 const setup=()=>p.dispatcher({store:p.open(file,fs),clock:()=>now,paused:()=>locked,
  config:()=>({periodSummary:{daily:true,weekly:true,hour:22},quietHours:{enabled:true,start:'22:00',end:'07:00'},privateAlerts:true,accountCount:2}),
  send:async msg=>sent.push(msg)});
 const run=setup();await run(true);await run();locked=false;await run();a.deepEqual(sent,[]);
 now=new Date(2026,11,14,7);await Promise.all([run(),run()]);await setup()();
 a.equal(sent.length,2);for(const msg of sent){a.match(msg,/^[\d a-]+\nTotal — [^\n]+$/);a.match(msg,/shinies: 1/);}
});
test('meia-noite reparte tempo; dias civis permanecem corretos no DST',t=>{
 const old=process.env.TZ;process.env.TZ='America/New_York';t.after(()=>{if(old===undefined)delete process.env.TZ;else process.env.TZ=old;});
 for(const [month,date,hours] of [[2,8,23],[10,1,25]]){
  const start=new Date(2026,month,date),end=new Date(2026,month,date+1);
  a.equal((end-start)/3600000,hours);a.deepEqual(p.period(end,false,0),[p.day(start)]);
  let saved;const fs={statSync(){throw Object.assign(Error(),{code:'ENOENT'});},writeFileSync(_,data){saved=JSON.parse(data);},renameSync(){}};
  const store=p.open('stats',fs);for(const t of [+end-10000,+end+15000])store.sample(0,{inGame:true},true,t,1);
  store.flush();a.equal(saved.days[p.day(start)][0][4],10000);a.equal(saved.days[p.day(end)][0][4],15000);
 }
});
