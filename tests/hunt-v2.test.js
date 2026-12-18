'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {allowed} = require('../src/command-guard');
const {defaults,criar,carregar} = require('../src/hunt-v2');
const {createExecutor} = require('../src/hunt-executor');
const command='auto-hunt-v2-config';
const pref={...defaults,sugerirHunt:true};
const troca={...pref,modo:'trocar'};
const inicio=10000000;
function setup(disco) {
  const rows=carregar(disco), alerts=[], urls=[];
  const base='https://pokeidle.io/', wc={getURL:()=>base,isDestroyed:()=>false,
    isLoadingMainFrame:()=>false,loadURL:url=>{urls.push(url);return new Promise(()=>{});}};
  const x={base,wc,active:true,enabled:false,inSchedule:true,online:true,welcomed:true,
    document:Symbol(),connection:Symbol(),place:'hunt',slug:'rota',xp:11,attempts:[]};
  const h={rows,x,alerts,urls,at:inicio,log:[]};
  const now=()=>h.at;
  const read=id=>({...x,readAt:now(),frameAt:now(),switchEnabled:x.enabled && rows[id].pref.modo==='trocar'});
  const save=()=>{h.disco=structuredClone(rows);};
  const executor=createExecutor({read,now,paused:(...a)=>h.log.push(a),note:()=>{},later:fn=>{h.timer=fn;},persist:(_,v)=>{x.attempts=v;save();}});
  const leitor=async()=>({
    evento:{ativo:true,bonusFarm:0,bonusXp:500,bonusShiny:0,restaSegundos:5000-(now()-inicio)/1000},
    ranking:[{regiao:'outland-1',slug:'ilha',liberada:true,inviavel:false,nivel:1,xpH:12,abatesH:10}],
    legivel:true,confiavel:true,...h.override
  });
  const m=h.m=criar({rows,read,now,executor,save,diagnose:(...a)=>h.log.push(a),alert:(...a)=>alerts.push(a),
    leitor:async()=>{h.reads=(h.reads||0)+1;return h.leitor ? h.leitor() : leitor();}});
  h.tick=async(ms=30000)=>{h.at+=ms;await m.tick(0);return m.estado(0).melhorHunt;};
  h.arm=()=>{x.enabled=true;m.configurar(0,troca);};
  return h;
}
test('guard exige contrato completo, origem UI e desbloqueio',()=>{
  const v={id:0,...pref};
  assert.ok(allowed('ui',command,v));
  assert.ok(allowed('ui',command,{id:3,...troca}));
  assert.ok(!allowed('ui',command,v,true));
  assert.ok(!allowed('rail',command,v));
  for (const patch of [{id:-1},{id:4},{id:1.1},{sugerirHunt:1},{modo:'auto'},{plano:'ouro'},
    {limiarXpEvento:'200'},{limiarXpEvento:10001},{restanteMinimoEvento:-1},{carencia:119},
    {carencia:86401},{carencia:NaN},{slug:'ilha'},{aceito:true}])
    assert.equal(allowed('ui',command,{...v,...patch}),false);
  for (const bad of [null,[],{},pref,{id:0}]) assert.equal(allowed('ui',command,bad),false);
});
test('main confirma troca por conta; cancelar ou desativar retorno revoga o pedido',async()=>{
  const src=require('node:fs').readFileSync(require.resolve('../src/main'),'utf8');
  const block=src.slice(src.indexOf("else if (command === 'auto-hunt-v2-config')"),src.indexOf("else if (command === 'torre-escolha')"));
  const h=setup(),config={autoHunt:[false],accountCount:1,huntV2:h.rows};
  const ctx={allowed,config,accounts:[{}],gate:{locked:false},closing:false,win:{},state:()=>null,
    dialog:{showMessageBox:async()=>({response:ctx.answer})},huntMotor:h.m,observeAutoHunt:()=>{}};
  const run=require('node:vm').runInNewContext('(async(command,value)=>{if(false){} '+block+'})',ctx);
  const ask=()=>run(command,{id:0,...troca});
  await assert.rejects(ask(),/Ative/);
  config.autoHunt[0]=true;
  ctx.answer=0;await ask();
  assert.equal(h.m.estado(0).modo,'sugerir');
  ctx.answer=1;await ask();
  assert.equal(h.m.estado(0).modo,'trocar');
  await run('auto-hunt',{id:0,enabled:false});
  assert.equal(h.m.estado(0).modo,'sugerir');
});
test('desligado não lê; sugerir independe do retorno e avisa uma vez por destino e conta',async()=>{
  const h=setup();
  await h.tick();
  assert.ok(!h.reads);
  h.m.configurar(0,pref);
  assert.deepEqual((await h.tick()).acao,'sugerir');
  await h.tick();
  h.m.configurar(1,pref);
  await h.m.tick(1);
  assert.deepEqual(h.alerts.map(a=>a[0]),[0,1]);
  assert.equal(h.urls.length,0);
  assert.equal(h.m.estado(0).evento.bonusXp,500);
  assert.equal(h.m.estado(0).melhorHunt.objetivo,'xp');
  assert.equal(h.m.estado(0).minutosHoje.xp,0);
});
test('cotas só contam tempo efetivo na hunt indicada, sem guiar troca',async()=>{
  const h=setup();
  h.m.configurar(0,pref);
  h.x.slug='ilha';
  await h.tick();await h.tick();await h.tick();
  assert.equal(h.m.estado(0).minutosHoje.xp,1);
  await h.tick(310000);
  assert.equal(h.m.estado(0).minutosHoje.xp,1);
  h.at+=86400000;
  assert.equal(h.m.estado(0).minutosHoje.xp,0);
  assert.equal(h.alerts.length,0);
});
test('troca confirmada por duas leituras, reinício sem autorização preserva carência e teto diário',async()=>{
  const h=setup();h.arm();
  assert.equal((await h.tick()).acao,'esperar');
  assert.equal((await h.tick()).acao,'trocar');
  assert.deepEqual(h.urls,['https://pokeidle.io/?hunt=ilha']);
  assert.deepEqual(h.disco[0].intervalo.aceitas,[h.at]);
  const b=setup(h.disco);
  assert.equal(b.m.estado(0).modo,'sugerir');
  b.arm();
  assert.match((await b.tick(70000)).motivo,/Carência/);
  assert.equal(b.urls.length,0);
  b.rows[0].intervalo.aceitas=Array(12).fill(inicio-4000000);
  assert.match((await b.tick()).motivo,/Limite/);
});
test('veto durante leitura, intervenção, troca de documento ou sinal duvidoso: esperar',async()=>{
  for(const patch of [{arena:true},{tower:true},{towerPending:true},{safari:true},{mystic:true},{home:true},
    {locked:true},{busy:true},{inSchedule:false},{expanded:true},{online:false},{document:Symbol()}]){
    const h=setup();h.arm();await h.tick();
    h.leitor=()=>{Object.assign(h.x,patch);return null;};
    assert.equal((await h.tick()).acao,'esperar');
    assert.equal(h.urls.length,0);
  }
  for (const override of [{legivel:false},{confiavel:false},{ranking:[]}]){
    const h=setup();h.arm();await h.tick();h.override=override;
    assert.equal((await h.tick()).acao,'esperar');
    assert.equal(h.urls.length,0);
  }
  const h=setup();h.arm();await h.tick();
  const pending=h.tick();h.m.interromper(0);await pending;
  assert.equal(h.urls.length,0);
  h.leitor=()=>null;
  assert.equal((await h.tick()).acao,'esperar');
});
test('relógio parado, outra conexão ou autorização revogada nunca executam troca',async()=>{
  for (const veto of ['parado','conexao','consentimento','limite']) {
    const h=setup();h.arm();
    if (veto==='parado') h.override={evento:{ativo:true,bonusXp:500,bonusFarm:0,bonusShiny:0,restaSegundos:5000}};
    await h.tick();
    if (veto==='conexao') h.x.connection=Symbol();
    if (veto==='consentimento') h.x.enabled=false;
    if (veto==='limite') h.rows[0].intervalo.aceitas=Array(3).fill(inicio-900000);
    assert.equal((await h.tick()).acao,'esperar');
    assert.deepEqual(h.urls,[]);
  }
});

test('v2: leituras nulas por conta, exceção sem conteúdo e sem troca',async()=>{
  const h=setup();h.arm();
  h.leitor=()=>null;
  await h.tick();await h.tick();
  h.leitor=()=>{throw Error('segredo');};
  await h.tick();
  assert.equal(h.m.estado(0).leiturasNulas,2);
  assert.equal(h.m.estado(1).leiturasNulas,0);
  assert.deepEqual(h.log,[[0,'nula',1],[0,'nula',2],[0,'falha']]);
  assert.deepEqual(h.urls,[]);
});

test('v2: pausa do executor e falha de navegação geram motivos curtos',async()=>{
  const h=setup();h.arm();
  h.x.attempts=[inicio-3,inicio-2,inicio-1];
  await h.tick();await h.tick();await h.tick();
  assert.deepEqual(h.log,[[0,'Limite de três retornos por hora']]);
  const b=setup();b.arm();
  b.x.wc.loadURL=()=>Promise.reject(Error('segredo'));
  await b.tick();await b.tick();
  assert.match(b.log[0][1],/^Falha ao navegar/);
  assert.doesNotMatch(JSON.stringify(b.log),/segredo/);
});

test('v2: rejeição no temporizador interrompe e registra sem repetir nem revelar exceção',async()=>{
  const src=require('node:fs').readFileSync(require.resolve('../src/main'),'utf8');
  const block=src.slice(src.indexOf('const huntTimer ='),src.indexOf('huntTimer.unref'));
  const log=[],stops=[];
  const diagnostics=require('../src/diagnostics').createDiagnostics({warn:(_,m)=>log.push(m)},()=>0);
  const ctx={diagnostics,config:{huntV2:[{pref}]},accounts:[{}],closing:false,gate:{locked:false},
    setInterval:f=>{ctx.run=f;},huntMotor:{tick:async()=>{throw Error('segredo');},interromper:id=>stops.push(id)}};
  require('node:vm').runInNewContext(block,ctx);
  ctx.run();ctx.run();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(stops,[0,0]);
  assert.deepEqual(log,['Conta 1: falha no temporizador']);
  diagnostics.hunt(0,'nula',1);diagnostics.hunt(0,'nula',2);
  diagnostics.pause(0,'segredo');
  assert.deepEqual(log.slice(1),['Conta 1: leituras nulas da /hunt: 1','Conta 1: pausa: Sem confirmação']);
});

test('v2: falha no temporizador de confirmação pausa sem repetir a navegação',async()=>{
  const h=setup();h.arm();
  await h.tick();await h.tick();
  Object.defineProperty(h.x,'online',{get(){throw Error('nome privado');}});
  h.timer();h.timer();
  assert.deepEqual(h.log,[[0,'Falha no temporizador de confirmação. Confira e desligue/ligue a opção.']]);
  assert.equal(h.urls.length,1);
});
