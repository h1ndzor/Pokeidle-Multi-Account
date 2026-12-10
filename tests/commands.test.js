const test=require('node:test'), assert=require('node:assert/strict');
const {catalog,filter}=require('../src/commands'), pages=require('../src/pages');
test('Catálogo inclui destinos e ordena rótulos antes das palavras da busca de Ajustes',()=>{
  const rows=catalog(pages,id=>[{label:id},{label:'automação'}],{accounts:[{enabled:true,id:2}]});
  assert.equal(filter(rows,' AUTOMACAO ')[0].value,'automacao');
  assert.equal(filter(rows,'automacao').length,1+pages.groups.ajustes.length);
  assert.equal(rows.filter(r=>r.action==='page').length,7);
  assert.equal(filter(rows,'conta 03')[0].value,2);
});
