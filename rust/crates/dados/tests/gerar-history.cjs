// Gera tests/fixtures/history.json rodando o JS original. Históricos sintéticos.
process.env.TZ = 'UTC';
const h = require('../../../../src/history');
const { sorteio, gravar } = require('./gerar-comum.cjs');

const r = sorteio(777);
const tenta = f => { try { return f(); } catch { return null; } };
const linha = (xp = 120, gold = 60, kills = 12, shinies = 1, ms = 3600000) => [xp, gold, kills, shinies, ms];
const linhas = () => [linha(), linha(), linha(), linha()];
const bom = () => ({ version: 2, days: { '2026-12-11': linhas() }, daily: null, weekly: null });
const chaveAleatoria = () => h.day(new Date(2026, 11, 26 - r.inteiro(0, 80)));
const celula = () => r.um([0, 0, 1, 7, 1234567, 3600000, r.inteiro(0, 1e9), h.MAX_VALUE]);
const linhaAleatoria = () => [r.chance(0.3) ? null : celula(), r.chance(0.3) ? null : celula(), r.inteiro(0, 5000), r.inteiro(0, 3),
  r.um([0, 1, 1000, 45000, 3600000, r.inteiro(0, 86400000), h.MAX_VALUE])];
const historico = () => {
  const days = {};
  for (let i = r.inteiro(0, 25); i > 0; i--) days[chaveAleatoria()] = [linhaAleatoria(), linhaAleatoria(), linhaAleatoria(), linhaAleatoria()];
  return { version: 2, days, daily: r.um([null, chaveAleatoria()]), weekly: r.um([null, chaveAleatoria()]) };
};

const chaves = ['2026-12-11', '2026-02-28', '2026-02-29', '2028-02-29', '2100-02-29', '2000-02-29', '2026-02-30', '2026-13-01',
  '2026-00-10', '2026-01-00', '2026-04-31', '0999-01-01', '1000-01-01', '0099-01-01', '0000-01-01', '9999-12-31', '2026-1-01',
  '2026-01-1', ' 2026-01-01', '2026-01-01\n', '２０２６-01-01', '2026/01/01', '', 'xxxx-xx-xx'];
const invalidos = [null, 1, 'x', [], {}, { ...bom(), extra: true }, { ...bom(), version: 1 }, { ...bom(), version: 3 }, { ...bom(), version: '2' },
  { days: {}, daily: null }, { 'daily,days': 1, weekly: null }, { daily: null, days: {}, 'version,weekly': 1 },
  { ...bom(), daily: '2026-02-30' }, { ...bom(), daily: 0 }, { ...bom(), days: [] }, { ...bom(), days: null },
  { ...bom(), days: { '2026-02-30': linhas() } }, { ...bom(), days: { '2026-12-11': linhas().slice(0, 3) } },
  { ...bom(), days: { '2026-12-11': [...linhas(), linha()] } }, { ...bom(), days: { '2026-12-11': 'x' } }];
for (const ruim of [-1, '120', 1.5, null, h.MAX_VALUE + 1, true, {}]) {
  for (const col of [0, 2, 4]) {
    const v = bom(); v.days['2026-12-11'][3][col] = ruim; invalidos.push(v);
  }
}
const dias = n => Object.fromEntries(Array.from({ length: n }, (_, i) => [h.day(h.move(new Date(2026, 0, 1), i)), linhas()]));
const limites = [{ days: dias(16), daily: null, weekly: null }, { days: dias(17), daily: null, weekly: null },
  { version: 2, days: dias(90), daily: null, weekly: null }, { version: 2, days: dias(91), daily: null, weekly: null },
  { daily: '2026-01-01', weekly: '2026-01-03', days: dias(3) }];
const textos = ['', ' ', '\ufeff', '\ufeff{}', 'x', '{quebrado', 'null', '{"days":{},"daily":null,"weekly":null}',
  '{"weekly":null,"days":{"2026-12-12":[[1e2,null,1.0,-0,5],[null,null,0,0,0],[null,null,0,0,0],[null,null,0,0,0]]},"daily":null,"version":2}',
  '{"version":2,"days":{},"daily":null,"weekly":null,"__proto__":{"polluted":true}}',
  '{"version":2,"days":{},"daily":"x","daily":null,"weekly":null}',
  '{"version":2,"days":{"2026-12-12":"=cmd"},"daily":null,"weekly":null}', '{"version":2,"days":{},"daily":null,"weekly":null}\u00a0'];
// Teto de bytes: o texto válido recebe espaços até perto dos 256 KB (guarda só o tamanho).
const base = JSON.stringify(bom());
const tamanhos = [h.MAX_FILE_BYTES - 1, h.MAX_FILE_BYTES, h.MAX_FILE_BYTES + 1].map(n =>
  [n, tenta(() => (h.parse(base + ' '.repeat(n - base.length)), true)) === true]);

// --- visões e CSV em vários dias, contas e privacidade (dias civis também em fusos com virada à meia-noite) ---
const visoes = [];
const entradas = [h.empty(), bom(), limites[2]];
for (let i = 0; i < 9; i++) entradas.push(historico());
const datas = [[2026, 12, 12], [2026, 12, 13], [2027, 1, 2], [2026, 3, 9], [2026, 11, 1], [2028, 3, 1], [2018, 11, 4]];
for (const [i, entrada] of entradas.entries()) {
  for (let j = 0; j < 2; j++) {
    process.env.TZ = r.um(['UTC', 'America/New_York', 'America/Havana', 'America/Sao_Paulo', 'Asia/Kathmandu']);
    const [a, m, d] = i < 3 ? datas[j] : r.um(datas);
    const agora = new Date(a, m - 1, d, r.inteiro(0, 23), 30);
    const contas = r.um([1, 2, 3, 4, 4, 0, 5, 2.5, undefined]);
    const privacy = r.chance(0.3);
    const opcoes = { now: agora, accountCount: contas, privacy };
    const visao = h.build(entrada, opcoes);
    visoes.push({ entrada, hoje: [a, m, d], contas: contas ?? null, privado: privacy, fuso: process.env.TZ, visao,
      csv: h.csv(entrada, opcoes), periodos: [...visao.daily.slice(-2), ...visao.weekly.slice(-2)].map(p => h.periodText(p)),
      arquivo: h.fileName(agora) });
  }
}
process.env.TZ = 'UTC';

const celulas = [null, '', 'texto', '=1+1', '+2', '-3', '@SUM(1)', '\t=1+1', '\r+2', ' -3', ' \t@SUM(1)', '\n=1', 'a,b', 'a"b', '=1,2',
  'linha\noutra', 'r\rs', 'é', 0, -5, 1.5, 1e21, true, [1, null, 2], {}];
const numeros = [null, 'x', -1, -0, 0, 1, 999, 1000, 9999, 1234567, 0.5, 1.5, 2.5, 0.125, 1.005, 2.675, 1.0049999999999999, 999.995,
  999999.999, 0.001, 0.005, 59999, 60000, 3599999, 3600000, 3660000, 360000000, 1e15, 9007199254740991, 1e21];
for (let i = 0; i < 40; i++) numeros.push(Math.round(r.proximo() * Math.pow(10, r.inteiro(0, 9))) / r.um([1, 10, 100, 1000]));
const metricas = [];
for (const v of numeros) for (const chave of ['xp', 'xpH', 'goldH', 'ms']) metricas.push([v, chave, h.metricText(v, chave)]);

gravar('history', {
  chaves: chaves.map(k => [k, h.validDay(k)]),
  migrar: [...invalidos, ...limites, bom(), historico(), historico()].map(v => [v, tenta(() => h.migrate(v))]),
  textos: textos.map(t => [t, tenta(() => h.parse(t))]),
  tamanhos,
  visoes,
  celulas: celulas.map(v => [v, h.csvCell(v)]),
  metricas,
  semData: h.fileName(new Date(NaN))
});
