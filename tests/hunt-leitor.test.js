'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {ler} = require('../src/hunt-leitor');
const row = {slug:'ilha',regiao:'outland-1',nivel:10,xpH:510,abatesH:30,liberada:true,inviavel:false};
function page(ranking=[row],texto='Evento! +500% XP') {
  const base='https://pokeidle.io/', window={__pokeidleHunt:{ranking}};
  const faixa={querySelector:k=>({textContent:k==='#evento-texto'?texto:'1:20:00'})};
  const document={querySelector:k=>k==='#evento-faixa'?faixa:null};
  const wc={mainFrame:{},isDestroyed:()=>false,isLoadingMainFrame:()=>false,getURL:()=>base,
    executeJavaScriptInIsolatedWorld(world,[{code}]){
      assert.equal(world,1);
      const raw=vm.runInNewContext(code,{window,document});
      wc.after?.();
      wc.raw=structuredClone(raw);
      return wc.raw;
    }};
  return {base,wc,window,document,faixa};
}
test('mundo isolado lê apenas campos previstos, com alternativa pelo DOM',async()=>{
  const p=page([{...row,extra:'ignorar'}]);
  const r=await ler(p);
  assert.equal(r.evento.restaSegundos,4800);
  assert.equal(r.evento.bonusXp,500);
  assert.ok(r.confiavel && r.legivel);
  assert.equal(r.ranking[0].slug,'ilha');
  assert.equal(p.wc.raw.ranking[0].extra,undefined);
  delete p.window.__pokeidleHunt;
  p.document.querySelector=()=>({children:[{dataset:row}]});
  assert.equal((await ler(p)).ranking[0].slug,'ilha');
});
test('sem elementos, página hostil, dados excessivos e acesso por getter',async()=>{
  const p=page(null);
  p.faixa.hidden=true;
  assert.equal(await ler(p),null);
  let calls=0;
  Object.defineProperty(p.window,'__pokeidleHunt',{get(){calls++;throw Error();}});
  p.document.querySelector=()=>{throw Error();};
  assert.equal(await ler(p),null);
  assert.equal(calls,0);
  assert.equal(await ler(page(Array(501).fill(row),'x'.repeat(501))),null);
  assert.equal(await ler(page([{...row,nome:'<b>'}],'<b>+500% XP')),null);
  assert.ok(!(await ler(page([row,row]))).confiavel);
  assert.ok(!(await ler(page([{...row,inviavel:undefined}]))).confiavel);
  assert.ok(!(await ler(page([row],'Evento! +99999% XP'))).legivel);
});
test('valida origem, frame e URL nos dois lados da espera',async()=>{
  for (const key of ['getURL','mainFrame','isLoadingMainFrame']) {
    const p=page();
    p.wc.after=()=>{p.wc[key]=()=> 'https://example.org/';};
    assert.equal(await ler(p),null);
  }
  const p=page();
  p.wc.getURL=()=> 'https://example.org/';
  assert.equal(await ler(p),null);
  assert.equal(p.wc.raw,undefined);
});
test('não empilha leitura no documento pendente nem autoriza Outland ou bônus ambíguos',async()=>{
  const p=page();
  const espera=Promise.withResolvers();
  let chamadas=0;
  p.wc.executeJavaScriptInIsolatedWorld=()=>{chamadas++;return espera.promise;};
  const primeira=ler(p);
  assert.equal(await ler(p),null);
  assert.equal(chamadas,1);
  espera.resolve(null);
  assert.equal(await primeira,null);
  assert.ok(!(await ler(page([{...row,outland:2}]))).confiavel);
  assert.ok(!(await ler(page([row],'Evento! +500% XP e +10% XP'))).confiavel);
});
