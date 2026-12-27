'use strict';
// Diferencial aleatório do history (gravação) contra o Rust (crate dados).
// Semente fixa (20261225), PRNG mulberry32 — reproduzível. TZ=UTC: dia civil puro.
process.env.TZ = 'UTC';
const h = require('../../../../src/history');
const { sorteio, gravar } = require('./gerar-comum.cjs');
const r = sorteio(20261225);
const normalizar = v => JSON.parse(JSON.stringify(v === undefined ? null : v));
const tenta = f => { try { return normalizar(f()); } catch { return null; } };

const CHAVE = '2026-12-25';
const diaValido = () => r.inteiro(2018, 2027) + '-' + String(r.inteiro(1, 12)).padStart(2, '0') + '-' + String(r.inteiro(1, 28)).padStart(2, '0');
const CHAVES_MAU = ['2024-02-29', '2023-02-29', '2024-02-30', '2026-13-01', '2026-00-10', '0000-01-01', '9999-12-31',
  '2011-12-30', '2026-1-01', '2026-01-1', '2026/01/01', '2026-01', '20260101', '0099-01-01', '10000-01-01', '0999-01-01',
  '', ' ', '\t2026-01-01', '2026-01-01\n', ' 2026-01-01 ', '２０２６-01-01', '2026-01-01\u00a0', '-2026-01-01', 'XXXX-XX-XX'];
function chaveHostil() {
  let s = r.chance(0.4) ? CHAVE : diaValido();
  for (let i = 0, n = r.inteiro(1, 2); i < n; i++) {
    const op = r.inteiro(0, 5), p = r.inteiro(0, s.length);
    if (op === 0) s = s.slice(0, p) + '0123456789-xxX '[r.inteiro(0, 13)] + s.slice(p);
    else if (op === 1) s = s.slice(0, p) + s.slice(p + 1);
    else if (op === 2) s = r.um(CHAVES_MAU);
    else if (op === 3) s = s + r.um(['', '-01', 'x', ' ', '\n', '\t']);
    else if (op === 4) s = s.toUpperCase();
    else s = s.toLowerCase();
  }
  return s;
}
// Linha SEMPRE válida (0-1 admitem null = "sem dado"): o caminho feliz de gravação e
// agregação precisa de históricos aceitos de verdade. O hostil denso fica no
// bomCorrompido, nos textos mutados e nas células soltas de historico() antigo.
const linha = () => [r.chance(0.3) ? null : r.inteiro(0, 2000000), r.chance(0.3) ? null : r.inteiro(0, 2000000),
  r.inteiro(0, 2000000), r.inteiro(0, 2000000), r.inteiro(60000, 86400000)];
const linhas = () => [linha(), linha(), linha(), linha()];
const bom = () => ({ version: 2, days: { [diaValido()]: linhas() }, daily: null, weekly: null });
function objetoProfundo(depth) {
  if (depth <= 0 || r.proximo() < 0.3) return r.um([null, 1, 'x', true, [], {}]);
  const o = {};
  for (let i = 0, n = r.inteiro(0, 4); i < n; i++)
    o[r.um(['daily', 'days', 'weekly', 'version', 'x', '0', ''])] = objetoProfundo(depth - 1);
  return o;
}
function historico() {
  const days = {};
  for (let i = 0, n = r.inteiro(0, 14); i < n; i++) {
    const k = r.proximo() < 0.85 ? diaValido() : chaveHostil();
    days[k] = r.proximo() < 0.9 ? linhas() : r.um([null, 'x', [], linhas().slice(0, 3), [...linhas(), linha()], ['x', linha(), linha(), linha()]]);
  }
  const v = { days, daily: r.proximo() < 0.7 ? null : r.um([diaValido(), chaveHostil(), 5, true]), weekly: r.proximo() < 0.7 ? null : r.um([diaValido(), chaveHostil(), 'x']) };
  if (r.chance(0.8)) v.version = r.um([2, 2, 2, 1, 3, '2', 0]);
  if (r.chance(0.08)) v[r.um(['extra', 'Daily', ''])] = 1;
  return v;
}
function bomCorrompido() {
  const v = bom(), modo = r.inteiro(0, 9);
  if (modo === 0) v.version = r.um([1, 3, '2', 2.5, null, 2.0]);
  else if (modo === 1) delete v[r.um(['daily', 'days', 'weekly', 'version'])];
  else if (modo === 2) v[r.um(['extra', 'Daily', ''])] = r.um([1, null, 'x']);
  else if (modo === 3) v.daily = r.um(['2026-13-01', 0, 'x', {}, [], true, '2026-01-01']);
  else if (modo === 4) v.weekly = r.um(['2026-01-01', null, 5, '2026-02-30']);
  else if (modo === 5) v.days = r.um([null, [], 'x', 5, {}]);
  else if (modo === 6) { const ks = Object.keys(v.days); if (ks.length) delete v.days[ks[0]]; }
  else if (modo === 7) { const ks = Object.keys(v.days); if (ks.length) v.days[ks[0]] = r.um([null, 'x', [], linhas().slice(0, 3), [...linhas(), linha()], [linha(), linha(), linha(), linha(), linha()]]); }
  else if (modo === 8) { const ks = Object.keys(v.days); if (ks.length) v.days[ks[0]][r.inteiro(0, 3)][r.inteiro(0, 4)] = r.um([-1, 1.5, 'x', h.MAX_VALUE + 1, true, null, {}, [], '']); }
  else { const ks = Object.keys(v.days); if (ks.length) v.days[chaveHostil()] = v.days[ks[0]]; }
  return v;
}
function textoAleatorio() {
  let s = '';
  for (let i = 0, n = r.inteiro(0, 40); i < n; i++) s += r.um('{}[]",:0123456789 eE+-..\\yfnaorsltuw\u00a0\ufeff');
  return s;
}
function textoMutado() {
  const base = JSON.stringify(r.proximo() < 0.6 ? bom() : historico());
  const x = r.proximo();
  if (x < 0.45) { const p = r.inteiro(0, base.length); return base.slice(0, p) + r.um(['1e400', '1e-999', '"x"', '}', ',', ':', 'null', 'true', '1e999', '-0', '01', '2e308', '\\"', '\\', '\u00a0', '"\\ud800"', '1.0']) + base.slice(p); }
  if (x < 0.6) { const p = r.inteiro(0, Math.max(0, base.length - 2)); return base.slice(0, p) + base.slice(p + r.inteiro(1, 3)); }
  if (x < 0.7) return r.um(['', ' ', '\n', '\ufeff', '\ufeff' + base, base + ' ', base + '\n', ' ' + base + '\t']);
  if (x < 0.8) return r.um(['null', '{', '}', '[]', '"x"', '{"days":{}}', '{"version":2}', '{"version":2,"days":{},"daily":null,"weekly":null,"__proto__":{"x":1}}', '{"daily":null,"days":{},"weekly":null}', '{"daily":null,"days":{},"version":1,"weekly":null}', '{"version":2,"days":{"2026-01-01":[[1,2,3,4,5]]},"daily":null,"weekly":null}']);
  return textoAleatorio();
}
const chaves = [];
for (let i = 0; i < 500; i++) { const k = chaveHostil(); chaves.push([k, h.validDay(k)]); }
const migrar = [];
for (let i = 0; i < 800; i++) {
  const x = r.proximo();
  const v = x < 0.55 ? historico() : x < 0.9 ? bomCorrompido() : objetoProfundo(4);
  migrar.push([normalizar(v), tenta(() => h.migrate(v))]);
}
for (const v of [bom(), bom(), historico(), historico()]) migrar.push([normalizar(v), tenta(() => h.migrate(v))]);
const textos = [];
// Textos válidos de verdade (gravação lendo o arquivo de volta), com espaçamento variado.
for (let i = 0; i < 110; i++) {
  const v = normalizar(r.proximo() < 0.5 ? bom() : historico());
  const t = r.proximo() < 0.6 ? JSON.stringify(v, null, r.um(['', '', ' ', '\n', '\t']))
    : r.um(['', ' ', '\n', '\t']) + JSON.stringify(v) + r.um(['', ' ', '\n']);
  textos.push([t, tenta(() => h.parse(t))]);
}
for (let i = 0; i < 400; i++) { const t = textoMutado(); textos.push([t, tenta(() => h.parse(t))]); }
const visoes = [];
// Dias perto de "hoje": a agregação (14 dias, 8 semanas, totais, taxas, CSV, privado)
// roda com dados de verdade na maioria dos casos; o resto fica hostil para a recusa.
const diaAntes = (agora, off) => h.day(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - off));
const historicoValido = agora => {
  const days = {};
  for (let i = 0, n = r.inteiro(3, 20); i < n; i++) days[diaAntes(agora, r.inteiro(0, 85))] = linhas();
  return { version: 2, days, daily: r.chance(0.5) ? null : diaAntes(agora, r.inteiro(0, 13)), weekly: null };
};
for (let i = 0; i < 112; i++) {
  const a = r.inteiro(2024, 2027), m = r.inteiro(1, 12), d = r.inteiro(1, 28);
  const agora = new Date(a, m - 1, d, r.inteiro(0, 23), r.inteiro(0, 59), r.inteiro(0, 59));
  const x = r.proximo();
  const entrada = x < 0.7 ? historicoValido(agora) : x < 0.8 ? bom()
    : x < 0.9 ? historico() : x < 0.95 ? bomCorrompido() : objetoProfundo(3);
  const contas = r.um([1, 2, 3, 4, 4, 2, 3, 1, 0, 5, 2.5, '3', true, null, undefined, 100000000000]);
  const privado = r.chance(0.35);
  const opcoes = { now: agora, accountCount: contas, privacy: privado };
  const visao = tenta(() => h.build(entrada, opcoes));
  const csv = tenta(() => h.csv(entrada, opcoes));
  // Ordem do original: slice(-2) é [penúltimo, último] no daily e no weekly.
  const periodos = visao ? [...visao.daily.slice(-2), ...visao.weekly.slice(-2)].map(p => h.periodText(p)) : null;
  visoes.push({ entrada: normalizar(entrada), hoje: [a, m, d], contas: contas === undefined ? null : contas, privado, visao, csv, periodos, arquivo: h.fileName(agora) });
}
const celulas = [];
const cels = [null, '', 'texto', '=1+1', '+2', '-3', '@SUM(1)', '\t=1+1', '\r+2', ' -3', ' \t@SUM(1)', '\n=1', 'a,b', 'a"b', '=1,2', 'linha\noutra', 'r\rs', 'é', 0, -5, 1.5, 1e21, true, [1, null, 2], {}, ['a', 'b'], ' "" ', "'" + '"', 'x\t\r y'];
for (let i = 0; i < 200; i++) { const v = r.proximo() < 0.6 ? r.um(cels) : (r.proximo() < 0.5 ? textoAleatorio() : r.inteiro(-10, 1e12)); celulas.push([normalizar(v), h.csvCell(v)]); }
const metricas = [];
const chavesMetrica = ['xp', 'xpH', 'gold', 'goldH', 'kills', 'shinies', 'ms'];
for (let i = 0; i < 500; i++) {
  const x = r.proximo();
  const v = x < 0.2 ? null : x < 0.3 ? r.um(['x', '', '7', true, [], {}]) : x < 0.6 ? r.um([0, 1, 999, 0.5, 1.005, 2.675, 999.995, 59999, 3600000, 1e15, 9007199254740991, 1e21, -1, -0]) : r.proximo() * Math.pow(10, r.inteiro(0, 9));
  const chaveMetrica = r.um(chavesMetrica); // mesma chave na entrada e no texto
  const vn = normalizar(v); // o JS vê o mesmo JSON que o Rust vai ler (−0 vira 0)
  metricas.push([vn, chaveMetrica, h.metricText(vn, chaveMetrica)]);
}
gravar('diferencial2_history', { seed: 20261225, chaves, migrar, textos, visoes, celulas, metricas });
