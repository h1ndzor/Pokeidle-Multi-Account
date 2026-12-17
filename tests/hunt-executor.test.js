'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {createExecutor} = require('../src/hunt-executor');
const {history} = require('../src/auto-hunt');
const base = 'https://pokeidle.io/';
const flush = () => new Promise(resolve => setImmediate(resolve));
function setup(rows) {
  let at = 1000000;
  const timers = [], notes = [], events = [], disk = history(rows,at);
  const samples = [0,1].map(id => {
    const w = {
      url:base, mainFrame:{}, isDestroyed:()=>!!w.destroyed,
      getURL:()=>w.url, isLoadingMainFrame:()=>!!w.loading,
      loadURL(url) {
        events.push(url);
        w.url=url;
        w.nav=Promise.withResolvers();
        return w.nav.promise;
      },
      reload(){ events.push('reload'); }, reloadIgnoringCache(){ events.push('ignore'); },
      async executeJavaScriptInIsolatedWorld(world,[{code}]) {
        assert.equal(world,1);
        events.push(code.includes('replaceState') ? 'strip' : 'mark');
        if (w.reject) throw Error('private');
        const result = vm.runInContext(code,w.context);
        w.onScript?.();
        return result;
      }
    };
    w.context = vm.createContext({get location(){return new URL(w.url);},
      history:{replaceState(_state,_title,path){w.url=new URL(path,w.url).href;}}});
    return {enabled:true,active:true,inSchedule:true,online:true,place:'centro',placeFor:300000,
      enteredAt:0,connection:Symbol(),document:Symbol(),slug:'rota-'+id,base,wc:w,
      attempts:disk[id],graceMs:1000,xp:10,readAt:at,frameAt:at};
  });
  const h={events,notes,disk,samples,w:samples[0].wc,x:samples[0]};
  const e=h.e=createExecutor({now:()=>at,read:id=>({...samples[id],...h.override?.()}),
    persist(id,values){ if(h.writeFails) throw Error('private'); disk[id]=values; events.push('saved'); },
    note(id,text){notes.push(text);h.onNote?.(id);},
    later(fn,ms){timers.push({fn,at:at+ms});}});
  h.tick=(ms=0,id=0,patch={})=>{
    at+=ms;
    Object.assign(samples[id],{readAt:at,frameAt:at},patch);
    for (const t of timers.splice(0)) if(t.at<=at)t.fn();else timers.push(t);
    return e.observe(id);
  };
  h.start=()=>{h.tick();return h.tick(1000);};
  h.commit=(id=0)=>{const x=samples[id];e.committed(x.wc,x.document=Symbol());};
  h.finish=async(ok=true)=>{
    h.commit();
    if(ok)h.w.nav.resolve();else h.w.nav.reject(Error('private'));
    await flush();
  };
  h.arrive=()=>h.tick(10,0,{connection:Symbol(),place:'hunt'});
  return h;
}
test('reserva e persistência precedem navegação e publicação reentrante; XP exige leitura posterior',async()=>{
  const h=setup();
  h.onNote=id=>h.e.observe(id);
  h.start();
  assert.deepEqual(h.events,['saved',base+'?hunt=rota-0']);
  await h.finish();
  assert.equal(h.w.url,base);
  assert.deepEqual(h.events.slice(2),['mark','strip']);
  h.tick(10,0,{place:'hunt'});
  assert.ok(h.e.busy());
  h.arrive();
  assert.ok(!h.e.busy());
  h.tick(0,0,{xp:11});
  assert.match(h.notes.at(-1),/Aguardando XP/);
  h.tick(10);
  assert.match(h.notes.at(-1),/subir/);
  assert.doesNotMatch(h.notes.join(),/rota-0|private|https:/);
});
test('duas contas não navegam juntas',async()=>{
  const h=setup(); h.tick(0,1);h.start();h.tick(0,1);
  assert.equal(h.samples[1].wc.nav,undefined);
  await h.finish();h.arrive();
  h.tick(1,1);h.tick(1000,1);
  assert.equal(h.samples[1].wc.url,base+'?hunt=rota-1');
});
for (const patch of [{towerPending:true},{busy:true},{locked:true},{inSchedule:false},{active:false},{expanded:true}]) {
  test('revalidação final: '+JSON.stringify(patch),()=>{
    const h=setup();h.tick();
    let n=0;h.override=()=>++n===2 ? patch : {};
    h.tick(1000);
    assert.deepEqual(h.events,[]);
  });
  test('interrupção durante espera: '+JSON.stringify(patch),async()=>{
    const h=setup();h.start();
    assert.ok(h.tick(1,0,patch).paused);
    await h.finish();assert.equal(h.w.url,base);assert.ok(!h.e.busy());
  });
}
test('destino divergente pausa até desligar e religar',async()=>{
  const h=setup();h.start();await h.finish();
  h.x.slug='outra';assert.ok(h.arrive().paused);
  assert.ok(h.tick(100,0,{slug:'rota-0'}).paused);
  h.tick(1,0,{enabled:false});
  assert.equal(h.tick(1,0,{enabled:true}).paused,false);
});
test('retorno imediato ao Centro, mesmo antes da limpeza',async()=>{
  const h=setup();h.start();h.arrive();
  assert.ok(h.tick(1,0,{place:'centro'}).paused);
  await h.finish();assert.equal(h.w.url,base);
});
test('XP parado por 5 min e nova visita não repetem o atalho',async()=>{
  const h=setup();h.start();await h.finish();h.arrive();
  assert.ok(h.tick(300000).paused);
  h.tick(1,0,{place:'centro'});h.tick(1000);
  assert.equal(h.disk[0].length,1);
});
test('timeout limpa documento e ignora conclusão tardia',async()=>{
  const h=setup();h.start();h.commit();
  assert.ok(h.tick(60000).paused);await flush();
  assert.equal(h.w.url,base);h.w.nav.resolve();await flush();
  assert.ok(h.arrive().paused);
});
test('falha após commit limpa, sem registrar erro bruto',async()=>{
  const h=setup();h.start();await h.finish(false);
  assert.equal(h.w.url,base);assert.ok(h.tick().paused);
  assert.doesNotMatch(h.notes.join(),/private/);
});
test('troca de documento durante limpeza impede script',async()=>{
  const h=setup();h.start();h.w.onScript=()=>h.commit();await h.finish();
  assert.ok(!h.events.includes('strip'));assert.ok(h.tick().paused);
});
test('origem divergente nunca recebe script',async()=>{
  const h=setup();h.start();h.w.url='https://fora.invalid/';await h.finish();
  assert.ok(h.tick().paused);assert.ok(!h.events.includes('mark'));
});
test('view destruída não recebe script nem prende a reserva',async()=>{
  const h=setup();h.start();h.w.destroyed=true;await h.finish(false);
  assert.ok(h.tick().paused);assert.ok(!h.e.busy());assert.ok(!h.events.includes('mark'));
});
test('falha ao salvar não navega',()=>{
  const h=setup();h.writeFails=true;assert.ok(h.start().paused);assert.deepEqual(h.events,[]);
});
test('limite sobrevive ao reinício; expira por hora móvel e não bloqueia outra conta',()=>{
  const h=setup([[1,2],[],[],[]]);h.start();
  const b=setup(JSON.parse(JSON.stringify(h.disk)));
  assert.ok(b.start().paused);assert.deepEqual(b.events,[]);
  b.tick(0,1);b.tick(1000,1);assert.equal(b.disk[1].length,1);
  assert.deepEqual(history(h.disk,3600001)[0],[2,1001000]);
});
const main=require('node:fs').readFileSync(require.resolve('../src/main'),'utf8');
const refresh=main.slice(main.indexOf('function refreshAccount('),main.indexOf('function collapseFocus('));
for(const [cache,auto] of [[false,false],[true,false],[false,true]]) {
  for(const mode of ['desligado','pendente','recusada']) test('refresh '+[cache,auto,mode],async()=>{
    const h=setup();
    if(mode!=='desligado')h.start();
    if(mode==='recusada'){h.w.reject=true;await h.finish();assert.ok(h.tick().paused);}
    const account={view:{webContents:h.w},health:{manual(){}}};
    vm.runInNewContext(refresh+';refreshAccount(0,cache,auto)',{
      accounts:[account],cache,auto,config:{},closing:false,huntExecutor:h.e,
      publish(){assert.ok(account.refreshing);}
    });
    if(mode==='desligado')assert.deepEqual(h.events,[cache?'ignore':'reload']);
    else {
      assert.equal(h.events.at(-1),base);
      assert.ok(h.tick().paused);
      h.commit();assert.equal(h.e.refresh(0,h.w),null);
    }
  });
}
test('bloqueio após reservar em disco consome a autorização sem navegar',()=>{
  const h=setup();h.tick();
  let n=0;h.override=()=>++n===3 ? {locked:true} : {};
  assert.ok(h.tick(1000).paused);assert.deepEqual(h.events,['saved']);
});
test('F5 em URL da Torre sem reserva do executor preserva reload normal',()=>{
  const h=setup();h.w.url=base+'?hunt=torre';
  vm.runInNewContext(refresh+';refreshAccount(0)',{
    accounts:[{view:{webContents:h.w}}],config:{},closing:false,huntExecutor:h.e,publish(){}
  });
  assert.deepEqual(h.events,['reload']);
});
test('timeout com carregamento pendente: limpa ao parar, mesmo desligado',async()=>{
  const h=setup();h.start();h.commit();h.w.loading=true;
  h.tick(60000);h.tick(1,0,{enabled:false});assert.ok(!h.events.includes('strip'));
  h.w.loading=false;h.e.stopped(h.w);await flush();
  assert.equal(h.w.url,base);
});
test('sem nova leitura válida não confirma retorno',async()=>{
  const h=setup();h.start();await h.finish();
  h.tick(10,0,{connection:Symbol(),place:'hunt',readAt:undefined});assert.ok(h.e.busy());
  assert.ok(h.tick(60000).paused);
});

test('troca compartilha reserva, limpeza, confirmação por slug e vigia de XP', async()=>{
  const h=setup(), stamps=[];
  Object.assign(h.x,{place:'hunt',welcomed:true,switchEnabled:true});
  const request={slug:'nova',valid:()=>true,accepted:t=>stamps.push(t)};
  h.e.observe(0,false,request);
  assert.deepEqual(h.events,['saved',base+'?hunt=nova']);
  assert.deepEqual(stamps,[1000000]);
  assert.equal(h.e.available(1),false);
  h.tick(10,1,{place:'hunt',welcomed:true,switchEnabled:true});
  h.e.observe(1,false,request);
  assert.equal(stamps.length,1);
  await h.finish();
  assert.equal(h.w.url,base);
  h.tick(10,0,{connection:Symbol(),slug:'nova'});
  assert.equal(h.e.available(1),true);
  assert.equal(h.e.available(0),false);
  h.tick(10,0,{xp:11});
  assert.ok(h.e.available(0));
});
test('veto na última conferência não carimba troca; falha pausa',()=>{
  const h=setup();
  Object.assign(h.x,{place:'hunt',welcomed:true,switchEnabled:true});
  let accepted=false;
  const result=h.e.observe(0,false,{slug:'nova',valid:()=>!h.events.length,accepted:()=>{accepted=true;}});
  assert.deepEqual(h.events,['saved']);
  assert.equal(accepted,false);
  assert.ok(result.paused);
  assert.ok(!h.e.available(0));
});
test('troca exige consentimento, hunt atual, amostra recente e mesmos vetos',()=>{
  for(const patch of [{switchEnabled:false},{enabled:false},{place:'centro'},{welcomed:false},
    {arena:true},{tower:true},{towerPending:true},{safari:true},{mystic:true},{home:true},
    {locked:true},{busy:true},{inSchedule:false},{expanded:true},{readAt:1},{xp:null},{slug:'nova'}]){
    const h=setup();
    Object.assign(h.x,{place:'hunt',welcomed:true,switchEnabled:true},patch);
    h.e.observe(0,false,{slug:'nova',valid:()=>true,accepted:()=>{}});
    assert.deepEqual(h.events,[],JSON.stringify(patch));
  }
});
