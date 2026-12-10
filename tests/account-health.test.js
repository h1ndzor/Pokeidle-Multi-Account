const {test}=require('node:test');const assert=require('node:assert/strict');const {createHealth}=require('../src/account-health');
function setup(log=()=>{}){let options={alerts:true,autoRecover:true},online=true,notifications=0,reloads=0;const jobs=new Map();let id=0;
 const health=createHealth({options:()=>options,online:()=>online,reload:()=>reloads++,notify:()=>notifications++,changed:()=>{},log,later:(fn,delay)=>{jobs.set(++id,{fn,delay});return id},cancel:id=>jobs.delete(id)});
 return {health,jobs,options,setOnline:v=>online=v,get notifications(){return notifications},get reloads(){return reloads},next(){const [id,job]=jobs.entries().next().value;jobs.delete(id);job.fn();return job.delay}};
}
test('três tentativas com espera crescente e apenas um aviso por ocorrência',()=>{const x=setup();x.health.fail('falha');x.health.fail('falha');assert.equal(x.notifications,1);assert.equal(x.next(),15000);assert.equal(x.next(),30000);assert.equal(x.next(),60000);assert.equal(x.reloads,3);assert.equal(x.jobs.size,0);x.health.fail('falha');assert.equal(x.jobs.size,0)});
test('rede offline não consome tentativas; desabilitar recuperação cancela',()=>{const x=setup();x.setOnline(false);x.health.fail('offline');x.next();assert.equal(x.reloads,0);x.options.autoRecover=false;x.health.configure();assert.equal(x.jobs.size,0)});
test('falhas não recuperáveis, encerramento e recarga manual',()=>{const x=setup();x.health.fail('TLS',false);assert.equal(x.jobs.size,0);x.health.manual();x.health.fail('crash');assert.equal(x.jobs.size,1);x.health.stop();assert.equal(x.jobs.size,0);x.health.fail('crash');assert.equal(x.jobs.size,0)});
test('sucesso cancela recarga; estabilidade reinicia orçamento; falha rápida mantém limite',()=>{const x=setup();x.health.fail('falha');x.next();x.health.loaded();assert.equal(x.health.state().problem,false);x.health.fail('falha');assert.equal(x.health.state().attempts,1);x.next();assert.equal(x.reloads,2);x.health.loaded();assert.equal(x.next(),60000);assert.equal(x.health.state().attempts,0)});

test('registro: uma linha quando o problema começa ou muda de motivo, e uma quando a página volta',()=>{const L=[],x=setup((...a)=>L.push(a));
 x.health.loaded();assert.deepEqual(L,[],'carregou sem problema');
 x.health.fail('Erro: rede',true,'código -105');x.health.fail('Erro: rede',true,'código -105');assert.deepEqual(L,[['falha','Erro: rede','código -105']]);
 x.health.fail('Página sem responder');assert.deepEqual(L[1],['falha','Página sem responder','']);
 x.health.loaded();x.health.loaded();assert.deepEqual(L[2],['volta','Página carregada (caça não verificada)']);assert.equal(L.length,3);
 x.health.fail('Página sem responder');assert.equal(L.length,4,'o mesmo motivo depois de voltar é um problema novo');
 x.health.stop();x.health.loaded();x.health.fail('Página sem responder');assert.equal(L.length,4,'conta desligada não registra');});
test('registro: recarga manual que dá certo também registra a volta',()=>{const L=[],x=setup((...a)=>L.push(a));
 x.health.fail('Erro: rede');x.health.manual();x.health.loaded();assert.deepEqual(L,[['falha','Erro: rede',''],['volta','Página carregada (caça não verificada)']]);});
