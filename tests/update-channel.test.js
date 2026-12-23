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
test('voltar à estável: Beta salvo continua valendo; sem escolha, o canal segue a versão instalada', () => {
  // Caso 1: "Beta" salvo explicitamente sobrevive a reinstalar a estável 1.2.0 e aceita a beta de novo.
  assert.equal(resolve('beta', '1.2.0'), 'beta');
  assert.equal(flags('beta').allowPrerelease, true);
  // Caso 2: sem escolha salva, a estável 1.2.0 acompanha a versão instalada; a beta instalada acompanha a beta.
  assert.equal(resolve(undefined, '1.2.0'), 'stable');
  assert.equal(resolve(undefined, '1.3.0-beta.1'), 'beta');
  // Escolher Estável antes de sair da beta guarda a escolha e não rebaixa a versão.
  assert.equal(resolve('stable', '1.3.0-beta.1'), 'stable');
  assert.equal(flags('stable').allowDowngrade, false);
});
test('não converte texto livre nem objetos hostis', () => {
  for (const v of [[],null,42,'Beta','__proto__','file:///tmp/test',{toString(){throw Error()}}]) {
    assert.equal(valid(v),false); assert.equal(resolve(v,'1.0.0'),'stable'); assert.equal(flags(v).allowPrerelease,false);
  }
});
test('comando exclusivo da janela principal desbloqueada, com canal válido', () => {
  const {allowed} = require('../src/command-guard');
  for (const origin of ['ui','lock','rail','status','toggle','focus-column','recovery']) {
    assert.equal(allowed(origin,'update-channel','beta',true),false);
    assert.equal(allowed(origin,'update-channel','stable'),origin==='ui');
    assert.equal(allowed(origin,'update-channel',{}),false);
  }
});
