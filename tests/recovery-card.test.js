// Não cobre o jogo enquanto a pessoa precisa entrar ou resolver um alerta.
const test = require('node:test'), assert = require('node:assert/strict');
const { recoveryOf } = require('../src/recovery-card'), { allowed } = require('../src/command-guard');
test('mostra falhas confirmadas, mantém a duração e libera o jogo ao recuperar', () => {
  const first = recoveryOf({problem:true,message:'HTTP 503'},null,null,100);
  assert.deepEqual(first,{reason:'HTTP 503',since:100});
  assert.deepEqual(recoveryOf(null,{kind:'offline',text:'Sem rede'},first,200),{reason:'Sem rede',since:100});
  for(const kind of ['login','stuck','semAbates','alert','taken',undefined]) assert.equal(recoveryOf(null,{kind,text:'Aviso'},first,300),null);
});
test('cartão não fornece nem endereço nem índice para abrir o navegador', () => {
  assert.equal(allowed('recovery','recovery-browser'),true);
  for(const value of [2,'https://example.com',{},null]) assert.equal(allowed('recovery','recovery-browser',value),false);
});
