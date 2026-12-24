'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  GRUPOS, HORA_MS, DIA_MS, JANELA_CURTA_MS, JANELA_LONGA_MS, LACUNA_MAX_MS,
  estadoInicial, lerEntrada, registrar, calcular, formatarDuracao,
  sanear, serializar, desserializar
} = require('../src/estoque');

const T0 = Date.UTC(2026, 11, 18, 12, 0, 0);
const MIN = 60000;

function base(extra = {}) {
  return {
    catalogoBolas: [
      { id: 1, nome: 'Poké Ball' },
      { id: 2, nome: 'Great Ball' },
      { id: 3, nome: 'Ultra Ball' }
    ],
    itensNossos: [
      { id: 10, nome: 'Potion', categoria: 'heal' },
      { id: 11, nome: 'Revive', categoria: 'revive' },
      { id: 12, nome: 'Poké Ball', categoria: 'ball' }
    ],
    balls: { 1: 100, 2: 50, 3: 469000 },
    items: { 10: 40, 11: 3, 12: 999 },
    automation: {
      ballIds: [3], reviveIds: [11], potionIds: [10],
      lancar: true, usarRevive: true, usarPocao: true
    },
    ...extra
  };
}

function comAutomacao(extra, segurar = {}) {
  const e = base(segurar);
  e.automation = { ...e.automation, ...extra };
  return e;
}

// Avança o registro em passos e devolve { estado, report } no último instante.
function avancar(estado, entrada, inicio, passos, passoMs, opcoes = {}) {
  let s = estado, t = inicio;
  for (let i = 0; i < passos; i++) {
    t += passoMs;
    s = registrar(s, typeof entrada === 'function' ? entrada(i) : entrada, t, opcoes);
  }
  return { estado: s, report: calcular(s, t, opcoes) };
}

test('lerEntrada soma só os IDs que a automação usa e usa os nomes do welcome', () => {
  const n = lerEntrada(base());
  assert.equal(n.bolas.ativo, true);
  assert.equal(n.bolas.estoque, 469000, 'não soma Poké Ball nem Great Ball');
  assert.deepEqual(n.bolas.itens, [{ id: '3', nome: 'Ultra Ball', qtd: 469000 }]);
  assert.equal(n.pocoes.estoque, 40);
  assert.deepEqual(n.pocoes.itens, [{ id: '10', nome: 'Potion', qtd: 40 }]);
  assert.equal(n.revives.estoque, 3);
  assert.deepEqual(n.revives.itens, [{ id: '11', nome: 'Revive', qtd: 3 }]);
  assert.deepEqual(GRUPOS, ['bolas', 'pocoes', 'revives']);
});

test('lista da automação vazia, interruptor desligado ou item fora do catálogo', () => {
  assert.equal(lerEntrada(base({ automation: { ballIds: [] } })).bolas.ativo, false);
  assert.equal(lerEntrada(base({ automation: { ballIds: [3], lancar: false } })).bolas.ativo, false);
  const semCatalogo = lerEntrada(base({ catalogoBolas: null, itensNossos: null }));
  assert.deepEqual(semCatalogo.bolas.itens, [{ id: '3', nome: 'Bola 3', qtd: 469000 }]);
  assert.deepEqual(semCatalogo.revives.itens, [{ id: '11', nome: 'Item 11', qtd: 3 }]);
  const semAutomacao = lerEntrada(base({ automation: undefined }));
  assert.equal(semAutomacao.bolas.ativo, false);
  assert.equal(semAutomacao.bolas.estoque, 0);
  // Sem nenhum apelido de interruptor conhecido, "tem IDs" vale ligado.
  assert.equal(lerEntrada(base({ automation: { ballIds: [3] } })).bolas.ativo, true);
});

test('catálogos e contagens em formato de mapa ou lista, ids como número ou texto', () => {
  const entrada = {
    catalogoBolas: { 3: 'Ultra Ball', 1: { name: 'Poké Ball' } },
    itensNossos: { 10: { nome: 'Poção', categoria: 'HEAL' }, 11: { nome: 'Revive', categoria: 'Revive' } },
    balls: [{ ballId: 3, quantidade: 12 }, { ballId: '1', qtd: '7' }],
    items: { 10: { quantidade: 5 }, 11: 2 },
    automation: { ballIds: ['3', 1], potionIds: [10], reviveIds: ['11'], usarPocao: 1, usarRevive: 'sim' }
  };
  const n = lerEntrada(entrada);
  assert.equal(n.bolas.estoque, 19);
  assert.deepEqual(n.bolas.itens, [
    { id: '3', nome: 'Ultra Ball', qtd: 12 },
    { id: '1', nome: 'Poké Ball', qtd: 7 }
  ]);
  assert.equal(n.pocoes.estoque, 5);
  assert.equal(n.revives.estoque, 2);
});

test('registrar e calcular não mutam as entradas e o estado começa sem consumo medido', () => {
  const entrada = base();
  const antes = structuredClone(entrada);
  const s = registrar(estadoInicial(), entrada, T0);
  assert.deepEqual(entrada, antes);
  const r = calcular(s, T0);
  assert.equal(r.grupos.bolas.estoque, 469000);
  assert.equal(r.grupos.bolas.consumoHora1h, null);
  assert.equal(r.grupos.bolas.consumoHora, null);
  assert.equal(r.grupos.bolas.duracaoMs, null);
  assert.equal(r.grupos.bolas.duracaoTexto, 'sem consumo medido');
  assert.equal(r.grupos.bolas.semConsumo, true);
  assert.equal(r.grupos.bolas.aviso, null, 'sem consumo não dá para estimar duração');
  assert.deepEqual(r.avisos, []);
});

test('consumo por hora nas janelas de 1 h e 6 h, duração e aviso de estoque baixo', () => {
  // 2400 Ultra Balls, gasto de 50 a cada 5 min = 600/h.
  const entrada = comAutomacao({}, { balls: { 3: 2400 } });
  let s = registrar(estadoInicial(), entrada, T0);
  for (let i = 1; i <= 12; i++) {
    s = registrar(s, comAutomacao({}, { balls: { 3: 2400 - 50 * i } }), T0 + i * 5 * MIN);
  }
  const r = calcular(s, T0 + 60 * MIN);
  const b = r.grupos.bolas;
  assert.equal(b.estoque, 1800);
  assert.equal(b.consumoHora1h, 600);
  assert.equal(b.consumoHora6h, 600);
  assert.equal(b.consumoHora, 600);
  assert.equal(b.cobertoMs1h, HORA_MS);
  assert.equal(b.duracaoMs, 3 * HORA_MS);
  assert.equal(b.duracaoTexto, '3 h');
  assert.equal(b.aviso, 'baixo');
  assert.equal(b.avisoTexto, 'Estoque de bolas acaba em 3 h.');
  assert.deepEqual(r.avisos.map(a => [a.grupo, a.tipo]), [['bolas', 'baixo']]);
});

test('reposição recomeça a série e não vira consumo negativo', () => {
  // Antes da reposição: 100 a cada 5 min (1200/h). Depois: 200 a cada 5 min (2400/h).
  const seq = [
    [T0, 1000], [T0 + 5 * MIN, 900], [T0 + 10 * MIN, 800], [T0 + 15 * MIN, 700],
    [T0 + 20 * MIN, 2000], // reposição
    [T0 + 25 * MIN, 1800], [T0 + 30 * MIN, 1600]
  ];
  let s = estadoInicial();
  for (const [t, qtd] of seq) s = registrar(s, comAutomacao({}, { balls: { 3: qtd } }), t);
  const r = calcular(s, T0 + 30 * MIN);
  const b = r.grupos.bolas;
  assert.equal(b.estoque, 1600);
  assert.equal(b.consumoHora1h, 2400, 'só considera os 10 min depois da reposição');
  assert.equal(b.consumoHora6h, 2400);
  assert.equal(b.cobertoMs1h, 10 * MIN);
  assert.ok(b.consumoHora >= 0, 'nunca fica negativo');
  assert.equal(b.duracaoMs, 1600 / 2400 * HORA_MS);
});

test('lacuna maior que 5 min não entra no consumo nem no tempo coberto', () => {
  const seq = [
    [T0, 1000],
    [T0 + 5 * MIN, 950],     // 50 em 5 min
    [T0 + 15 * MIN, 850],    // lacuna de 10 min: ignorada (mesmo tendo caído 100)
    [T0 + 20 * MIN, 800]     // 50 em 5 min
  ];
  let s = estadoInicial();
  for (const [t, qtd] of seq) s = registrar(s, comAutomacao({}, { balls: { 3: qtd } }), t);
  const b = calcular(s, T0 + 20 * MIN).grupos.bolas;
  assert.equal(b.consumoHora1h, 600, '100 consumidos em 10 min cobertos');
  assert.equal(b.cobertoMs1h, 10 * MIN);
  assert.equal(LACUNA_MAX_MS, 5 * MIN);
});

test('consumo zero ou ~zero vira "sem consumo medido" e nunca divide por zero', () => {
  let s = registrar(estadoInicial(), comAutomacao({}, { balls: { 3: 500 } }), T0);
  for (let i = 1; i <= 4; i++) {
    s = registrar(s, comAutomacao({}, { balls: { 3: 500 } }), T0 + i * 5 * MIN);
  }
  const b = calcular(s, T0 + 20 * MIN).grupos.bolas;
  assert.equal(b.consumoHora1h, 0);
  assert.equal(b.consumoHora6h, 0);
  assert.equal(b.consumoHora, 0);
  assert.equal(b.duracaoMs, null);
  assert.equal(b.duracaoTexto, 'sem consumo medido');
  assert.equal(b.semConsumo, true);
  assert.equal(b.aviso, null, 'sem consumo não avisa duração baixa');
  assert.ok(Number.isFinite(b.consumoHora));
});

test('janela de 6 h cobre consumo antigo quando a de 1 h fica em zero', () => {
  // Gasta 1440/h nas primeiras 2 h (120 a cada 5 min) e para por 1 h.
  let s = estadoInicial();
  let qtd = 10000;
  for (let i = 0; i <= 36; i++) { // 36 * 5 min = 3 h
    if (i > 0 && i <= 24) qtd -= 60; // 60 a cada 5 min = 720/h por 2 h
    s = registrar(s, comAutomacao({}, { balls: { 3: qtd } }), T0 + i * 5 * MIN);
  }
  const t = T0 + 36 * 5 * MIN;
  const b = calcular(s, t).grupos.bolas;
  assert.equal(b.consumoHora1h, 0, 'últimos 60 min sem consumo');
  assert.equal(b.consumoHora6h, 1440 / 3, '2 h de gasto em 3 h cobertos');
  assert.equal(b.consumoHora, 480, 'usa a janela de 6 h quando a de 1 h é zero');
  assert.equal(b.cobertoMs6h, 3 * HORA_MS);
  assert.ok(b.duracaoMs > 0);
});

test('limiares configuráveis e aviso de zerado', () => {
  const entrada = comAutomacao({}, { balls: { 3: 2400 } });
  let s = registrar(estadoInicial(), entrada, T0);
  for (let i = 1; i <= 12; i++) {
    s = registrar(s, comAutomacao({}, { balls: { 3: 2400 - 50 * i } }), T0 + i * 5 * MIN);
  }
  const t = T0 + 60 * MIN;
  assert.equal(calcular(s, t).grupos.bolas.aviso, 'baixo');
  assert.equal(calcular(s, t, { limiarHoras: 2 }).grupos.bolas.aviso, null, 'duração 3 h não é baixa para 2 h');
  assert.equal(calcular(s, t, { limiarHoras: 4 }).grupos.bolas.aviso, 'baixo');
  assert.equal(calcular(s, t, { limiarHoras: 999 }).grupos.bolas.aviso, 'baixo');
  assert.equal(calcular(s, t, { limiarHoras: 'x' }).limiarHoras, 24, 'config inválida usa o padrão 24 h');

  let z = registrar(estadoInicial(), comAutomacao({}, { balls: { 3: 0 } }), T0);
  const rz = calcular(z, T0).grupos.bolas;
  assert.equal(rz.estoque, 0);
  assert.equal(rz.duracaoMs, 0);
  assert.equal(rz.aviso, 'zerado');
  assert.equal(rz.avisoTexto, 'Estoque de bolas zerado.');
});

test('grupo desligado na automação não gera aviso; desligar com estoque baixo gera um aviso', () => {
  // Desligado desde o início, com estoque zerado: nada.
  const desligado = comAutomacao({ lancar: false }, { balls: { 3: 0 } });
  const rd = calcular(registrar(estadoInicial(), desligado, T0), T0);
  assert.equal(rd.grupos.bolas.ativo, false);
  assert.equal(rd.grupos.bolas.aviso, null, 'sem alerta com a automação desligada');
  assert.equal(rd.grupos.bolas.duracaoMs, 0);
  assert.equal(rd.grupos.bolas.duracaoTexto, 'zerado');
  assert.deepEqual(rd.avisos, []);

  // Liga com 1200 e gasta 600/h: em 1 h sobra 600 (duração 1 h < 24 h).
  let s = registrar(estadoInicial(), comAutomacao({}, { balls: { 3: 1200 } }), T0);
  for (let i = 1; i <= 12; i++) {
    s = registrar(s, comAutomacao({}, { balls: { 3: 1200 - 50 * i } }), T0 + i * 5 * MIN);
  }
  assert.equal(calcular(s, T0 + 60 * MIN).grupos.bolas.aviso, 'baixo');
  // Desliga às 65 min, já com 550 e ritmo de 600/h.
  s = registrar(s, comAutomacao({ lancar: false }, { balls: { 3: 550 } }), T0 + 65 * MIN);
  const off = calcular(s, T0 + 65 * MIN);
  assert.equal(off.grupos.bolas.ativo, false);
  assert.equal(off.grupos.bolas.aviso, 'desligado');
  assert.match(off.grupos.bolas.avisoTexto, /Automação de bolas desligou com estoque baixo/);
  assert.deepEqual(off.avisos.map(a => [a.grupo, a.tipo]), [['bolas', 'desligado']]);
  // Na leitura seguinte, desligado de novo, o aviso de transição não repete.
  s = registrar(s, comAutomacao({ lancar: false }, { balls: { 3: 550 } }), T0 + 70 * MIN);
  assert.deepEqual(calcular(s, T0 + 70 * MIN).avisos, []);
});

test('desligar com estoque folgado não gera aviso; outros grupos seguem', () => {
  let s = registrar(estadoInicial(), comAutomacao({}, { balls: { 3: 100000 }, items: { 10: 0, 11: 5 } }), T0);
  for (let i = 1; i <= 12; i++) {
    s = registrar(s, comAutomacao({}, { balls: { 3: 100000 - 50 * i }, items: { 10: 0, 11: 5 } }), T0 + i * 5 * MIN);
  }
  s = registrar(s, comAutomacao({ lancar: false }, { balls: { 3: 99400 }, items: { 10: 0, 11: 5 } }), T0 + 65 * MIN);
  const r = calcular(s, T0 + 65 * MIN);
  assert.equal(r.grupos.bolas.aviso, null);
  assert.equal(r.grupos.pocoes.aviso, 'zerado', 'grupo ligado segue avisando');
  assert.equal(r.grupos.revives.aviso, null, 'revive com 5 e sem consumo medido');
});

test('formatar duração em português simples', () => {
  assert.equal(formatarDuracao(0), 'zerado');
  assert.equal(formatarDuracao(59 * MIN), 'menos de 1 h');
  assert.equal(formatarDuracao(HORA_MS), '1 h');
  assert.equal(formatarDuracao((5 * 60 + 20) * MIN), '5 h 20 min');
  assert.equal(formatarDuracao(23 * HORA_MS + 59 * MIN), '23 h 59 min');
  assert.equal(formatarDuracao(DIA_MS - 1), '23 h 59 min');
  assert.equal(formatarDuracao(DIA_MS), '1 dia');
  assert.equal(formatarDuracao(9 * DIA_MS), '9 dias');
  assert.equal(formatarDuracao(9 * DIA_MS + 5 * HORA_MS), '9 dias');
  for (const ruim of [null, undefined, NaN, -1, Infinity, '5']) {
    assert.equal(formatarDuracao(ruim), 'sem consumo medido');
  }
});

test('entradas inválidas e hostis nunca lançam; estado é saneado e serializável', () => {
  for (const entrada of [null, undefined, 0, 1, 'x', () => {}, true]) {
    assert.doesNotThrow(() => lerEntrada(entrada));
    assert.equal(lerEntrada(entrada).bolas.estoque, 0);
  }
  const comGetterRuim = base();
  Object.defineProperty(comGetterRuim, 'balls', { enumerable: true, get() { throw new Error('armadilha'); } });
  assert.doesNotThrow(() => lerEntrada(comGetterRuim));
  const proto = Object.create({ balls: { 3: 999 }, automation: { ballIds: [3] } });
  assert.equal(lerEntrada(proto).bolas.estoque, 0, 'só campos próprios');
  const estadoRuim = { grupos: { bolas: { estoque: -5, amostras: 'x', ativo: 1 }, pocoes: null } };
  assert.deepEqual(sanear(estadoRuim).grupos.bolas.estoque, 0);
  assert.equal(sanear(estadoRuim).grupos.bolas.ativo, false);
  assert.doesNotThrow(() => registrar(estadoRuim, base(), Number.NaN));
  assert.doesNotThrow(() => calcular(null, T0));
  assert.doesNotThrow(() => calcular(estadoInicial(), 'agora'));
});

test('estado serializa e desserializa; relógio para trás não empilha amostra', () => {
  let s = registrar(estadoInicial(), comAutomacao({}, { balls: { 3: 500 } }), T0);
  s = registrar(s, comAutomacao({}, { balls: { 3: 450 } }), T0 + 5 * MIN);
  const clone = desserializar(serializar(s));
  assert.deepEqual(clone, s);
  assert.equal(desserializar('{quebrado').grupos.bolas.estoque, 0);
  assert.equal(desserializar(JSON.stringify({ grupos: { bolas: { amostras: [{ at: T0 + 5 * MIN, qtd: 100 }, { at: T0, qtd: 200 }] } } })).grupos.bolas.amostras.length, 2);
  // Relógio atrás: a amostra antiga não é reempilhada nem lança.
  const atras = registrar(s, comAutomacao({}, { balls: { 3: 100 } }), T0 + 2 * MIN);
  assert.equal(atras.grupos.bolas.amostras.length, 2);
  assert.equal(atras.grupos.bolas.amostras[1].at, T0 + 5 * MIN);
  // Estado sanitizado com amostras fora de ordem é reordenado.
  const desordenado = sanear({ grupos: { bolas: { amostras: [{ at: T0 + 5 * MIN, qtd: 100 }, { at: T0, qtd: 200 }] } } });
  assert.deepEqual(desordenado.grupos.bolas.amostras.map(a => a.at), [T0, T0 + 5 * MIN]);
});
