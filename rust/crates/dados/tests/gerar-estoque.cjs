// Gera tests/fixtures/estoque.json e js.json rodando o JS original. Entradas sintéticas.
process.env.TZ = 'UTC';
const e = require('../../../../src/estoque');
const { sorteio, gravar } = require('./gerar-comum.cjs');

const r = sorteio(20261224);
const T0 = Date.UTC(2026, 11, 23, 12);
const MIN = 60000;
const saneado = estado => JSON.parse(e.serializar(estado));
const semProto = texto => JSON.parse(texto); // __proto__ como chave própria, igual ao JSON do jogo

// --- semântica de JS usada pelas portas ---
const numeros = [0, -0, 1, -1, 1.5, 0.1 + 0.2, 100, 1e12, 9007199254740991, 9007199254740992, 1e20, 1e21, 1.5e21,
  1e-6, 1e-7, 1.234e-7, -2.5e-9, 3600000 / 7, 1 / 3, 123456789.125, 5e-324, 1.7976931348623157e308, 4.35e-5];
for (let i = 0; i < 60; i++) numeros.push(r.proximo() * Math.pow(10, r.inteiro(-9, 22)));
const textosJson = ['{"b":1,"10":2,"2":3,"a":4,"0":5,"01":6,"4294967295":7,"4294967294":8,"-1":9}',
  '{"x":1,"y":2,"x":3}', '{"__proto__":{"a":1},"constructor":2}', '{"t":"a\\u0001\\u001f\\u007f\\u2028\\"\\\\/\\b\\f\\n\\r\\té😀"}',
  '[null,true,false,-0,1E3,0.10,{"a":[]},{}]', '{"n":12345678901234567890,"m":0.30000000000000000001}'];
const brancos = ['\u0009', '\u000b', '\u000c', ' ', '\u00a0', '\u0085', '\u1680', '\u2003', '\u2028', '\u202f', '\u3000',
  '\ufeff', '\u200b', '\u180e', '\n'];
const aparar = brancos.map(c => c + 'a' + c + 'b' + c);
const idsOrdem = [];
const alfabeto = 'aAbBzZ09_-.';
for (let i = 0; i < 40; i++) {
  const lista = new Set();
  while (lista.size < 8) lista.add(Array.from({ length: r.inteiro(1, 4) }, () => r.um([...alfabeto])).join(''));
  idsOrdem.push([[...lista], [...lista].sort((a, b) => a.localeCompare(b))]);
}
gravar('js', {
  numeros: numeros.map(n => [n, String(n)]),
  textos: textosJson.map(t => [t, JSON.stringify(JSON.parse(t))]),
  aparar: aparar.map(t => [t, t.trim()]),
  ordem: idsOrdem
});

// --- lerEntrada: formatos hostis ---
const valores = [undefined, null, true, false, 0, -0, 1, 5, 12.9, -3, 1e12, 1e13, '7', ' 8 ', '\ufeff9', '1.5', '-1', '',
  'abc', '99999999999999', [], {}, [1], 'ligado', 'NÃO', 'off', 'On', 2];
const ids = [0, 1, 2, 10, '1', '01', ' 2 ', 'ball_a', 'B.b-1', 'com espaço', '__proto__', 'constructor', 'prototype', '',
  null, true, -1, 1.5, 1e13, 'x'.repeat(40), 'x'.repeat(41), '000000000007', '0000000000007', 'é', {}];
const nomes = ['Ultra', '  Poção Ω  ', 'com\u0000controle\u009f', 'x'.repeat(100), 'a'.repeat(79) + ' b', '', '   ', 7, null,
  'é'.repeat(90)];
const aleatorio = () => r.um(valores);
const listaIds = () => r.um([
  () => Array.from({ length: r.inteiro(0, 5) }, () => r.um(ids)),
  () => Object.fromEntries(Array.from({ length: r.inteiro(0, 4) }, () => [String(r.um(ids)), r.um([true, false, 0, 1, null, 'x'])])),
  aleatorio
])();
const contagens = () => r.um([
  () => Object.fromEntries(Array.from({ length: r.inteiro(0, 6) }, () => [String(r.um(ids)),
    r.chance(0.2) ? { [r.um(['id', 'ballId', 'itemId', 'x'])]: r.um(ids), [r.um(['qtd', 'quantidade', 'quantity', 'count'])]: aleatorio() } : aleatorio()])),
  () => Array.from({ length: r.inteiro(0, 4) }, () => r.chance(0.2) ? aleatorio() :
    { [r.um(['id', 'ballId', 'itemId', 'chave'])]: r.um(ids), [r.um(['qtd', 'quantidade', 'quantity', 'count'])]: aleatorio() }),
  aleatorio
])();
const item = () => r.um([
  () => r.um(nomes),
  () => ({ [r.um(['id', 'ballId', 'itemId', 'x'])]: r.um(ids), [r.um(['nome', 'name', 'label', 'y'])]: r.um(nomes), categoria: 'Cura' }),
  () => ({ id: null, ballId: r.um(ids), nome: null, name: r.um(nomes) }),
  aleatorio
])();
const catalogo = () => r.um([
  () => Object.fromEntries(Array.from({ length: r.inteiro(0, 5) }, () => [String(r.um(ids)), item()])),
  () => Array.from({ length: r.inteiro(0, 4) }, item),
  aleatorio
])();
const toggles = ['lancar', 'lancarBolas', 'ballEnabled', 'ballOn', 'ballsEnabled', 'usarBolas', 'usarRevive', 'usarRevives',
  'reviveEnabled', 'reviveOn', 'reviver', 'revive', 'usarPocao', 'usarPocoes', 'potionEnabled', 'potionOn', 'potion', 'pocoes'];
const automacao = () => {
  if (r.chance(0.08)) return aleatorio();
  const a = {};
  for (const nome of ['ballIds', 'reviveIds', 'potionIds']) if (r.chance(0.85)) a[nome] = listaIds();
  for (let i = r.inteiro(0, 4); i > 0; i--) a[r.um(toggles)] = aleatorio();
  return a;
};
const entradaHostil = () => r.chance(0.05) ? aleatorio() :
  { balls: contagens(), items: contagens(), catalogoBolas: catalogo(), itensNossos: catalogo(), automation: automacao() };
const entradas = [null, 1, 'x', [], {},
  semProto('{"items":{"__proto__":5,"constructor":6,"1":2},"automation":{"potionIds":["__proto__",1],"reviveIds":{"__proto__":true,"1":true}}}'),
  { balls: { 2: 1, 1: 2 }, automation: { ballIds: { 2: true, 1: 1, b: 0, a: 'sim', c: false, d: null } } },
  { balls: [{ id: 1, qtd: 6e11 }, { id: 2, qtd: 6e11 }], automation: { ballIds: [1, 2] } },
  { balls: { 1: 0 }, automation: { ballIds: [1, 2] } },
  { items: Object.fromEntries(Array.from({ length: 510 }, (_, i) => ['k' + i, 1])), automation: { potionIds: ['k0', 'k499', 'k500'] } }];
for (let i = 0; i < 220; i++) entradas.push(entradaHostil());
// Poucos IDs e quantidades válidas: a soma precisa acontecer de verdade.
const poucos = () => Array.from({ length: r.inteiro(0, 4) }, () => r.um([1, 2, '3', '01', 'x']));
const soma = () => Object.fromEntries(['1', '2', '3', 'x', '9'].filter(() => r.chance(0.8)).map(k => [k, r.um([0, 1, 7, '12', 2.9, 6e11, -1])]));
for (let i = 0; i < 60; i++) {
  entradas.push({ balls: soma(), items: soma(), itensNossos: { 1: 'Poção', 2: { nome: 'Revive Ω' } }, catalogoBolas: [{ id: 2, name: 'Ultra' }],
    automation: { ballIds: poucos(), reviveIds: poucos(), potionIds: poucos(), ballOn: r.um([true, false, 'x']), usarPocao: r.um([0, 1]) } });
}

// --- calcular sobre séries montadas à mão: reposição, lacuna, janela parcial, amostra futura, limite do aviso ---
const calculos = [];
const serie = amostras => ({ grupos: { pocoes: { ativo: true, estoque: amostras.at(-1).qtd, itens: [{ id: '1', qtd: 1 }], amostras } } });
for (let i = 0; i < 70; i++) {
  let at = T0 - r.inteiro(0, 8 * 60) * MIN, qtd = r.inteiro(0, 500);
  const amostras = Array.from({ length: r.inteiro(1, 30) }, () => {
    at += r.um([1000, MIN, 4 * MIN, 5 * MIN, 5 * MIN, 5 * MIN + 1, 30 * MIN]);
    qtd = Math.max(0, qtd + r.um([-7, -1, 0, -3, 40]));
    return { at, qtd };
  });
  const agora = r.um([at, at + MIN, at - 7 * MIN - 13, at + 6 * 60 * MIN, T0 + 1234]);
  calculos.push([serie(amostras), agora, null]);
}
// Consumo de 12/h: 288 unidades são exatamente 24 h (limiar padrão não avisa); 287 avisa.
for (const fim of [288, 287, 289, 12, 11]) {
  const amostras = Array.from({ length: 13 }, (_, i) => ({ at: T0 + i * 5 * MIN, qtd: fim + 12 - i }));
  for (const limiarHoras of [24, 1]) calculos.push([serie(amostras), T0 + 60 * MIN, { limiarHoras }]);
}

const duracoes = [null, -1, 'x', 0, 1, 3599999, 3600000, 3660000, 3659999, 7200000, 86399999, 86400000, 172800000,
  86400000 * 9.7, 9007199254740991];

// --- sanear / serializar / desserializar ---
const amostra = () => r.chance(0.1) ? aleatorio() :
  { at: r.um([T0, T0 + MIN, T0 + MIN, T0 - MIN, -1, 0, 1.5, 253402300799001, '1', null]), qtd: aleatorio() };
const grupoHostil = () => r.chance(0.1) ? aleatorio() : {
  ativo: r.um([true, false, 1, 'true']), estoque: aleatorio(), desligouBaixo: r.um([true, false, 1]),
  itens: r.chance(0.1) ? aleatorio() : Array.from({ length: r.inteiro(0, 3) }, () => ({ id: r.um(ids), nome: r.um(nomes), qtd: aleatorio() })),
  amostras: r.chance(0.1) ? aleatorio() : Array.from({ length: r.inteiro(0, 5) }, amostra)
};
const estadosHostis = [null, 1, [], {}, { grupos: null }, { grupos: [] }, { grupos: 'x' }, e.estadoInicial(),
  { grupos: { bolas: { itens: Array.from({ length: 205 }, (_, i) => ({ id: i, qtd: i })) } } },
  { grupos: { bolas: { amostras: Array.from({ length: 2005 }, (_, i) => ({ at: T0 + (i % 40), qtd: i })) } } }];
for (let i = 0; i < 80; i++) estadosHostis.push({ versao: aleatorio(), grupos: { bolas: grupoHostil(), pocoes: grupoHostil(), revives: grupoHostil() } });
const textos = ['', 'x', '{', 'null', '[]', '{}', '\ufeff{}', ' {"grupos":{"bolas":{"ativo":true,"estoque":"5"}}} ',
  e.serializar(estadosHostis[20]), '{"grupos":{"bolas":{"estoque":3}},"grupos":{"pocoes":{"estoque":4}}}',
  JSON.stringify({ grupos: { bolas: { estoque: 9 } }, lixo: 'y'.repeat(600000) }).slice(0, 700000)];

// --- roteiros: registrar / registrarConfirmado / calcular em sequência ---
const leitores = { bolas: l => l, pocoes: l => l.p, revives: l => l.r };
const configs = [undefined, {}, { limiarHoras: 1 }, { limiarHoras: 0 }, { limiarHoras: -5 }, { limiarHoras: 9999 }, { limiarHoras: '2' }];
const roteiros = [];
for (let n = 0; n < 36; n++) {
  const confirmado = n % 2 === 1;
  let estado = r.chance(0.15) ? r.um(estadosHostis.slice(11)) : e.estadoInicial();
  estado = saneado(estado);
  let agora = T0, qtd = [r.inteiro(0, 400), r.inteiro(0, 40), r.inteiro(0, 40)];
  const passos = [], inicial = estado, config = r.um(configs);
  let selecao = [[1, 2], [10], [20]];
  for (let i = 0; i < 14; i++) {
    agora += r.um([1000, MIN, MIN, 2 * MIN, 5 * MIN, 5 * MIN, 5 * MIN + 1, 20 * MIN, 0, -MIN, 45 * MIN, 7 * 60 * MIN]);
    qtd = qtd.map(q => r.um([q, Math.max(0, q - r.inteiro(1, 9)), Math.max(0, q - 1), 0, r.chance(0.3) ? q + 50 : q, q]));
    if (r.chance(0.06)) selecao = [r.um([[1, 2], [2, 1], [1], [1, 2, 3], []]), r.um([[10], [11], []]), r.um([[20], [21, 20], []])];
    const ligado = [r.chance(0.85), r.chance(0.8), r.chance(0.8)];
    const passo = { agora: r.chance(0.03) ? null : agora };
    if (confirmado) {
      const grupo = k => {
        const itens = selecao[k].map((id, j) => ({ id: String(id), qtd: j === 0 ? qtd[k] : 1 }));
        if (r.chance(0.04)) return r.um([null, 'x', {}, { ativo: 1, itens }, { ativo: true, itens: [] },
          { ativo: true, itens: [{ id: '1', qtd: 1.5 }] }, { ativo: true, itens: [{ id: '1', qtd: 1 }, { id: 1, qtd: 1 }] },
          { ativo: true, itens: [{ id: 'a b', qtd: 1 }] }, { ativo: true, itens: [{ id: 'b', qtd: 6e11 }, { id: 'a', qtd: 6e11 }] },
          { ativo: true, itens: [{ id: 'b', qtd: 6e11 }, { id: 'B', qtd: 4e11 }, { id: '_', qtd: 0 }] }]);
        return { ativo: ligado[k], itens };
      };
      passo.entrada = { balls: grupo(0), items: { p: grupo(1), r: grupo(2) }, automation: {} };
      if (r.chance(0.04)) delete passo.entrada[r.um(['balls', 'items', 'automation'])];
      estado = e.registrarConfirmado(estado, passo.entrada, passo.agora ?? NaN, leitores);
    } else {
      passo.entrada = {
        balls: { 1: qtd[0], 2: 1 }, items: { 10: qtd[1], 20: qtd[2], 11: 3, 21: 0 },
        automation: { ballIds: selecao[0], potionIds: selecao[1], reviveIds: selecao[2], ballOn: ligado[0], usarPocao: ligado[1], revive: ligado[2] }
      };
      if (r.chance(0.04)) passo.entrada = r.um([null, [], 3, {}]);
      estado = e.registrar(estado, passo.entrada, passo.agora ?? NaN, config);
    }
    passo.estado = saneado(estado);
    passo.consulta = r.um([agora, agora, agora + MIN, agora + 30 * MIN, agora - 30 * MIN, null]);
    passo.relatorio = e.calcular(estado, passo.consulta ?? NaN, config);
    passos.push(passo);
  }
  roteiros.push({ confirmado, config: config ?? null, inicial, passos });
}

// Série longa: corte da janela de 6 h e teto de 2000 amostras (guarda só o resumo).
const longos = [];
for (const [n, intervalo, gasto] of [[500, MIN, 1], [2200, 1000, 1], [2200, 5000, 3], [90, 5 * MIN, 7], [90, 5 * MIN + 1, 7]]) {
  let estado = e.estadoInicial(), agora = T0;
  for (let i = 0; i < n; i++, agora += intervalo) {
    estado = e.registrar(estado, { balls: { 1: 100000 - i * gasto }, automation: { ballIds: [1] } }, agora);
  }
  const g = estado.grupos.bolas;
  longos.push({ n, intervalo, gasto, amostras: g.amostras.length, primeira: g.amostras[0], ultima: g.amostras.at(-1),
    relatorio: e.calcular(estado, agora) });
}

gravar('estoque', {
  entradas: entradas.map(x => [x ?? null, e.lerEntrada(x)]),
  duracoes: duracoes.map(ms => [ms, e.formatarDuracao(ms)]),
  sanear: estadosHostis.map(x => [x, saneado(x)]),
  textos: textos.map(t => [t, e.serializar(e.desserializar(t))]),
  calculos: calculos.map(([estado, agora, config]) => [estado, agora, config, e.calcular(estado, agora, config ?? undefined)]),
  roteiros, longos
});
