const { test } = require('node:test');
const assert = require('node:assert/strict');
const { valid, resolve, flags } = require('../src/update-channel');
test('sem escolha, segue o sufixo beta, não os metadados da versão', () => {
  for (const v of ['1.2.3-beta','1.2.3-beta.6+build.1']) assert.equal(resolve(null,v),'beta');
  for (const v of ['1.2.3','1.2.3+build-beta','1.2.3-alpha.2',null,{}]) assert.equal(resolve(null,v),'stable');
});
test('troca explícita prevalece; nenhum canal permite downgrade', () => {
  for (const c of ['stable','beta']) {
    assert.equal(resolve(c,'1.0.0-beta'),c);
    assert.deepEqual(flags(c),{allowPrerelease:c==='beta',allowDowngrade:false});
  }
});
test('não converte texto livre nem objetos hostis', () => {
  for (const v of [[],null,42,'Beta','__proto__','file:///tmp/test',{toString(){throw Error()}}]) {
    assert.equal(valid(v),false); assert.equal(resolve(v,'1.0.0'),'stable'); assert.equal(flags(v).allowPrerelease,false);
  }
});
