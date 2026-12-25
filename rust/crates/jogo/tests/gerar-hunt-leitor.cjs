'use strict';
// Gera fixtures/hunt_leitor.json rodando src/hunt-leitor.js. Uso: node gerar-hunt-leitor.cjs
const { sorteio, rodar, gravar, clonar } = require('./gerar-comum.cjs');
const { ler } = require('../../../../src/hunt-leitor');

const linha = { slug: 'ilha', regiao: 'outland-1', nivel: 10, xpH: 510, abatesH: 30, liberada: 1, inviavel: 0 };
const texto = 'Evento! +500% XP', evento = { texto, tempo: '1:20:00' };
const sem = (o, ...ks) => Object.fromEntries(Object.entries(o).filter(([k]) => !ks.includes(k)));

// Interpretação: cada resposta crua passa por ler() com uma página parada.
async function interpretar(bruto) {
  const wc = { mainFrame: 1, isDestroyed: () => false, isLoadingMainFrame: () => false, getURL: () => 'https://pokeidle.io/',
    executeJavaScriptInIsolatedWorld: async () => clonar(bruto) };
  return { bruto, sinal: await ler({ wc, base: 'https://pokeidle.io/', document: 'd' }) };
}
const brutos = [null, false, 0, '', {}, [], { evento }, { ranking: [linha] }, { evento, ranking: [linha] }, { evento, ranking: [] },
  { evento, ranking: 5 }, { evento, ranking: {} }, { evento, ranking: [null] }, { evento, ranking: [linha, null] }, { evento, ranking: [5] }, { evento, ranking: [[]] }];
for (const t of ['Sem evento', 'sem evento ativo', 'SEM EVENTO ATIVO', 'sem evento  ativo', 'Sem evento!', ' sem evento', 'sem evento ', '',
  'Evento!', 'Evento! XP', '+500% XP', 'Evento! +500 % xp', 'Evento! -500% XP', 'Evento! − 500% XP', 'Evento! -\u00a05 +500% XP', 'fim - já +500% XP', 'Evento! 100000 +500% XP',
  'Evento! 99999 +500% XP', 'Evento! +10000% XP', 'Evento! +10001% XP', 'Evento! +10000,5% XP', 'Evento! 1.2.3% XP', 'Evento! 20000.5% shiny +5% XP', 'Evento! 5,% XP 7% xp',
  'Evento! +500% XP e +10% XP', 'Evento! +500% XP +50% farm', 'Evento! +500% XP +50% farm +5% shiny', 'Evento! +50% farm', 'Evento! +0% XP', 'Evento! +50% ouro +500% XP',
  'Evento! xp: 500%', 'Evento! xp de xp +500% XP', 'Evento! +500% XP 50%', 'Evento de verão ☀ +500% XP', 'x'.repeat(501), 'Evento! +500% XP ' + 'x'.repeat(484), 5, null, ['sem evento x']])
  brutos.push({ evento: { texto: t, tempo: '1:20:00' }, ranking: [linha] });
for (const tempo of [null, '', '0:00', '0:01', '00:00:00', '168:00:00', '167:59:59', '1:60', 'x', 5, '999:00:00']) brutos.push({ evento: { texto, tempo }, ranking: [linha] });
const L = (...rows) => brutos.push({ evento, ranking: rows }, { evento: { texto: 'Sem evento', tempo: null }, ranking: rows });
for (const k of Object.keys(linha)) {
  L(sem(linha, k));
  for (const v of [0, 1, '0', '1', 'true', 'false', '', -1, 1.5, 1e9, 1e9 - 1, '1e9', 'Ilha', 'a b', null, true, false]) L({ ...linha, [k]: v });
}
for (const [a, b] of [['slug', 'id'], ['regiao', 'region'], ['nivel', 'level'], ['xpH', 'xpPorHora'], ['abatesH', 'kph'], ['liberada', 'liberado'], ['inviavel', 'blocked'], ['inviavel', 'inviável'], ['inviavel', 'invalida']])
  L({ ...linha, [b]: linha[a] }) || L({ ...sem(linha, a), [b]: linha[a] });
for (const outland of [1, 2, '1', '01', 0, '', 9999, 10000, 1.5, 'um', null, true]) L({ ...linha, outland });
for (const regiao of ['Outland 1', 'OUTLAND - 01', 'outland--1', 'outland1', 'outland', 'outland-', 'outland-1a', 'kanto', ' outland-1 ', 'outland-99999', 'óutland-1', 'outlan'])
  for (const outland of [1, 2]) L({ ...linha, regiao, outland });
L({ ...linha, outland: 1, numeroOutland: 1 }); L({ ...linha, outlandNum: 1 });
L(linha, linha); L(linha, { ...linha, slug: 'gruta' }); L(linha, { ...linha, liberada: 0 }); L(linha, { ...linha, inviavel: 1 });
L(linha, { ...linha, slug: 5 }, { ...linha, slug: 5 }); L(sem(linha, 'slug'), sem(linha, 'slug')); L({ ...linha, slug: 'gruta', liberada: 0 }, { ...linha, slug: 'gruta' });

const lerP = (nome, x = {}) => ({ op: 'ler', nome, wc: 'w0', documento: 'd0', ...x });
const resp = (valor = { evento, ranking: [linha] }, x = {}) => ({ op: 'responder', valor, ...x });
const falha = { op: 'responder', falha: true }, tempo = ms => ({ op: 'tempo', ms }), pagina = (campos, wc = 'w0') => ({ op: 'pagina', wc, campos });
const def = { contas: [{}] };
const R = [
  ['lê e volta a ler', [lerP('a'), resp(), lerP('b'), resp()]],
  ['não empilha no mesmo documento', [lerP('a'), lerP('b'), resp(), lerP('c'), resp()]],
  ['outro documento na mesma página', [lerP('a'), lerP('b', { documento: 'd1' }), lerP('c', { documento: 'd1' }), resp(), lerP('e', { documento: 'd1' }), resp(), lerP('f', { documento: 'd1' })]],
  ['outra página', [lerP('a'), lerP('b', { wc: 'w1', documento: 'd1' }), resp(null, { indice: 1 }), resp()]],
  ['dez segundos', [lerP('a'), tempo(9999), tempo(1), lerP('b'), resp(), lerP('c'), resp(), tempo(10000)]],
  ['prazo vencido e documento novo', [lerP('a'), tempo(10000), lerP('b', { documento: 'd1' }), resp(), lerP('c', { documento: 'd1' }), resp()]],
  ['resposta atrasada não vale como a próxima', [lerP('a'), tempo(10000), resp(), tempo(1), lerP('b'), tempo(5000), resp(null), tempo(10000)]],
  ['script recusado', [lerP('a'), falha, lerP('b'), resp()]],
  ['script lança', [pagina({ scriptLanca: true }), lerP('a'), pagina({ scriptLanca: false }), lerP('b'), resp()]],
  ['página sumiu', [lerP('a'), pagina({ destruida: true }), resp(), lerP('b')]],
  ['sem página ou sem base', [lerP('a', { wc: null }), lerP('b', { base: 'https://fora.invalid/' }), lerP('c', { base: '' })]]
];
for (const c of [{ url: 'https://pokeidle.io/?hunt=ilha' }, { url: 'https://fora.invalid/' }, { url: 'https://pokeidle.io/#x' }, { url: '' }, { carregando: true }, { quadro: 'q1' }, { destruida: true }])
  R.push(['mudou antes ' + JSON.stringify(c), [pagina(c), lerP('a'), resp()]], ['mudou durante ' + JSON.stringify(c), [lerP('a'), pagina(c), resp(), lerP('b')]]);

// Linhas e textos sorteados.
function acaso(s) {
  const pedaco = () => s.de(['Evento!', '+500% XP', '50%', 'farm', '10,5 % shiny', '-3', 'XP', ':', '123456', '99999', '%', 'xp 20%', '.', '1.5', '20000%', '−', ' ', 'ação']);
  const l = {};
  for (const [k, v] of Object.entries({ ...linha, slug: s.de(['ilha', 'gruta', 'mar']), regiao: s.de(['outland-1', 'outland-2', 'kanto', 'Outland 2']), xpH: s.ate(900), abatesH: s.ate(90) })) if (s.chance(.97)) l[k] = v;
  if (s.chance(.3)) l.outland = 1 + s.ate(2);
  return { t: Array.from({ length: 1 + s.ate(4) }, pedaco).join(s.de(['', ' '])), l };
}
(async () => {
  const interpretacoes = [], roteiros = [];
  for (const b of brutos) interpretacoes.push(await interpretar(b));
  const s = sorteio(77);
  for (let i = 0; i < 1200; i++) interpretacoes.push(await interpretar({ evento: { texto: s.chance(.5) ? acaso(s).t : texto, tempo: '1:20:00' }, ranking: Array.from({ length: 1 + s.ate(3) }, () => acaso(s).l) }));
  for (const [nome, passos] of R) roteiros.push(await rodar(nome, def, passos));
  const conta = f => interpretacoes.filter(i => i.sinal && f(i.sinal)).length;
  console.log('legíveis', conta(x => x.legivel), 'confiáveis', conta(x => x.confiavel), 'nulos', interpretacoes.filter(i => !i.sinal).length);
  gravar('hunt_leitor.json', { interpretacoes, roteiros });
})();
