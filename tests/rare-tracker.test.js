const test = require('node:test');
const assert = require('node:assert/strict');
const {empty, valid, add, summary, open} = require('../src/rare-tracker');
test('valida exatamente quatro contas, só com três contadores seguros', () => {
  for (const v of [null, [], Array(4), ...['nick',-1,1.1,Infinity,2**53].map(v=>[[0,0,v],...empty().slice(1)])]) assert.equal(valid(v),false);
  assert.ok(valid(empty()));
});
test('isola contas, ignora entradas hostis e soma por coluna', () => {
  const r = empty(); add(r,'__proto__',2); add(r,0,-1); add(r,0,0); add(r,2,2);
  assert.deepEqual(r,[[1,0,0],[0,0,0],[0,0,1],[0,0,0]]);
  assert.match(summary(r)[4], /1 shiny capturado a cada 1 abates/);
});
test('arquivo atômico sobrevive à reabertura; arquivo inválido só muda com reset', t => {
  const fs = require('node:fs'), path = require('node:path');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'rare-')), file = path.join(dir,'rare.json');
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const a = open(file,fs); a.record(1,1); a.flush(); assert.deepEqual(open(file,fs).lines(),a.lines());
  fs.writeFileSync(file,'{}'); const b = open(file,fs); b.record(0,0); b.flush(); assert.equal(fs.readFileSync(file,'utf8'),'{}');
  b.reset(); assert.deepEqual(JSON.parse(fs.readFileSync(file)),empty());
});
test('reset exclusivo da interface desbloqueada e sem valor', () => {
 const {allowed} = require('../src/command-guard');
 assert.ok(allowed('ui','rare-reset')); for(const origin of ['rail','status','lock','recovery']) assert.ok(!allowed(origin,'rare-reset'));
 assert.ok(!allowed('ui','rare-reset',null)); assert.ok(!allowed('ui','rare-reset',undefined,true));
});
