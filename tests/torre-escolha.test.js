// Exercita a política sem DOM, relógio, rede ou estado de uma conta.
const test = require('node:test');
const assert = require('node:assert/strict');
const { decidir, politicaPadrao } = require('../src/torre-escolha');

const vivo = (id, hp = 100, hpMax = 100) => ({ id, hp, hpMax, caido: hp === 0, temAoE: false });
const morto = (id, extra) => ({ ...vivo(id, 0), ...extra });
const base = { tipoAndar: 'chefe', principalId: 1, equipe: [vivo(1)] };
const casos = [
  ['dá o primeiro AoE ao principal', {}, 'aoe', 1],
  ['cura após o AoE', { equipe: [{ ...vivo(1), temAoE: true }] }, 'cura'],
  ['prioriza o único caído antes do AoE', { equipe: [vivo(1), morto(2)] }, 'reviver', 2],
  ['prioriza poder antes do nível', { equipe: [morto(1, { poder: 1, nivel: 10 }), morto(2, { poder: 2, nivel: 5 })] }, 'reviver', 2],
  ['com poder incomparável usa nível', { equipe: [morto(1, { poder: 9, nivel: 2 }), morto(2, { nivel: 4 })] }, 'reviver', 2],
  ['principal desempata', { equipe: [morto(2), morto(1)] }, 'reviver', 1],
  ['menor id estável desempata', { equipe: [morto(3), morto(2)] }, 'reviver', 2],
  ['usa média dos percentuais incluindo caídos', { tipoAndar: 'comum', equipe: [vivo(1, 60), vivo(2, 0, 1)] }, 'defesa'],
  ['a 35% exatos ainda escolhe dano', { tipoAndar: 'comum', equipe: [vivo(1, 35)] }, 'dano'],
  ['permite outro limiar explícito', { tipoAndar: 'comum', equipe: [vivo(1, 35)], politica: { limiarDefesaPct: 36 } }, 'defesa'],
];
for (const [nome, dados, opcao, id] of casos) test(nome, () => {
  const r = decidir({ ...base, ...dados });
  assert.equal(r.opcao, opcao);
  assert.equal(r.alvoId, id);
  assert.ok(r.motivo);
});
test('dados ilegíveis, faltantes ou contraditórios nunca provocam ação', () => {
  for (const v of [undefined, null, 42, { get equipe() { throw Error(); } },
    ...[{ equipe: [] }, { equipe: null }, { equipe: [null] }, { tipoAndar: 'boss' }, { equipe: [vivo(1), vivo(1)] },
      { equipe: [vivo(0)] }, { equipe: [vivo(1, 110)] }, { equipe: [vivo(1, NaN)] }, { equipe: [vivo(1, -1)] },
      { equipe: [vivo(1, 0, 0)] }, { equipe: [{ ...vivo(1), caido: true }] }, { politica: null },
      { politica: { limiarDefesaPct: 101 } }, { politica: { limiarDefesaPct: 35, vivosMinimosParaAoE: 0 } },
      { equipe: [{ ...vivo(1), temAoE: undefined }] },
    ].map(d => ({ ...base, ...d }))]) assert.equal(decidir(v).opcao, 'padrao');
});
test('não muda a equipe nem a política compartilhada', () => {
  const equipe = Object.freeze([Object.freeze(morto(2)), Object.freeze(morto(1))]);
  assert.equal(decidir(Object.freeze({ ...base, equipe, politica: politicaPadrao })).alvoId, 1);
  assert.ok(Object.isFrozen(politicaPadrao));
});

test('cinco chefes distribuem cinco AoEs sem repetir', () => {
  const equipe = [5,4,3,2,1].map(id => ({ ...vivo(id), poder: id }));
  for (const id of [5,4,3,2,1]) {
    const r = decidir({ ...base, equipe });
    assert.deepEqual([r.opcao, r.alvoId], ['aoe', id]);
    equipe.find(p => p.id === id).temAoE = true;
  }
  assert.equal(decidir({ ...base, equipe }).opcao, 'cura');
});
test('revive com dois vivos, mas prioriza AoE com três', () => {
  const equipe = [morto(4), vivo(2), vivo(3)];
  assert.equal(decidir({ ...base, equipe }).opcao, 'reviver');
  equipe.push(vivo(1));
  assert.equal(decidir({ ...base, equipe }).opcao, 'aoe');
});
