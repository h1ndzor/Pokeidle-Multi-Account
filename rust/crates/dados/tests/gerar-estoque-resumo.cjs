// Gera tests/fixtures/estoque_resumo.json rodando o JS original. Preferências sintéticas.
process.env.TZ = 'UTC';
const { createResumoEstoque } = require('../../../../src/estoque-resumo');
const { criarEstoque } = require('../../../../src/estoque-monitor');
const { sorteio, gravar } = require('./gerar-comum.cjs');

const r = sorteio(99);
const T0 = Date.UTC(2026, 11, 23, 12);
const MIN = 60000, H = 3600000;
// O mesmo texto que o app grava em preferences.json (main.js, preferenceText).
const arquivo = prefs => JSON.stringify(prefs, null, 2);

const iniciais = [
  { names: ['Conta 1', 'Conta 2', 'Conta 3', 'Conta 4'], estoqueResumoAt: [0, 0, 0, 0], estoqueResumoTentativaEm: [0, 0, 0, 0] },
  { accountCount: 2 }, {},
  { estoqueResumoAt: null, estoqueResumoTentativaEm: 'x', extra: 'Poção' },
  { estoqueResumoAt: [T0, -1, 1.5, '5'], estoqueResumoTentativaEm: [] },
  { estoqueResumoAt: { 0: T0, 1: 7 }, estoqueResumoTentativaEm: 'abc' },
  { estoqueResumoAt: [1], votedAt: [0, 0, 0, 0] }
];

// Operações em sequência numa conta de preferências, com falha de gravação e reinício no meio.
function roteiro(n) {
  let prefs = JSON.parse(JSON.stringify(iniciais[n % iniciais.length]));
  let falha = false, gravado = null, avisos = [];
  const criar = () => createResumoEstoque({ prefs,
    gravar: () => { if (falha) throw Error('disco'); gravado = arquivo(prefs); }, log: a => avisos.push(a) });
  let store = criar();
  const tokens = []; // ordem de criação -> token
  const inicial = arquivo(prefs);
  let agora = T0;
  const passos = [];
  for (let i = 0; i < 24; i++) {
    agora += r.um([1000, MIN, 10 * MIN, 6 * H]);
    falha = r.chance(0.15); gravado = null; avisos = [];
    const id = r.um([0, 0, 0, 1, 1, 2, 3, 4, -1]);
    const passo = { op: r.um(['marcar', 'marcar', 'confirmar', 'confirmar', 'consultar', 'reiniciar']), id, falha };
    if (passo.op === 'marcar') {
      passo.ts = r.um([agora, agora, agora, agora, 0, -1, 1.5, null]);
      const token = store.marcarTentativa(id, passo.ts ?? NaN);
      if (token !== null) tokens.push(token);
      passo.token = token === null ? null : tokens.indexOf(token);
    } else if (passo.op === 'confirmar') {
      passo.token = tokens.length && r.chance(0.9) ? r.um([tokens.length - 1, tokens.length - 1, r.inteiro(0, tokens.length - 1)]) : null;
      passo.ok = r.um([true, true, false]);
      passo.agora = r.um([agora, agora, agora, 0, 1.5, null]);
      passo.resolvido = store.confirmar(id, passo.token === null ? null : tokens[passo.token], passo.ok, passo.agora ?? NaN);
    } else if (passo.op === 'consultar') {
      const c = store.contrato(id);
      passo.contrato = { ultimo: c.ultimo, pendenteEm: c.pendenteEm, emVoo: c.emVoo,
        ultimoDe: store.ultimoDe(id), pendenteDe: store.pendenteDe(id), vivo: store.emVoo(id) };
    } else {
      prefs = JSON.parse(arquivo(prefs)); // app fechado e reaberto: a tentativa viva se perde
      store = criar();
    }
    passo.prefs = JSON.stringify(prefs);
    passo.gravado = gravado;
    passo.avisos = avisos;
    passos.push(passo);
  }
  return { inicial, passos };
}

// Monitor + controle juntos: 4 leituras por hora, entrega que falha, disco que falha e reinício.
function conjunto(n) {
  let prefs = { estoqueResumoAt: [0, 0, 0, 0], estoqueResumoTentativaEm: [0, 0, 0, 0] };
  let falha = false;
  const criar = () => createResumoEstoque({ prefs, gravar: () => { if (falha) throw Error('disco'); }, log() {} });
  let store = criar(), monitor = criarEstoque();
  const inicial = arquivo(prefs);
  let agora = T0;
  const passos = [];
  const quadro = { sessao: 1, items: { 10: 30, 20: 3 }, automation: { autoPotion: true, potionIds: [10], autoRevive: true, reviveIds: [20] } };
  for (let i = 0; i < 60; i++) {
    agora += r.um([5 * MIN, 10 * MIN, 15 * MIN, H, 6 * H]);
    falha = r.chance(0.1);
    const passo = { agora, falha };
    if (r.chance(0.05)) { prefs = JSON.parse(arquivo(prefs)); store = criar(); monitor = criarEstoque(); passo.reiniciou = true; }
    passo.destinoOk = !r.chance(0.15); passo.silenciado = r.chance(0.15);
    passo.entrada = JSON.parse(JSON.stringify(quadro));
    passo.mensagens = monitor.ler(passo.entrada, agora, false,
      { ligado: true, destinoOk: passo.destinoOk, silenciado: passo.silenciado, ...store.contrato(n % 4) });
    passo.resultado = r.um([true, true, false, null]);
    if (passo.resultado !== null) monitor.resultadoResumo(passo.resultado, agora + 2000);
    passo.prefs = JSON.stringify(prefs);
    passos.push(passo);
  }
  return { id: n % 4, inicial, passos };
}

gravar('estoque_resumo', {
  roteiros: Array.from({ length: 42 }, (_, n) => roteiro(n)),
  conjuntos: Array.from({ length: 6 }, (_, n) => conjunto(n))
});
