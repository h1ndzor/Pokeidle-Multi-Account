const test=require('node:test'), assert=require('node:assert/strict');
const {catalog,filter}=require('../src/commands'), pages=require('../src/pages');
test('Catálogo inclui destinos e ordena rótulos antes das palavras da busca de Ajustes',()=>{
  const rows=catalog(pages,id=>[{label:id},{label:'diárias'}],{accounts:[{enabled:true,id:2}]});
  assert.equal(filter(rows,' DIARIAS ')[0].value,'diarias');
  assert.equal(filter(rows,'diarias').length,1+pages.groups.ajustes.length);
  assert.equal(rows.filter(r=>r.action==='page').length,7);
  assert.equal(filter(rows,'conta 03')[0].value,2);
});
test('Paleta alterna o relatório mini com comando booleano e rótulo do modo de destino',()=>{
  const base={accounts:[],miniReport:false};
  const normal=catalog(pages,()=>[],base).find(row=>row.action==='report-mini');
  assert.deepEqual(normal,{label:'Relatório · modo mini',action:'report-mini',value:true,keywords:'faixa flutuante'});
  const mini=catalog(pages,()=>[],{...base,miniReport:true}).find(row=>row.action==='report-mini');
  assert.equal(mini.label,'Relatório · modo normal');
  assert.equal(mini.value,false);
  assert.equal(filter([normal],'faixa')[0],normal);
});

test('Cada fluxo mantém todas as seções em abas que apontam para o painel correto',()=>{
  const html=require('node:fs').readFileSync(require.resolve('../src/index.html'),'utf8');
  for(const [page,sections] of Object.entries({farming:['twitch','lives-app','kick','lives'],diarias:['dailies']})){
    assert.deepEqual(pages.groups[page],sections.map(id=>id+'-panel'));
    for(const id of sections) { assert.ok(html.includes('data-panel="'+id+'-panel"')); assert.ok(html.includes('aria-labelledby="tab-'+id+'"')); }
  }
});

test('nenhum comando da busca age no jogo, mesmo com um estado antigo que diga ter extensão instalada',()=>{
  const rows=catalog(pages,()=>[],{accounts:[{enabled:true,id:0}],sniper:{installed:true},hunt:{installed:true}});
  assert.deepEqual([...new Set(rows.map(r=>r.action))].sort(),['button','focus-collapse','page','profile-preview','rail-collapse','report-focus','report-mini','report-toggle','set-palette','settings','view-mode'].filter(a=>rows.some(r=>r.action===a)));
  assert.deepEqual(rows.filter(r=>r.action==='button').map(r=>r.value),['mute-all']);
  for(const query of ['ultra','sniper','mira','torre','pegar','recarregar']) assert.deepEqual(filter(rows,query),[],query);
});
