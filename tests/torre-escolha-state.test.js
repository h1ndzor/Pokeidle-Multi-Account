const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createGameState } = require('../src/game-watch');
const { decidir } = require('../src/torre-escolha');

test('estado da escolha: HP omitido não é caído; exige principal, conexão e andar anterior ao último', () => {
  const game = createGameState();
  const update = estado => game.onFrame(JSON.stringify({ t: 'estado', estado }));
  const torre = { andar: 10, alvo: 20, escolha: { ate: 123, tipo: 'chefe' }, aoe: [] };
  const p = { id: 1, slot: 1, maxHp: 100, level: 10, poder: 20 };
  game.socketOpened(); update({ noCentro: false, torre, pokemons: [p] });
  assert.equal(game.choicePolicyInput(2), null);
  assert.equal(game.choicePolicyInput(1).equipe[0].caido, null);
  assert.equal(decidir(game.choicePolicyInput(1)).opcao, 'padrao');
  update({ pkMud: [{ ...p, hp: 0 }] });
  assert.equal(decidir(game.choicePolicyInput(1)).opcao, 'reviver');
  game.socketClosed();
  assert.equal(game.choicePolicyInput(1), null);
  game.socketOpened(); update({ torre: { ...torre, andar: 20 } });
  assert.equal(game.choicePolicyInput(1), null);
});
