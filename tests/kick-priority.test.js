const test = require('node:test');
const assert = require('node:assert/strict');
const { validPriority, chooseLive } = require('../src/kick-priority');
const lives = [{name:'popular'}, {name:'Beta'}, {name:'alpha'}];
test('prioridade respeita ordem e só escolhe entre oficiais elegíveis', () => {
  assert.equal(chooseLive(lives,['offline','alpha','beta']), lives[2]);
  assert.equal(chooseLive(lives,['offline','beta']), lives[1]);
  for (const list of [[], ['offline'], ['../beta']]) assert.equal(chooseLive(lives,list), lives[0]);
  assert.equal(chooseLive([],['beta']), undefined);
});
test('prioridade exige até dez slugs únicos e estritos', () => {
  for (const list of [['A'], ['ab\n'], ['aa','aa'], ['a'.repeat(26)], Array.from({length:11}, (_,i)=>'ch'+i), null]) assert.equal(validPriority(list), false);
  assert.equal(validPriority(['ab','_c-2']), true);
});

test('lista manual aceita o limite de dez, mas não URLs, caminhos ou nomes com espaços', () => {
  assert.equal(validPriority(Array.from({ length: 10 }, (_, i) => 'canal_' + i)), true);
  for (const name of ['https://kick.com/alfa', 'kick.com/alfa', 'abc/def', 'canal 1', '@canal', 'a.b', 'áa']) {
    assert.equal(validPriority(['beta', name]), false, name);
  }
});
