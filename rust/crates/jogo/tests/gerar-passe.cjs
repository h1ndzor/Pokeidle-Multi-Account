'use strict';
// Gera fixtures/passe.json rodando src/passe.js. Uso: node gerar-passe.cjs
const { sorteio, rodar, gravar } = require('./gerar-comum.cjs');
const { mundoPaginas, divergencia } = require('./gerar-paginas.cjs');
const { createPasse, describe, pageClaim, QUERY } = require('../../../../src/passe');

const mundo = def => mundoPaginas(def, h => {
  h.tipo = c => { if (c === QUERY) return 'consultar'; if (c === `(${pageClaim})()`) return 'pegar'; throw Error('script desconhecido'); };
  for (const i of def.auto ?? []) h.auto[i] = true;
  const passe = createPasse({
    pages: () => h.abertas, changed: () => h.log.push(['mudou']), report: (id, t) => h.log.push(['relato', id, t]), history: (id, t) => h.log.push(['historico', id, t]),
    auto: id => h.auto[id] === true, skip: id => h.pular[id] === true, remind: ids => h.log.push(['lembrar', ids]), now: () => h.at
  });
  return {
    estado: () => ({ resumo: passe.summary(), contas: [0, 1, 2, 3].map(i => passe.stateOf(i)) }),
    passos: {
      atualizar: p => h.tarefa(p.nome, passe.refreshAll()), tudo: p => h.tarefa(p.nome, passe.claimAll()), uma: p => h.tarefa(p.nome, passe.claimOne(p.id)),
      esquecer: p => passe.forget(p.id), auto: p => { h.auto[p.id] = p.on; }, pular: p => { h.pular[p.id] = p.on; }
    }
  };
});
const at = { op: 'atualizar', nome: 'a' }, tudo = (nome = 't') => ({ op: 'tudo', nome }), uma = (id, nome = 'u') => ({ op: 'uma', id, nome });
const resp = (valor, indice = 0) => ({ op: 'responder', valor, indice }), falha = { op: 'responder', falha: true };
const rs = (...v) => v.map(x => resp(x)), tempo = ms => ({ op: 'tempo', ms }), pular = (id, on = true) => ({ op: 'pular', id, on }), auto = (id, on = true) => ({ op: 'auto', id, on });
const ok = (title = 'Dia 2!', prizes = ['200 coins']) => ({ status: 'ok', title, prizes }), ocupada = { status: 'ocupada', modal: 'mercado' }, falhou = { status: 'falhou', note: 'Nível mínimo 30' };
const d = (contas, x = {}) => ({ contas, ...x });
const NOITE = Date.parse('2026-12-05T23:59:00Z'); // 20:59 em Brasília

const R = [
  ['pega em todas', d(4), [at, ...rs('pronto', 'nada', 'pronto', 'fora'), tudo(), tudo('t2'), uma(0), resp(ok('Dia 3!', ['500 coins'])), resp({ status: 'nada' }), resp(ok('Dia 7!', ['Boost de XP 2h', '3 diamantes'])), resp({ status: 'fora' }), ...rs('nada', 'nada', 'nada', 'fora')]],
  ['respostas fora de ordem', d(3), [tudo(), resp(ok(), 2), resp(falhou, 1), resp(ocupada), resp('nada', 1), resp('pronto', 1), resp('pronto')]],
  ['pega uma só', d(2), [at, ...rs('pronto', 'pronto'), uma(1), uma(7), uma(0), at, resp(ok()), resp('nada', 2), ...rs('pronto', 'pronto')]],
  ['página destruída, sem resposta e que lança', d(4), [{ op: 'wc', wc: 'w0', campos: { destruida: true } }, { op: 'wc', wc: 'w1', campos: { lanca: true } }, at, falha, resp('pronto'), tudo(), falha, resp(null), falha, falha, uma(0), uma(1)]],
  ['nenhuma conta aberta', d(0), [at, tudo(), uma(0), tempo(8.5 * 3600000), at]],
  ['respostas estranhas', d(2), [at, ...rs('outra', 5), tudo(), ...rs('texto', []), falha, falha, tudo(), ...rs({ status: 7 }, { status: null, note: 'x' }), falha, falha, uma(0), resp({}), resp({ on: true })]],
  ['sozinho: só nas ligadas, sem veto, e de novo depois de 5 min', d(4, { auto: [0, 1, 2] }), [pular(1), at, ...rs('pronto', 'pronto', 'pronto', 'pronto'), tudo(), resp(ok()), resp('nada'), resp(ocupada), resp('pronto'),
    pular(1, false), at, ...rs('nada', 'pronto', 'pronto', 'pronto'), resp(ok()), resp('nada'), tempo(299999), at, ...rs('nada', 'nada', 'pronto', 'pronto'), tempo(1), at, ...rs('nada', 'nada', 'pronto', 'pronto'), resp(ok()), resp('nada')]],
  ['sozinho: falha não vira aviso', d(1, { auto: [0] }), [at, resp('pronto'), falha, falha, at, resp('pronto'), tempo(300000), at, resp('pronto'), resp(falhou), resp('pronto')]],
  ['sozinho com outra atualização no meio', d(2, { auto: [0, 1] }), [at, ...rs('pronto', 'pronto'), { op: 'atualizar', nome: 'b' }, resp('pronto', 1), resp('pronto', 1), resp(ok()), resp('nada'), resp(ok()), resp('nada')]],
  ['atualização durante o pegar tudo não pega sozinho', d(1, { auto: [0] }), [tudo(), at, resp('pronto', 1), resp(ok()), resp('nada')]],
  ['pegar tudo e depois sozinho', d(1, { auto: [0] }), [tudo(), resp(falhou), resp('pronto'), resp(ok()), resp('nada')]],
  ['esquecer zera a espera', d(1, { auto: [0] }), [at, resp('pronto'), resp(falhou), resp('pronto'), { op: 'esquecer', id: 0 }, at, resp('pronto'), resp(ok()), resp('nada')]],
  ['relógio volta: espera mais', d(1, { auto: [0] }), [at, resp('pronto'), resp(falhou), resp('pronto'), tempo(-1000), at, resp('pronto'), tempo(300999), at, resp('pronto'), tempo(1), at, resp('pronto')]],
  ['conta fechada some da contagem', d(2), [at, ...rs('pronto', 'pronto'), { op: 'fechar', id: 0 }, at, resp('pronto')]],
  ['lembrete às 21h, uma vez por dia', d(3, { inicio: NOITE }), [at, ...rs('pronto', 'nada', 'pronto'), tempo(59999), at, ...rs('pronto', 'nada', 'pronto'), tempo(1), at, ...rs('pronto', 'nada', 'pronto'), at, ...rs('pronto', 'nada', 'pronto'),
    tempo(3 * 3600000 - 1), at, ...rs('pronto', 'nada', 'pronto'), tempo(1), at, ...rs('pronto', 'nada', 'pronto'), tempo(21 * 3600000), at, ...rs('nada', 'nada', 'nada'), at, ...rs('pronto', 'nada', 'nada'), tempo(86400000), at, ...rs('pronto', 'nada', 'nada')]],
  ['lembrete espera saber de todas', d(2, { inicio: NOITE + 60000 }), [at, resp('pronto'), falha, at, resp('pronto'), resp('nada')]],
  ['lembrete depois de pegar sozinho', d(2, { inicio: NOITE + 60000, auto: [0] }), [at, ...rs('pronto', 'pronto'), resp(ok()), resp('nada')]],
  ['lembrete sem conta aberta gasta o dia', d(0, { inicio: NOITE + 60000 }), [at, { op: 'abrir', id: 0, wc: 'w0' }, at, resp('pronto')]]
];
// Onde a porta recusa: [nome, def, passos, o que o original fez].
const D = [
  ['sozinho: veto apareceu enquanto a conta anterior era atendida', d(2, { auto: [0, 1] }), [at, ...rs('pronto', 'pronto'), pular(1), resp(ok()), resp('nada')], ['script', 'w1', 'pegar']],
  ['sozinho: opção desligada enquanto a conta anterior era atendida', d(2, { auto: [0, 1] }), [at, ...rs('pronto', 'pronto'), auto(1, false), resp(ok()), resp('nada')], ['script', 'w1', 'pegar']],
  ['sozinho: conta trocada enquanto a anterior era atendida', d(2, { auto: [0, 1] }), [at, ...rs('pronto', 'pronto'), { op: 'abrir', id: 1, wc: 'w9' }, resp(ok()), resp('nada')], ['script', 'w1', 'pegar']],
  ['sozinho: resultado de conta trocada', d(1, { auto: [0] }), [at, resp('pronto'), { op: 'abrir', id: 0, wc: 'w9' }, resp(ok())], ['historico', 0, '🎟 Dia 2: 200 coins (sozinho).']],
  ['todas: resultado de conta trocada', d(2), [tudo(), { op: 'abrir', id: 1, wc: 'w9' }, resp(ok()), resp(ok('Dia 9!'))], ['historico', 1, '🎟 Dia 9: 200 coins.']],
  ['uma: resultado de conta trocada', d(1), [uma(0), { op: 'abrir', id: 0, wc: 'w9' }, resp(ok())], ['historico', 0, '🎟 Dia 2: 200 coins.']],
  ['consulta de conta trocada', d(1, { inicio: NOITE + 60000 }), [at, { op: 'abrir', id: 0, wc: 'w9' }, resp('pronto')], ['lembrar', [0]]]
];

// Sorteio sem trocar a página da conta (essas diferenças estão em D) e sem mudar veto no meio.
function acaso(s) {
  let n = 0;
  return (h, i) => {
    if (i >= 50) return null;
    const parado = !h.scripts.length;
    return s.de([
      () => ({ op: 'atualizar', nome: 'a' + ++n }), () => ({ op: 'tudo', nome: 't' + ++n }), () => ({ op: 'uma', id: s.ate(4), nome: 'u' + ++n }),
      () => tempo(s.de([1000, 60000, 300000, 3600000, 7200000])), () => (parado ? pular(s.ate(3), s.chance(.3)) : resp('pronto')),
      () => (parado ? auto(s.ate(3), s.chance(.7)) : resp('nada')), () => ({ op: 'wc', wc: 'w' + s.ate(3), campos: { lanca: s.chance(.1) } }),
      ...Array(8).fill(() => (s.chance(.1) ? falha : resp(s.de(['pronto', 'pronto', 'nada', 'fora', ok('Dia ' + ++n + '.'), ok('', []), ocupada, falhou]), s.ate(Math.max(1, h.scripts.length)))))
    ])();
  };
}
const textos = [null, 5, 'ok', [], {}, ok('Dia 7!', ['Boost de XP 2h', '3 diamantes']), ok('', []), ok('Dia 1!!..', ['', 5, null, 'x']), ok(5, 'x'), ok('...'), { status: 'ok' }, { status: 'nada' }, { status: 'fora' }, ocupada, falhou, { status: 'falhou', note: '' }, { status: 'x', note: 5 }, ok('Açaí! é bom!', ['ção'])];
(async () => {
  const roteiros = [], sorteados = [], divergencias = [];
  for (const [nome, def, passos] of R) roteiros.push(await rodar(nome, def, passos, mundo));
  for (const [nome, def, passos, item] of D) divergencias.push(divergencia(await rodar(nome, def, passos, mundo), item));
  for (let i = 0; i < 150; i++) sorteados.push(await rodar('sorteio ' + i, d(3, { auto: [0, 1] }), acaso(sorteio(9000 + i)), mundo));
  gravar('passe.json', { roteiros, sorteados, divergencias, textos: textos.map(v => ({ v, texto: describe(v) })) });
})();
