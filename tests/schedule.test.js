const {test}=require('node:test'), assert=require('node:assert/strict');
const {valid,normalize,inside,decision}=require('../src/schedule');
const pref={enabled:true,ranges:[{days:[6],start:'22:00',end:'02:00'},{days:[1,3],start:'08:00',end:'10:00'}]};
const at=(day,h,m=0)=>new Date(2026,11,6+day,h,m);
test('faixas locais semiabertas e virada da semana',()=>{
  for (const [d,h,m,yes] of [[6,22,0,true],[0,1,59,true],[0,2,0,false],[1,8,0,true],[3,9,59,true],[1,10,0,false],[2,9,0,false]]) assert.equal(inside(pref,at(d,h,m)),yes);
});
test('preferência fechada, falha desliga só a agenda inválida',()=>{
  assert.ok(valid(pref));
  for(const bad of [{enabled:true,ranges:[]},{...pref,unexpected:1},{enabled:true,ranges:Array(9).fill(pref.ranges[0])},...[
    {days:[7]}, {days:[]},{days:[1,1]},{start:'24:00'},{end:'22:00'},{extra:true}
  ].map(p=>({enabled:true,ranges:[{...pref.ranges[0],...p}]}))]) {
    assert.ok(!valid(bad));assert.deepEqual(normalize([pref,bad,null,null]).map(v=>v.enabled),[true,false,false,false]);
  }
});
test('ocupação adia novamente; saltos civis não ignoram carência monotônica',()=>{
 const s={pref,date:at(2,10),mono:300000,until:0,awake:true,manual:true};
 const nap=decision(s);assert.equal(nap.action,'sleep');
 assert.equal(decision({...s,date:at(1,9),awake:false,until:nap.until}),null);
 assert.equal(decision({...s,date:at(1,9),awake:false,mono:nap.until,until:nap.until}).action,'wake');
 const d=decision({...s,busy:true});assert.equal(d.until,s.mono+900000);
 assert.equal(decision({...s,busy:true,mono:d.until,until:d.until}).action,'defer');
 for(const change of [{locked:true},{manual:false},{date:new Date(NaN)}]) assert.equal(decision({...s,...change}),null);
});
test('comando só da tela principal desbloqueada e backup estrito',()=>{
 const {allowed}=require('../src/command-guard'), {exportOf,parseBackup}=require('../src/backup');
 for(const origin of ['rail','recovery','status','lock','focus-column']) assert.equal(allowed(origin,'schedule-save',{id:0,pref}),false);
 assert.ok(allowed('ui','schedule-save',{id:3,pref}));
 assert.ok(!allowed('ui','schedule-save',{id:4,pref}));
 assert.ok(!allowed('ui','schedule-save',{id:1,pref},true));
 const schedules=[pref,...normalize(null).slice(1)], file=exportOf({schedules});
 assert.deepEqual(parseBackup(JSON.stringify(file)).preferencias.schedules,schedules);
 file.preferencias.schedules[2].secret='abc';assert.ok(!parseBackup(JSON.stringify(file)).preferencias.schedules);
});
test('telemetria só autoriza lugar conhecido com conexão viva e dados recentes',()=>{
 const {createGameState}=require('../src/game-watch'); let n=1e5;
 const g=createGameState({now:()=>n});const frame=(t,estado)=>g.onFrame(JSON.stringify({t,estado}));
 assert.equal(g.safeToHibernate(),false);g.socketOpened();frame('welcome',{huntSlug:'x',noCentro:false});
 assert.equal(g.safeToHibernate(),true);
 for(const loc of [{torre:{andar:2}},{boss:{arena:true}},{mistico:true},{safari:{dentro:true}}]){
   frame('estado',{cheio:true,noCentro:false,huntSlug:'x',...loc});assert.equal(g.safeToHibernate(),false);
 }
 frame('estado',{cheio:true,noCentro:true}); assert.equal(g.safeToHibernate(),true);
 n+=60000;assert.equal(g.safeToHibernate(),false);g.socketClosed();assert.equal(g.safeToHibernate(),false);
});
test('integração: proteção reavaliada após I/O e desligamento manual durante hibernação',async()=>{
 const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
 const main=fs.readFileSync(path.join(__dirname,'../src/main.js'),'utf8');
 const outside={enabled:true,ranges:[{days:[0],start:'01:00',end:'02:00'}]};
 let protectedNow=false,closeCount=0,writes=0,changeDuringRead=false;
 const empty=()=>{}, no=()=>false, status=()=>({busy:false});
 const am={forget:empty,busy:no,blocked:no,summary:status,state:status};
 const wc={session:{cookies:{flushStore:async()=>{}}},executeJavaScript:async()=>{protectedNow=changeDuringRead;return true;},close:()=>++closeCount};
 const s={config:{accountCount:4,enabled:[true],schedules:[outside]},accounts:[{view:{webContents:wc},health:{stop:empty},votePopups:{close:empty,isOpen:no}}],
  schedule:require('../src/schedule'),Date:class extends Date{constructor(){super(2026,11,7,12);}},performance:{now:()=>1000},setTimeout,clearTimeout,
  closing:false,win:{isDestroyed:no,contentView:{removeChildView:empty}},gate:{locked:false},monitor:{...am,safeToHibernate:()=>!protectedNow,accountState:()=>null},inProtectedPlace:no,
  torreAuto:am,choiceRunner:am,passe:am,ultra:am,hunt:am,sniper:{...am,cockpitOpen:no,closeCockpit:empty},torreSwap:am,
  appLog:{info:empty,error:()=>assert.fail('erro inesperado')},layout:empty,updateMetrics:empty,publish:empty,selected:null,save:()=>++writes};
 vm.runInNewContext(main.slice(main.indexOf('const changingAccounts'),main.indexOf('// Posição salva')),s);
 changeDuringRead=true;await s.applySchedule(0);assert.equal(closeCount,0);
 changeDuringRead=false;protectedNow=false;vm.runInNewContext('scheduleUntil[0]=0',s);
 await s.applySchedule(0);assert.equal(closeCount,1);assert.equal(writes,0);assert.equal(s.config.enabled[0],true);
 await s.setAccountEnabled(0,false);assert.equal(s.config.enabled[0],false);assert.equal(writes,1);
 s.config.schedules[0]={enabled:false,ranges:[]};assert.equal(s.scheduledDecision(0),null);
});
