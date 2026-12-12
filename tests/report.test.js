// Confere o contrato fechado e a recuperação de posição sem depender do Electron.
const test = require('node:test');
const assert = require('node:assert/strict');
const { reportOf, normalizeBounds } = require('../src/report');
const { cardOf } = require('../src/light-mode');
const row = id => ({ id, enabled: true, inMode: true, state: { token: 'privado' }, secret: 'omitido' });
const displays = [{ workArea: { x: 50, y: 20, width: 1000, height: 800 } },
  { workArea: { x: -950, y: 20, width: 1000, height: 800 } }];
test('inclui só contas ligadas dentro do modo', () => {
  const accounts = [row(2), { ...row(0), enabled: false }, { ...row(1), inMode: false }];
  assert.deepEqual(reportOf({ accounts }).accounts.map(a => a.id), [2]);
});
test('preserva a ordem recebida da grade', () => {
  assert.deepEqual(reportOf({ accounts: [2, 0, 1].map(row) }).accounts.map(a => a.id), [2, 0, 1]);
});
test('expõe exatamente o contrato fechado do cartão e a RAM total', () => {
  const account = row(1);
  assert.deepEqual(reportOf({ accounts: [account] }), { accounts: [cardOf(account)], totalMb: null });
});
const total = usage => reportOf({ accounts: [], usage }).totalMb;
test('arredonda amostra válida em MB', () => assert.equal(total({ total: { memory: 33.7 } }), 34));
test('sem amostra não inventa RAM', () => assert.equal(total(null), null));
test('ignora valores estranhos da amostra', () => {
  for (const memory of [NaN, Infinity, -2, '12', {}, null]) assert.equal(total({ total: { memory } }), null);
});
test('começa no canto superior direito da tela principal', () => {
  assert.deepEqual(normalizeBounds(null, displays), { x: 750, y: 20, width: 300, height: 260 });
});
test('descarta posição fora das duas telas', () => {
  assert.deepEqual(normalizeBounds({ x: -3000, y: 500 }, displays), normalizeBounds(null, displays));
});
test('limita os extremos de largura e altura', () => {
  for (const [width, height, w, h] of [[20, 1000, 260, 640], [800, 5, 520, 160]]) {
    assert.deepEqual(normalizeBounds({ x: 50, y: 20, width, height }, displays), { x: 50, y: 20, width: w, height: h });
  }
});
test('aceita coordenadas negativas na segunda tela', () => {
  const bounds = { x: -850, y: 30, width: 320, height: 280 };
  assert.deepEqual(normalizeBounds(bounds, displays), bounds);
});
test('mini começa como faixa de 28 px no canto superior direito, com largura das quatro contas', () => {
  assert.deepEqual(normalizeBounds(null, displays, { mini: true, accounts: 4 }), { x: 364, y: 20, width: 686, height: 28 });
  assert.equal(normalizeBounds(null, displays, { mini: true, accounts: 3 }).width, 546);
});
test('mini recupera posição em outro monitor e limita a faixa à área útil', () => {
  assert.deepEqual(normalizeBounds({ mini: true, x: -900, y: 810, width: 999, height: 500 }, displays, { mini: true, accounts: 4 }),
    { x: -900, y: 792, width: 686, height: 28 });
  assert.deepEqual(normalizeBounds({ mini: true, x: 5000, y: 5000 }, displays, { mini: true, accounts: 4 }),
    { x: 364, y: 20, width: 686, height: 28 });
});
test('mini cabe mesmo numa área estreita e troca de modo não herda altura da outra janela', () => {
  const narrow = [{ workArea: { x: 0, y: 0, width: 500, height: 600 } }];
  assert.deepEqual(normalizeBounds(null, narrow, { mini: true, accounts: 4 }), { x: 0, y: 0, width: 500, height: 28 });
  assert.deepEqual(normalizeBounds({ mini: true, x: 100, y: 20, width: 500, height: 28 }, displays),
    { x: 100, y: 20, width: 300, height: 260 });
  assert.deepEqual(normalizeBounds({ mini: false, x: 100, y: 20, width: 400, height: 400 }, displays, { mini: true, accounts: 2 }),
    { x: 100, y: 20, width: 406, height: 28 });
});
