'use strict';
// Gera fixtures/ultra.json rodando src/ultra.js. Uso: node gerar-ultra.cjs
const { sorteio, rodar, gravar } = require('./gerar-comum.cjs');
const { mundoPaginas, divergencia } = require('./gerar-paginas.cjs');
const { createUltra, pageAction } = require('../../../../src/ultra');

const mundo = def => mundoPaginas(def, h => {
  h.tipo = c => {
    for (const q of [true, false]) if (c === `(${pageAction})(${q})`) return q ? 'ligar' : 'desligar';
    if (c.startsWith('(() => { let s = null;')) return 'consultar';
    throw Error('script desconhecido');
  };
  const ultra = createUltra({ pages: () => h.abertas, changed: () => h.log.push(['mudou']), later: h.agendar });
  return {
    estado: () => ({ resumo: ultra.summary(), contas: [0, 1, 2, 3].map(i => ultra.stateOf(i)) }),
    passos: {
      atualizar: p => h.tarefa(p.nome, ultra.refreshAll()), aplicar: p => h.tarefa(p.nome, ultra.apply(p.quer)), alternar: p => h.tarefa(p.nome, ultra.toggle()),
      carregou: p => ultra.pageLoaded(p.id), esquecer: p => ultra.forget(p.id)
    }
  };
});
const at = { op: 'atualizar', nome: 'a' }, alternar = (nome = 't') => ({ op: 'alternar', nome }), aplicar = (quer, nome = 'p') => ({ op: 'aplicar', quer, nome });
const resp = (valor, indice = 0) => ({ op: 'responder', valor, indice }), falha = { op: 'responder', falha: true }, rs = (...v) => v.map(x => resp(x));
const q = (on, saved = on) => ({ on, saved }), tempo = ms => ({ op: 'tempo', ms }), abrir = (id, wc) => ({ op: 'abrir', id, wc }), fechar = id => ({ op: 'fechar', id });
const d = contas => ({ contas });
const R = [
  ['liga em todas e depois desliga', d(4), [at, ...rs(q(false), q(false, true), q(true), q(false)), alternar(), alternar('t2'), aplicar(false), ...rs('on', 'saved', 'on', 'on'), ...rs(q(true), q(false, true), q(true), q(true)),
    alternar('t3'), ...rs('off', 'off', 'off', 'off'), ...rs(q(false), q(false), q(false), q(false))]],
  ['sem saber o estado, liga', d(2), [alternar(), ...rs('on', 'saved'), ...rs(q(true), q(false, true))]],
  ['sem conta aberta', d(0), [at, alternar(), aplicar(false)]],
  ['página destruída e que lança', d(3), [{ op: 'wc', wc: 'w0', campos: { destruida: true } }, { op: 'wc', wc: 'w1', campos: { lanca: true } }, at, resp(q(true)), alternar(), falha, falha, aplicar(false), resp('off'), resp(q(false))]],
  ['todas mortas', d(2), [{ op: 'wc', wc: 'w0', campos: { destruida: true } }, { op: 'wc', wc: 'w1', campos: { destruida: true } }, at, alternar(), { op: 'carregou', id: 0 }, tempo(8000)]],
  ['respostas estranhas', d(3), [at, ...rs(null, 'on', []), at, ...rs({}, { on: 1 }, { saved: 'x' }), aplicar(true), ...rs('ligado', { on: true }, 5), ...rs(5, q(false), falha.valor)]],
  ['respostas fora de ordem', d(3), [at, resp(q(true), 2), resp(q(false, true), 1), resp(q(false))]],
  ['atualização no meio da aplicação', d(2), [aplicar(true), at, resp(q(false), 1), resp('on'), resp(q(true), 1), resp(q(true)), resp('on'), resp(q(true)), resp(q(true)), resp(q(true)), resp(q(true))]],
  ['depois de carregar', d(2), [{ op: 'carregou', id: 1 }, tempo(7999), tempo(1), resp(q(false, true)), tempo(17000), resp(q(true)), { op: 'carregou', id: 0 }, fechar(0), tempo(25000)]],
  ['carregou e a consulta falha', d(1), [{ op: 'carregou', id: 0 }, tempo(8000), falha, tempo(17000), resp(q(true))]],
  ['fechada some da contagem', d(2), [at, ...rs(q(true), q(false)), fechar(1), at, resp(q(true)), alternar(), resp('off'), resp(q(false))]],
  ['esquecer', d(2), [at, ...rs(q(true), q(true)), { op: 'esquecer', id: 0 }, alternar(), ...rs('on', 'on'), ...rs(q(true), q(true))]]
];
const D = [
  ['conta trocada na fila: página antiga ainda viva', d(2), [aplicar(true), abrir(1, 'w9'), resp('on')], ['script', 'w1', 'ligar']],
  ['conta fechada na fila', d(2), [aplicar(false), fechar(1), resp('off')], ['script', 'w1', 'desligar']]
];
// Resposta de página antiga: o original grava na conta nova. Vai no estado, não no registro.
const T = [
  ['consulta', d(1), [at, abrir(0, 'w9'), resp(q(true))]],
  ['consulta avulsa', d(1), [{ op: 'carregou', id: 0 }, tempo(8000), abrir(0, 'w9'), resp(q(true))]],
  ['aplicação', d(1), [aplicar(true), abrir(0, 'w9'), resp('on'), falha]]
];
function acaso(s) {
  let n = 0;
  return (h, i) => i >= 45 ? null : s.de([
    () => ({ op: 'atualizar', nome: 'a' + ++n }), () => alternar('t' + ++n), () => aplicar(s.chance(.5), 'p' + ++n), () => ({ op: 'carregou', id: s.ate(4) }), () => tempo(s.de([1000, 8000, 17000])),
    () => ({ op: 'esquecer', id: s.ate(3) }), () => ({ op: 'wc', wc: 'w' + s.ate(3), campos: { lanca: s.chance(.2) } }),
    ...Array(9).fill(() => (s.chance(.1) ? falha : resp(s.de(['on', 'on', 'saved', 'off', q(true), q(true), q(false, true), q(false), null]), s.ate(Math.max(1, h.scripts.length)))))
  ])();
}
(async () => {
  const roteiros = [], sorteados = [], divergencias = [], trocadas = [];
  for (const [nome, def, passos] of R) roteiros.push(await rodar(nome, def, passos, mundo));
  for (const [nome, def, passos, item] of D) divergencias.push(divergencia(await rodar(nome, def, passos, mundo), item));
  for (const [nome, def, passos] of T) {
    const r = await rodar(nome, def, passos, mundo);
    if (r.passos.findLast(p => p.estado).estado.contas[0] !== 'on') throw Error('o original não gravou na conta nova: ' + nome);
    trocadas.push(r);
  }
  for (let i = 0; i < 120; i++) sorteados.push(await rodar('sorteio ' + i, d(3), acaso(sorteio(12000 + i)), mundo));
  gravar('ultra.json', { roteiros, sorteados, divergencias, trocadas });
})();
