'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { decidir, PADROES, CARENCIA_MIN, CARENCIA_MAX, VETOS } = require('../src/hunt-decisao');

const inativo = () => ({ ativo: false, bonusXp: 0, bonusFarm: 0, bonusShiny: 0, restaSegundos: null });
const eventoXp = (bonusXp = 500, restaSegundos = 3600) => ({
  ativo: true, bonusXp, bonusFarm: 50, bonusShiny: 0, restaSegundos
});
const ranking = () => ([
  { regiao: 'outland-2', nome: 'O2', slug: 'out-2', nivel: 20, xpH: 1000, ouroH: 10, abatesH: 40, shinyH: 0, liberada: true },
  { regiao: 'outland-5', nome: 'O5', slug: 'out-5', nivel: 50, xpH: 800, ouroH: 10, abatesH: 20, shinyH: 0, liberada: true },
  { regiao: 'outland-5', nome: 'O5b', slug: 'out-5b', nivel: 50, xpH: 900, ouroH: 10, abatesH: 60, shinyH: 0, liberada: true },
  { regiao: 'kanto-1', nome: 'K', slug: 'kanto-1', nivel: 10, xpH: 5000, ouroH: 10, abatesH: 999, shinyH: 10, liberada: true }
]);
const base = (extra = {}) => ({
  config: {}, evento: inativo(), ranking: ranking(), agora: 1_000_000,
  ultimaTroca: null, atual: null, estado: {}, ...extra
});
function forma(d) {
  assert.deepEqual(Object.keys(d).sort(), ['acao', 'destino', 'motivo']);
  assert.ok(['esperar', 'sugerir', 'trocar'].includes(d.acao));
  assert.equal(typeof d.motivo, 'string');
  assert.ok(d.motivo.length > 0);
  if (d.acao === 'esperar') assert.equal(d.destino, null);
  else assert.equal(typeof d.destino, 'string');
  return d;
}
const decidirForma = entrada => forma(decidir(entrada));

test('padrão é sugerir: sem evento vai para a Outland liberada mais alta com mais abates/h', () => {
  assert.equal(PADROES.modo, 'sugerir');
  const antes = structuredClone(base());
  const d = decidirForma(base());
  assert.equal(d.acao, 'sugerir');
  assert.equal(d.destino, 'out-5b');
  assert.match(d.motivo, /Farm/);
  const entrada = base();
  const copia = structuredClone(entrada);
  decidir(entrada);
  assert.deepEqual(entrada, copia);
  assert.deepEqual(base(), antes);
});

test('evento de XP no limiar e com tempo mínimo escolhe o melhor XP/h; modos e padrões', () => {
  assert.deepEqual([PADROES.limiarXpEvento, PADROES.restanteMinimoEvento, PADROES.carenciaMinima], [200, 900, 600]);
  let d = decidirForma(base({ evento: eventoXp(500, 3600) }));
  assert.deepEqual([d.acao, d.destino], ['sugerir', 'kanto-1']);
  assert.match(d.motivo, /Evento de XP \+500%/);
  d = decidirForma(base({ evento: eventoXp(200, 900) }));
  assert.equal(d.destino, 'kanto-1', 'limiar e tempo exatos valem');
  for (const evento of [eventoXp(199, 3600), eventoXp(200, 899), eventoXp(500, null), eventoXp(500, 0)])
    assert.equal(decidirForma(base({ evento })).destino, 'out-5b', 'fora do critério volta ao farm');
  assert.equal(decidirForma(base({ evento: eventoXp(500, 3600), config: { modo: 'trocar' } })).acao, 'trocar');
  assert.match(decidirForma(base({ evento: eventoXp(500, 3600), config: { modo: 'qualquer' } })).motivo, /Evento/);
  assert.equal(decidirForma(base({ evento: eventoXp(500, 3600), config: { modo: 'qualquer' } })).acao, 'sugerir');
  assert.equal(decidirForma(base({ evento: { ...eventoXp(500, 3600), ativo: false } })).destino, 'out-5b');
});

test('limiar e tempo mínimo são configuráveis; campos inválidos caem no padrão', () => {
  assert.equal(decidirForma(base({ evento: eventoXp(299, 5000), config: { limiarXpEvento: 300 } })).destino, 'out-5b');
  assert.equal(decidirForma(base({ evento: eventoXp(300, 5000), config: { limiarXpEvento: 300 } })).destino, 'kanto-1');
  assert.equal(decidirForma(base({ evento: eventoXp(500, 1199), config: { restanteMinimoEvento: 1200 } })).destino, 'out-5b');
  assert.equal(decidirForma(base({ evento: eventoXp(500, 1200), config: { restanteMinimoEvento: 1200 } })).destino, 'kanto-1');
  const d = decidirForma(base({ evento: eventoXp(500, 3600),
    config: { limiarXpEvento: '1', restanteMinimoEvento: NaN, carenciaMinima: Infinity, modo: 1 } }));
  assert.deepEqual([d.acao, d.destino], ['sugerir', 'kanto-1']);
});

test('carência mínima entre trocas: padrão 600 s, piso 120 s, teto 24 h', () => {
  assert.deepEqual([CARENCIA_MIN, CARENCIA_MAX], [120, 86400]);
  const agora = 100_000_000_000;
  const trocar = (config, diff) => decidirForma(base({ agora, config: { ...config, modo: 'trocar' }, ultimaTroca: agora - diff }));
  assert.equal(trocar({}, 599999).acao, 'esperar');
  assert.match(trocar({}, 599999).motivo, /Carência/);
  assert.equal(trocar({}, 600000).acao, 'trocar');
  assert.equal(trocar({ carenciaMinima: 10 }, 119999).acao, 'esperar');
  assert.equal(trocar({ carenciaMinima: 10 }, 120000).acao, 'trocar');
  assert.equal(trocar({ carenciaMinima: 999999999 }, 86399999).acao, 'esperar');
  assert.equal(trocar({ carenciaMinima: 999999999 }, 86400000).acao, 'trocar');
  assert.equal(trocar({}, 0).acao, 'esperar');
  assert.equal(trocar({}, 1).destino, null);
});

test('relógio para trás não libera troca; em sugerir nada é bloqueado', () => {
  const agora = 5_000_000;
  const d = decidirForma(base({ agora, config: { modo: 'trocar' }, ultimaTroca: agora + 1000 }));
  assert.equal(d.acao, 'esperar');
  assert.match(d.motivo, /Relógio/);
  const s = decidirForma(base({ agora, ultimaTroca: agora + 1000 }));
  assert.deepEqual([s.acao, s.destino], ['sugerir', 'out-5b']);
});

test('todos os vetos do estado impedem qualquer ação, inclusive trocar', () => {
  for (const veto of VETOS) {
    for (const valor of [true, 1, 'sim']) {
      const d = decidirForma(base({ estado: { [veto]: valor }, evento: eventoXp(500, 3600), config: { modo: 'trocar' } }));
      assert.deepEqual([d.acao, d.destino], ['esperar', null], veto);
      assert.match(d.motivo, new RegExp(veto));
    }
  }
  assert.equal(decidirForma(base({ estado: { torre: false, arena: false } })).acao, 'sugerir');
  assert.equal(decidirForma(base({ estado: { extra: true } })).acao, 'sugerir', 'flag desconhecida não veta');
});

test('já estar no destino espera; slug atual é comparado sem caixa', () => {
  assert.equal(decidirForma(base({ atual: 'out-5b' })).acao, 'esperar');
  assert.equal(decidirForma(base({ atual: 'OUT-5B' })).acao, 'esperar');
  assert.equal(decidirForma(base({ atual: 'out-2' })).destino, 'out-5b');
  assert.equal(decidirForma(base({ atual: '', evento: eventoXp(500, 3600) })).destino, 'kanto-1');
});

test('plano xp fixo, plano inválido e ranking sem Outland', () => {
  assert.equal(decidirForma(base({ config: { plano: 'xp' } })).destino, 'kanto-1');
  assert.equal(decidirForma(base({ config: { plano: 'farm' }, evento: eventoXp(500, 3600) })).destino, 'kanto-1');
  assert.equal(decidirForma(base({ config: { plano: 'outro' } })).acao, 'esperar');
  const soKanto = ranking().filter(r => r.regiao === 'kanto-1');
  let d = decidirForma(base({ ranking: soKanto }));
  assert.equal(d.acao, 'esperar');
  assert.match(d.motivo, /Outland/);
  d = decidirForma(base({ ranking: soKanto, evento: eventoXp(500, 3600) }));
  assert.deepEqual([d.acao, d.destino], ['sugerir', 'kanto-1']);
});

test('faltando ranking, evento inválido, estado desconhecido ou números ruins: sempre esperar', () => {
  const casos = [
    { estado: null }, { estado: 'x' }, { estado: [] },
    { agora: NaN }, { agora: Infinity }, { agora: '1' }, { agora: -1 },
    { ultimaTroca: NaN }, { ultimaTroca: '1' }, { ultimaTroca: -1 },
    { evento: null }, { evento: {} }, { evento: [] },
    { evento: { ...inativo(), bonusXp: -1 } }, { evento: { ...inativo(), bonusXp: 10001 } },
    { evento: { ...inativo(), bonusXp: NaN } }, { evento: { ...inativo(), bonusXp: '500' } },
    { evento: { ...inativo(), ativo: 'sim' } }, { evento: { ...inativo(), restaSegundos: -1 } },
    { evento: { ...inativo(), restaSegundos: 604801 } }, { evento: { ...inativo(), restaSegundos: '10' } },
    { ranking: null }, { ranking: {} }, { ranking: [] },
    { ranking: [{ slug: 'X' }, { liberada: false }, null] },
    { atual: 1 }, { atual: {} }, { atual: 'a b' }, { atual: 'a'.repeat(41) }
  ];
  for (const patch of casos) {
    const d = decidirForma(base(patch));
    assert.equal(d.acao, 'esperar', JSON.stringify(patch));
  }
  for (const entrada of [null, undefined, [], 'x', 1]) {
    assert.doesNotThrow(() => forma(decidir(entrada)));
    assert.equal(decidir(entrada).acao, 'esperar');
  }
  for (const config of ['x', [], 5, { plano: 'foo' }])
    assert.equal(decidirForma(base({ config })).acao, 'esperar', JSON.stringify(config));
});

test('entradas hostis nunca lançam: getter armadilha, protótipo, textos e números gigantes', () => {
  const armadilha = chave => {
    const o = {};
    Object.defineProperty(o, chave, { enumerable: true, get() { throw new Error('boom'); } });
    return o;
  };
  const entrada = base();
  entrada.estado = armadilha('torre');
  assert.doesNotThrow(() => forma(decidir(entrada)));
  assert.equal(decidir(entrada).acao, 'esperar');
  const configArmadilha = armadilha('plano');
  assert.equal(decidirForma(base({ config: configArmadilha })).acao, 'esperar');
  const eventoArmadilha = armadilha('bonusXp');
  assert.equal(decidirForma(base({ evento: eventoArmadilha })).acao, 'esperar');
  const linhaArmadilha = armadilha('regiao');
  assert.equal(decidirForma(base({ ranking: [linhaArmadilha, ...ranking().slice(0, 1)] })).destino, 'out-2');
  const herdado = Object.create({ modo: 'trocar', plano: 'xp' });
  assert.equal(decidirForma(base({ config: herdado })).acao, 'sugerir');
  assert.equal(decidirForma(base({ evento: eventoXp(10000, 0) })).destino, 'out-5b');
  assert.doesNotThrow(() => decidir(base({ ranking: 'texto'.repeat(100000) })));
  const vazio = Object.assign(Object.create(null), {});
  assert.equal(decidirForma(base({ estado: vazio, config: vazio })).acao, 'sugerir');
});
