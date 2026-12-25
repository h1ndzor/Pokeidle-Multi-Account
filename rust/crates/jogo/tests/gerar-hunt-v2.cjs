'use strict';
// Gera fixtures/hunt_v2.json rodando src/hunt-v2.js com o executor e o leitor ORIGINAIS juntos.
// Uso: node gerar-hunt-v2.cjs
const { INICIO, sorteio, rodar, gravar, clonar } = require('./gerar-comum.cjs');
const { divergencia } = require('./gerar-paginas.cjs');
const v2 = require('../../../../src/hunt-v2');

const BASE = 'https://pokeidle.io/', ALVO = BASE + '?hunt=';
const pref = { ...v2.defaults, sugerirHunt: true }, troca = { ...pref, modo: 'trocar' };
const ilha = { regiao: 'outland-1', slug: 'ilha', liberada: 1, inviavel: 0, nivel: 1, xpH: 12, abatesH: 10 };
const tempo = (ms, x = {}) => ({ op: 'tempo', ms, ...x });
const conta = (campos, id = 0) => ({ op: 'conta', id, campos });
const pagina = (campos, wc = 'w0') => ({ op: 'pagina', wc, campos });
const cfg = (p = troca, id = 0) => ({ op: 'configurar', id, pref: p });
const tique = (id = 0) => ({ op: 'tique', id });
const resp = valor => ({ op: 'responder', valor });
const doc = (documento, id = 0) => ({ op: 'documento', id, documento });
const relogio = s => [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map(n => String(n).padStart(2, '0')).join(':');
// Resposta da página: evento com relógio andando e ranking.
const pag = (o = {}) => h => resp({
  evento: 'evento' in o ? o.evento : { texto: o.texto ?? 'Evento! +500% XP', tempo: relogio(Math.max(0, (o.resta ?? 5000) - (o.parado ? 0 : Math.floor((h.at - INICIO) / 1000)))) },
  ranking: o.ranking ?? [ilha]
});
const semEvento = { evento: { texto: 'Sem evento', tempo: null } };
const ler = (o, ms = 30000) => [tempo(ms), tique(), pag(o)];
const naHunt = { place: 'hunt', slug: 'rota' };
const def = (x = {}) => ({ contas: [naHunt], motor: true, trocaPelaPreferencia: true, ...x }), duas = def({ contas: [naHunt, naHunt] });
const chegar = (slug = 'ilha') => [pagina({ url: ALVO + slug }), doc('n0'), { op: 'navegou', ok: true }, resp('x'), pagina({ url: BASE }), resp(true),
  tempo(10), conta({ connection: 'c9', slug }), { op: 'observar', id: 0 }];

const R = [], r = (nome, passos, d = def()) => R.push([nome, d, passos]);
r('desligado não lê', [tempo(30000), tique(), { op: 'revogar', id: 0 }, tique()]);
r('sugere uma vez por destino e por conta', [cfg(pref), ...ler(), ...ler(), cfg(pref, 1), tique(1), pag(), ...ler({ ranking: [ilha, { ...ilha, slug: 'gruta', xpH: 99 }] }), ...ler()], duas);
r('minutos só na hunt indicada', [cfg(pref), conta({ slug: 'ilha' }), ...ler(), ...ler(), ...ler(), ...ler({}, 310000), ...ler(), tempo(86400000), tique()]);
r('troca completa e XP', [cfg(), ...ler(), ...ler(), ...chegar(), tempo(10), conta({ xp: 11 }), { op: 'observar', id: 0 }, ...ler(), ...ler({ ranking: [ilha, { ...ilha, slug: 'gruta', xpH: 99 }] }), ...ler({ ranking: [ilha, { ...ilha, slug: 'gruta', xpH: 99 }] })]);
r('troca por farm sem evento', [cfg({ ...troca }), ...ler(semEvento), ...ler(semEvento), ...chegar()]);
r('Outland sem número não troca', [cfg(), ...ler({ ...semEvento, ranking: [{ ...ilha, regiao: 'outland' }] }), ...ler({ ...semEvento, ranking: [{ ...ilha, regiao: 'outland' }] })]);
for (const ms of [14999, 15000, 45000, 45001]) r('segunda leitura ' + ms + ' ms depois', [cfg(), ...ler(), ...ler({}, ms)]);
r('relógio do evento parado', [cfg(), ...ler({ parado: true }), ...ler({ parado: true }), ...ler({ parado: true })]);
r('evento mudou entre leituras', [cfg(), ...ler(), ...ler({ texto: 'Evento! +400% XP' }), ...ler(semEvento), ...ler()]);
r('destino mudou entre leituras', [cfg(), ...ler(), ...ler({ ranking: [{ ...ilha, slug: 'gruta' }] })]);
r('evento no fim', [cfg({ ...troca, restanteMinimoEvento: 0 }), ...ler({ resta: 61 }), ...ler({ resta: 61 }), ...ler({ resta: 95 })]);
r('conexão trocou entre leituras', [cfg(), ...ler(), conta({ connection: 'cx' }), ...ler()]);
const vetos = [{ arena: true }, { tower: true }, { towerPending: true }, { safari: true }, { mystic: true }, { home: true }, { locked: true }, { busy: true }, { inSchedule: false },
  { expanded: true }, { online: false }, { welcomed: false }, { modal: true }, { problem: 'stuck' }, { active: false }, { enabled: false }, { suspended: true }, { place: 'centro' }, { xp: null }, { xp: -1 }, { readAt: 1 }, { frameAt: null },
  { slug: 'outra' }, { document: 'dx' }, { connection: 'cx' }, { wc: 'w9' }, { wc: null, document: null }, { base: 'https://fora.invalid/' }];
for (const v of vetos) {
  const t = JSON.stringify(v);
  r('veto antes ' + t, [cfg(), conta(v), ...ler(), ...ler()]);
  r('veto durante a leitura ' + t, [cfg(), ...ler(), tempo(30000), tique(), conta(v), pag(), ...ler()]);
  for (const n of [1, 2, 3, 4]) r('veto na conferência ' + n + ' ' + t, [cfg(), ...ler(), tempo(30000), tique(), { op: 'sobrepor', em: [{ n, campos: v }] }, pag(), tique()]);
}
for (const n of [1, 2, 3, 4]) r('leitura da conta falha na ' + n + 'ª vez', [cfg(), ...ler(), tempo(30000), { op: 'sobrepor', em: [{ n, falha: true }] }, tique(), pag(), ...ler()]);
r('resposta nula, falha e atraso', [cfg(), ...ler(), tempo(30000), tique(), resp(null), tempo(30000), tique(), { op: 'responder', falha: true }, tempo(30000), tique(), tempo(9999), tique(), tempo(1), tempo(20000), tique(), pag(), ...ler()]);
r('resposta aos 9,999 s ainda vale', [cfg(), ...ler(), tempo(20001), tique(), tempo(9999), pag()]);
r('página recusa o script', [cfg(), pagina({ scriptLanca: true }), tempo(30000), tique(), pagina({ scriptLanca: false }), ...ler()]);
r('interrompido durante a leitura', [cfg(), ...ler(), tempo(30000), tique(), { op: 'interromper', id: 0 }, pag(), ...ler(), ...ler()]);
r('consentimento retirado durante a leitura', [cfg(), ...ler(), tempo(30000), tique(), { op: 'revogar', id: 0 }, pag(), ...ler(), ...ler()]);
r('reconfigurar durante a leitura', [cfg(), ...ler(), tempo(30000), tique(), cfg(), pag(), ...ler(), ...ler()]);
r('retirado com a navegação em curso', [cfg(), ...ler(), ...ler(), { op: 'revogar', id: 0 }, { op: 'observar', id: 0 }, ...chegar()]);
r('disco falha ao configurar', [{ op: 'disco', ok: false }, cfg(), ...ler(), { op: 'disco', ok: true }, cfg(pref), { op: 'disco', ok: false }, cfg(), ...ler()]);
r('disco falha ao reservar a troca', [cfg(), ...ler(), tempo(30000), tique(), { op: 'disco', ok: false }, pag(), ...ler()]);
r('navegação recusada', [cfg(), ...ler(), ...ler(), { op: 'navegou', ok: false }, ...ler()]);
r('loadURL lança', [cfg(), ...ler(), pagina({ navegarLanca: true }), ...ler(), ...ler()]);
r('preferência inválida', [cfg({ ...troca, carencia: 1 }), cfg({ ...troca, extra: 1 }), cfg(null)]);
r('três tentativas na hora', [conta({ attempts: [INICIO - 3, INICIO - 2, INICIO - 1] }), cfg(), ...ler(), ...ler(), ...ler()]);
const comAceitas = aceitas => def({ linhas: [{ pref: troca, intervalo: { versao: 1, aceitas } }] });
r('disco não devolve consentimento; carência vale', [...ler(), cfg(), ...ler(), ...ler()], comAceitas([INICIO]));
r('teto por hora', [cfg(), ...ler(), ...ler()], comAceitas([1, 2, 3].map(n => INICIO - 900000 * n)));
r('teto por dia', [cfg(), ...ler(), ...ler()], comAceitas(Array(12).fill(INICIO - 4000000)));
r('duas contas: só uma navega', [cfg(), cfg(troca, 1), tempo(30000), tique(), tique(1), pag(), pag(), tempo(30000), tique(), tique(1), pag(), pag(), ...chegar(), tempo(30000), tique(1), pag(), tempo(30000), tique(1), pag()], duas);

r('legível mas não confiável não troca', [cfg(), ...ler({ ranking: [ilha, ilha] }), ...ler({ ranking: [ilha, ilha] })]);
r('evento só de farm acabou entre leituras', [cfg(), ...ler({ texto: 'Evento! +90% farm' }), ...ler(semEvento), ...ler(semEvento)]);
r('evento só de farm começou entre leituras', [cfg(), ...ler(semEvento), ...ler({ texto: 'Evento! +90% farm' })]);
for (const [ms, fim] of [[5000, '0:05'], [4000, '0:05'], [6000, '0:05']]) r('evento acaba enquanto a página responde ' + ms, [cfg({ ...troca, restanteMinimoEvento: 0 }), tempo(30000), tique(),
  resp({ evento: { texto: 'Evento! +500% XP', tempo: '0:40' }, ranking: [ilha] }), tempo(30000), tique(), tempo(ms), resp({ evento: { texto: 'Evento! +500% XP', tempo: fim }, ranking: [ilha] })]);
r('navegou, mas não gravou o aceite', [cfg(), ...ler(), { op: 'disco', ok: false, so: 'linhas' }, ...ler(), { op: 'disco', ok: true }, ...ler()]);
r('objetivo mudou na mesma hunt: não credita', [cfg(pref), conta({ slug: 'ilha' }), ...ler(semEvento), ...ler({}, 60000), ...ler({}, 60000), ...ler(semEvento, 60000), ...ler(semEvento, 60000)]);

// Onde a porta recusa: desligar com o disco falhando. O original devolve a preferência antiga e troca de hunt mesmo assim.
const D = [['disco falha ao desligar a troca', def(), [cfg(), ...ler(), { op: 'disco', ok: false }, cfg(pref), { op: 'disco', ok: true }, ...ler()], ['navegar', 'w0', ALVO + 'ilha']]];

function acaso(s) {
  let n = 0, fila = [];
  const ruido = id => s.de([
    () => tempo(s.de([1, 1000, 10000, 20000, 60000, 300000, -2000])), () => tique(id), () => tique(1 - id), () => ({ op: 'interromper', id }), () => ({ op: 'revogar', id }),
    () => cfg(s.de([pref, troca, { ...troca, plano: 'xp' }, { ...troca, carencia: 120 }]), id), () => resp(null), () => ({ op: 'responder', falha: true }), () => pag({ texto: 'Evento! +90% farm' }),
    () => pag({ ranking: [ilha, { ...ilha, slug: 'gruta', xpH: 50 }] }), () => pagina(s.de([{ quadro: 'q' + ++n }, { carregando: true }, { navegarLanca: true }, { url: 'https://fora.invalid/' }]), 'w' + id),
    () => doc('n' + ++n, id), () => ({ op: 'navegou', ok: false }), () => ({ op: 'observar', id }), () => ({ op: 'disco', ok: false }), () => ({ op: 'recarregar', id, wc: 'w' + id }),
    () => conta(s.de([{ locked: true }, { busy: true }, { enabled: false }, { tower: true }, { wc: 'w8', document: 'n' + ++n, connection: 'c' + ++n }, { connection: 'c' + ++n }]), id),
    () => ({ op: 'sobrepor', em: [{ n: 1 + s.ate(5), ...(s.chance(.5) ? { falha: true } : { campos: s.de([{ locked: true }, { document: 'zz' }, { wc: 'w9' }]) }) }] })
  ])();
  const volta = () => {
    const id = s.chance(.7) ? 0 : 1, wc = 'w' + id, x = 10 + ++n, c = 'c' + ++n, o = s.de([{}, {}, semEvento, { texto: 'Evento! +50% XP' }]);
    return [{ op: 'disco', ok: true }, pagina({ url: BASE, carregando: false, navegarLanca: false }, wc), doc('n' + ++n, id),
      conta({ locked: false, busy: false, tower: false, wc, slug: 'rota', xp: x, enabled: false }, id), { op: 'observar', id }, conta({ enabled: true }, id), tempo(s.de([10, 700000, 3700000])),
      cfg({ ...troca, carencia: 120 }, id), tempo(30000), tique(id), pag(o), tempo(s.de([15000, 30000])), tique(id), pag(o),
      pagina({ url: ALVO + 'ilha' }, wc), doc('n' + ++n, id), { op: 'navegou', ok: true }, resp('x'), pagina({ url: BASE }, wc), resp(true),
      tempo(10), conta({ connection: c, slug: 'ilha' }, id), { op: 'observar', id }, tempo(10), conta({ xp: x + 1 }, id), { op: 'observar', id }];
  };
  return (h, i) => {
    if (i >= 60) return null;
    if (!fila.length) fila = volta();
    let p = s.chance(.08) ? ruido(s.chance(.7) ? 0 : 1) : fila.shift();
    if (typeof p === 'function') p = p(h);
    // Marcar e Limpar só respondem verdadeiro ou falso; a resposta de leitura não vai para eles.
    if (p.op === 'responder' && p.valor?.ranking && h.scripts[0]?.leitura === false) p.valor = true;
    return p;
  };
}

const bom = { id: 0, ...troca };
const comandos = [null, [], {}, 5, 'x', pref, { id: 0 }, bom, { ...bom, id: 3 }, { ...bom, id: 4 }, { ...bom, id: -1 }, { ...bom, id: 1.5 }, { ...bom, id: '0' }, { ...bom, sugerirHunt: 1 }, { ...bom, modo: 'auto' }, { ...bom, modo: 'sugerir' },
  { ...bom, plano: 'ouro' }, { ...bom, plano: 'xp' }, { ...bom, limiarXpEvento: '200' }, { ...bom, limiarXpEvento: 10000 }, { ...bom, limiarXpEvento: 10001 }, { ...bom, limiarXpEvento: 1.5 }, { ...bom, restanteMinimoEvento: -1 },
  { ...bom, restanteMinimoEvento: 604800 }, { ...bom, restanteMinimoEvento: 604801 }, { ...bom, carencia: 119 }, { ...bom, carencia: 120 }, { ...bom, carencia: 86400 }, { ...bom, carencia: 86401 }, { ...bom, carencia: null }, { ...bom, slug: 'x' }];
const linha = { pref: troca, intervalo: { versao: 1, aceitas: [3, 1, 'x', -1] }, cotas: { versao: 1, dia: '2026-12-05', acumulado: { farm: 60000, xp: -1 }, ultimaAmostra: 5, ultimoObjetivo: 'xp' } };
const cargas = [null, [], {}, 5, 'abcd', [linha], [null, linha, 5, []], { 1: linha }, [{ pref: { ...troca, carencia: 1 } }], [{ pref, cotas: [], intervalo: 'x' }, linha, linha, linha, linha]];
(async () => {
  const roteiros = [], sorteados = [], divergencias = [];
  for (const [nome, d, passos] of R) roteiros.push(await rodar(nome, d, passos));
  for (const [nome, d, passos, item] of D) divergencias.push(divergencia(await rodar(nome, d, passos), item));
  for (let i = 0; i < 70; i++) sorteados.push(await rodar('sorteio ' + i, duas, acaso(sorteio(5000 + i))));
  gravar('hunt_v2.json', { roteiros, sorteados, divergencias, comandos: comandos.map(v => ({ v, ok: v2.comando(v) })), cargas: cargas.map(v => ({ v, linhas: clonar(v2.carregar(v)) })), padroes: clonar(v2.defaults) });
})();
