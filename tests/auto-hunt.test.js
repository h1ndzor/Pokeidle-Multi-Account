'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { decide, validSlug } = require('../src/auto-hunt');
const { createGameState } = require('../src/game-watch');
const { createExecutor } = require('../src/hunt-executor');
const flush = () => new Promise(resolve => setImmediate(resolve));
const safe = { enabled:true, active:true, inSchedule:true, online:true, place:'centro',
  slug:'rota-1', xp:0, ready:true, supplies:true, access:true, clear:true };
function clock() {
  let memory;
  return (now, patch = {}) => {
    const s = { ...safe, frameAt:now, readAt:now, placeFor:now, memory, ...patch };
    const before = structuredClone(s);
    const d = decide(s, now);
    assert.deepEqual(s, before);
    memory = d.memory;
    return d;
  };
}
function waiting() {
  const tick = clock();
  for (let t=0;t<300000;t+=30000) assert.equal(tick(t).action,'esperar');
  return tick;
}
test('5 min completos, stuck permitido; uma ação mesmo com deltas empatados, XP novo ou bloqueio', () => {
  const tick = waiting();
  assert.equal(tick(299999).action,'esperar');
  const d = tick(300000,{problem:'stuck'});
  assert.deepEqual([d.action,d.slug], ['agir','rota-1']);
  for (const patch of [{},{xp:1},{locked:true},{enabled:false},{}])
    assert.equal(tick(300000,patch).action,'cancelar');
});
test('XP no instante limite ganha o desempate; queda também reinicia a contagem', () => {
  const tick = waiting();
  for (const [at,xp] of [[300000,10],[310000,11],[320000,0],[329999,0]])
    assert.equal(tick(at,{xp,graceMs:10000}).action,'esperar');
  assert.equal(tick(330000,{graceMs:10000}).action,'agir');
});
test('não aproveitar XP de antes do Centro nem contar amostra repetida', () => {
  const tick = waiting();
  assert.equal(tick(300000,{placeFor:1000}).action,'esperar');
  assert.equal(tick(310000,{placeFor:11000,readAt:300000,graceMs:10000}).action,'esperar');
  assert.equal(tick(310000,{placeFor:11000,graceMs:10000}).action,'agir');
});
test('lacunas em qualquer relógio reiniciam a espera, inclusive 60 s exatos', () => {
  for (const patch of [{readAt:270000},{frameAt:270000},{}]) {
    const tick = waiting();
    assert.equal(tick(330000,patch).action,Object.keys(patch).length?'cancelar':'esperar');
    assert.equal(tick(330001).action,'esperar');
  }
});
for (const [key,value] of Object.entries({
  enabled:false, active:false, inSchedule:false, online:false, expanded:true, locked:true, tower:true,
  towerPending:true, arena:true, safari:true, mystic:true, home:true, busy:true, manual:true,
  modal:true, problem:'taken', frameAt:300001, readAt:300001, xp:null, placeFor:-1, graceMs:0, slug:''
})) test('veto no instante de agir: '+key, () => {
  const tick=waiting(), d=tick(300000,{[key]:value});
  assert.equal(d.action,'cancelar');
  assert.ok(d.reason && !d.slug);
  assert.equal(tick(300001).action,'esperar');
});
test('só Centro e XP inteiro conhecido', () => {
  for (const place of ['arena','torre','safari','mistico','casa','hunt','login','outro',null])
    assert.equal(waiting()(300000,{place}).action,'cancelar');
  for (const xp of [NaN,Infinity,-1,0.5,'0',undefined])
    assert.equal(waiting()(300000,{xp}).action,'cancelar');
});
test('equipe, recursos, acesso e janelas precisam de confirmação', () => {
  for (const key of ['ready','supplies','access','clear']) for (const value of [false,undefined,1])
    assert.equal(waiting()(300000,{[key]:value}).action,'pausar');
});
test('falha pausa até desligar e religar, inclusive depois de sair do Centro', () => {
  const tick=waiting();
  assert.equal(tick(300000,{failed:true}).action,'pausar');
  assert.equal(tick(300001,{place:'hunt'}).action,'pausar');
  assert.equal(tick(300002).action,'pausar');
  tick(300003,{enabled:false});
  assert.equal(tick(300004).action,'esperar');
});
test('três por hora móvel por conta, sem driblar pelo interruptor', () => {
  const tick=clock(), visit=t=>{
    tick(t,{place:'hunt'}); tick(t+1,{placeFor:0});
    return tick(t+2,{placeFor:1,graceMs:1});
  };
  for (const t of [0,10,20]) assert.equal(visit(t).action,'agir');
  tick(25,{enabled:false});
  assert.equal(visit(30).action,'pausar');
  assert.equal(waiting()(300000).action,'agir');
  assert.equal(visit(3599999).action,'pausar');
  assert.equal(tick(3600002,{graceMs:1}).action,'esperar');
  assert.equal(tick(3600003,{graceMs:1}).action,'agir');
});
test('slug estrito antes do corte e antes de agir', () => {
  assert.ok(validSlug('A_1-'+'a'.repeat(36)));
  for (const slug of ['a'.repeat(41),'a\n',' x','a/b','..','?hunt=x','x%20','https://x',null,1,{}]) {
    assert.ok(!validSlug(slug));
    assert.equal(waiting()(300000,{slug}).action,'cancelar');
  }
});
test('vigia compartilha origem da Torre; não aprende no Centro e esquece na reconexão', () => {
  let now=100;
  const g=createGameState({now:()=>now}), read=()=>g.autoHuntSnapshot();
  const frame=(estado,t='estado')=>g.onFrame(JSON.stringify({t,estado}));
  const probe=()=>g.setProbe({inGame:true,session:{xpTreinador:42}});
  g.socketOpened(); frame({huntSlug:'rota-1'},'welcome'); probe();
  assert.equal(read().slug,g.hunt());
  frame({huntSlug:'rota-2'}); frame({noCentro:true,huntSlug:'outra',safari:{dentro:true},torre:{andar:2}});
  const s=read();
  assert.deepEqual([s.place,s.slug,s.xp,s.safari,s.tower],['centro','rota-2',42,true,true]);
  g.socketClosed(); assert.equal(read().online,false);
  g.socketOpened(); frame({noCentro:true,huntSlug:'rota-2'},'welcome');
  assert.equal(read().readAt,null); probe(); assert.equal(read().slug,'');
  frame({noCentro:false}); assert.equal(read().slug,'rota-2');
  frame({huntSlug:'x'.repeat(41)}); assert.equal(read().slug,'');
  frame({huntSlug:'rota-3'}); now+=60000; frame({noCentro:true});
  assert.equal(read().slug,'');
  frame({noCentro:false}); g.reset(); assert.equal(read().slug,'');
});

test('preferência só pela tela desbloqueada, com id inteiro de 0 a 3 e booleano', () => {
  const {allowed}=require('../src/command-guard');
  const ok={id:0,enabled:true};
  for (const origin of ['lock','report','rail','recovery','game']) assert.equal(allowed(origin,'auto-hunt',ok),false);
  assert.equal(allowed('ui','auto-hunt',ok,true),false);
  for (const value of [undefined,null,{},[],{...ok,slug:'rota'},...[-1,4,0.2,'1'].map(id=>({id,enabled:true})),
    ...[1,0,'true',null,{}].map(enabled=>({id:0,enabled}))])
    assert.equal(allowed('ui','auto-hunt',value),false);
  for (const value of [ok,{id:3,enabled:false}]) assert.equal(allowed('ui','auto-hunt',value),true);
});

test('depois de ação manual, a leitura anterior não antecipa a carência', () => {
  const tick = waiting();
  tick(290000,{manual:true,readAt:270000});
  assert.equal(tick(290001,{readAt:270000}).action,'esperar');
  assert.equal(tick(300000,{graceMs:10000}).action,'esperar');
  assert.equal(tick(300001,{graceMs:10000}).action,'agir');
});

test('main e vigia: Centro sem XP exige origem autorizada, sem destino na interface; agenda, Torre e bloqueio vetam', () => {
  const src = require('node:fs').readFileSync(require.resolve('../src/main'),'utf8');
  const block = src.slice(src.indexOf('const autoHuntStatus'),src.indexOf('function publish()'));
  let at = 1000;
  const game=createGameState({now:()=>at});
  game.socketOpened();
  game.onFrame(JSON.stringify({t:'welcome',estado:{huntSlug:'rota-secreta'}}));
  const idle = () => false, idleView = () => ({busy:false});
  const config = {url:'https://pokeidle.io',huntV2:require('../src/hunt-v2').carregar(),huntAttempts:[[]],autoHunt:[true], enabled:[true], accountCount:1, torreAuto:{enabled:[false]}, schedules:[{enabled:false}]};
  const ctx = {
    Date:class extends Date { static now() { return at; } },
    accounts:[{view:{webContents:{isDestroyed:idle,isLoadingMainFrame:idle,getURL:()=> 'https://fora.invalid/'}}, health:{state:idleView},votePopups:{isOpen:idle}}],
    createExecutor:opts=>require('../src/hunt-executor').createExecutor({...opts,now:()=>at}),
    torreSwap:{busy:idle},
    huntV2:require('../src/hunt-v2'),save:idle,autoHunt:require('../src/auto-hunt'), config, closing:false, changingAccounts:new Set(),
    gameStates:new Map([[0,game]]),gate:{locked:false},selected:null,schedule:{inside:idle},
    mobileHolds:require('../src/mobile-actions').createMobileHolds(),
    torreAuto:{occupied:idle,busy:idle,dayState:()=> 'desconhecida'},choiceRunner:{blocked:idle},
    recovery:[],passe:{summary:idleView},ultra:{summary:idleView},sniper:{state:idleView,cockpitOpen:idle},hunt:{state:idleView}
  };
  require('node:vm').runInNewContext(block+'\nthis.status = () => { observeAutoHunt(0); return autoHuntStatus[0]; };',ctx);
  const read = () => {
    game.onFrame(JSON.stringify({t:'estado',estado:{noCentro:true}}));
    game.setProbe({inGame:true,session:{xpTreinador:100}});
    return ctx.status();
  };
  for (;at<301000;at+=30000) assert.match(read().reason,/Aguardando/);
  const status=read();
  assert.deepEqual(Object.keys(status).sort(),['enabled','paused','reason']);
  assert.match(status.reason,/cancelado/);
  assert.doesNotMatch(status.reason,/rota-secreta/);
  config.torreAuto.enabled[0]=true;
  assert.match(read().reason,/Torre/);
  config.schedules[0].enabled=true;
  assert.match(read().reason,/horário/);
  ctx.gate.locked=true;
  assert.match(read().reason,/bloqueado/);
  ctx.gate.locked=false;
  config.schedules[0].enabled=config.torreAuto.enabled[0]=false;
  assert.match(read().reason,/Aguardando/);
  // Pausa temporária do celular: fica suspenso sem parecer desligado; retomar volta ao normal.
  ctx.mobileHolds.pause(0);
  const paused = read();
  assert.deepEqual([paused.enabled, /Pausado pelo celular/.test(paused.reason)], [true, true]);
  assert.equal(config.autoHunt[0], true);
  assert.equal(ctx.mobileHolds.resume(0), true);
  assert.match(read().reason,/Aguardando/);
});

test('pausa temporária preserva falha, tentativas e bloqueio; só desligar local reconhece', () => {
  let memory = { attempts: [100, 200], used: true, failed: true };
  const run = (now, patch) => {
    const s = { ...safe, frameAt: now, readAt: now, placeFor: 300000, memory, ...patch };
    const before = structuredClone(s);
    const d = decide(s, now);
    assert.deepEqual(s, before);
    memory = d.memory;
    return d;
  };
  let d = run(2000, { suspended: true });
  assert.deepEqual([d.action, d.memory.failed, d.memory.attempts], ['cancelar', true, [100, 200]]);
  d = run(2001, { suspended: false });
  assert.equal(d.action, 'pausar');
  assert.match(d.reason, /Falha no retorno/);
  assert.deepEqual([d.memory.failed, d.memory.attempts], [true, [100, 200]]);
  // Desligar localmente continua sendo o reconhecimento explícito, mesmo suspenso.
  d = run(2002, { suspended: true, enabled: false });
  assert.match(d.reason, /Desligado/);
  assert.equal(d.memory.failed, false);
});

test('executor real: pausa móvel não apaga falha; só o desligamento local libera', async () => {
  let at = 1000000;
  const wc = {
    url: 'https://pokeidle.io/', mainFrame: {},
    isDestroyed: () => false, getURL() { return this.url; }, isLoadingMainFrame: () => false,
    loadURL() { return Promise.reject(new Error('falha')); },
    reload() {}, reloadIgnoringCache() {},
    executeJavaScriptInIsolatedWorld: () => Promise.resolve(true)
  };
  const sample = { enabled: true, suspended: false, active: true, inSchedule: true, online: true,
    place: 'centro', placeFor: 300000, enteredAt: 0, connection: Symbol(), document: Symbol(),
    slug: 'rota-1', base: 'https://pokeidle.io/', wc, attempts: [at - 1000, at - 2000], graceMs: 1,
    xp: 10, readAt: at, frameAt: at, switchEnabled: false };
  const e = createExecutor({ now: () => at, read: () => ({ ...sample }),
    persist() {}, note() {} });
  const tick = patch => {
    at += 10; Object.assign(sample, { readAt: at, frameAt: at }, patch);
    return e.observe(0);
  };
  tick(); // primeira amostra inicia a espera
  tick(); // reserva o retorno; a navegação falha
  await flush();
  assert.equal(e.available(0), false, 'a falha bloqueia a conta');
  // Pausa do celular: segue bloqueada, sem reconhecer a falha nem limpar tentativas.
  for (let n = 0; n < 2; n++) {
    tick({ suspended: true });
    assert.equal(e.available(0), false);
  }
  // Retomar não libera a proteção.
  const resumed = tick({ suspended: false });
  assert.equal(resumed.paused, true);
  assert.match(resumed.reason, /Confira e desligue\/ligue/);
  assert.equal(e.available(0), false);
  // Só o desligamento local reconhece.
  tick({ enabled: false });
  assert.equal(e.available(0), true);
});
