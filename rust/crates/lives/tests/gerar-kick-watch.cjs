// Gera fixtures/kick_watch.json rodando src/kick-watch.js com relatórios sintéticos.
'use strict';
const { createKickWatch, cleanReport, NOTIFY_KINDS } = require('../../../../src/kick-watch');
const { sorteio, copia, tentar, gravar } = require('./gerar-comum.cjs');

const MIN = 60000, T0 = Date.parse('2026-12-05T23:00:00Z');
const base = { v: '1.1.0', tab: 'aba001', slug: 'canal1', login: 'Yuri', loggedIn: true, points: 100, url: 'https://kick.com/canal1', live: true, playing: true, hasVideo: true, muted: false, hidden: false, approx: false, pointsSource: 'api', mode: 'gm', daily: 'waiting' };

const brutos = [undefined, null, [], [1], 'x', 5, true, {}, base];
const obj = { toString: 1 };
const variar = {
  tab: ['abcde', 'abcdef', 'a'.repeat(24), 'a'.repeat(25), 'ABCDEF', 'abc-def', 7, null, 'çbcdef'],
  slug: ['Canal_1', 'a', '', 'a'.repeat(40), 'a'.repeat(41), 'a-b', 'a.b', 'á', 'a b', 'a\n', 5, null, ['canal1'], 'İ'],
  login: ['Yuri.X', 'a-b_c.d', '', 'a'.repeat(41), 'yúri', 5, null], loggedIn: [false, 1, null, 'true'],
  points: [0, -0, -1, 12.5, 9007199254740991, 9007199254740992, 1e300, '5', null, true], live: [false, 1, null, 'sim'], playing: [false, 1, null], hasVideo: [false, 1], muted: [true, 0, null], hidden: [true, 1], approx: [true, 'x'],
  url: ['', null, 5, obj, [], ['https://kick.com/a'], ['https://kick.com/a', 'b'], [[['https://kick.com/a']]], [obj], {}, 'http://kick.com/a', 'https://www.kick.com/a', 'https://evilkick.com/', 'https://kick.com.evil/', 'https://KICK.com/A/../b?x#y', 'https://u:p@kick.com:8443/a',
    'https://kick.com/' + 'a'.repeat(300), 'https://kick.com/' + 'é'.repeat(100), ' https://kick.com/a b ', 'kick.com/a', 'https://a.b.kick.com', 'javascript:alert(1)'],
  pointsSource: ['a'.repeat(200), ' x ', '\u0000a\u001fb\n', '\u0085a\ufeff', 'á😀'.repeat(20), null, 5, 1e21, true, [1, [2, null]], {}, obj, [obj], { valueOf: 1 }],
  v: ['1.0.0', '', ' 1.2.3 ', '1234567890123', 0, null, obj], mode: ['página inteira', false, null, obj], daily: ['claimed', 'missing', 'outro', null, ['claimed'], 5]
};
for (const [k, vs] of Object.entries(variar)) {
  const sem = { ...base }; delete sem[k]; brutos.push(sem);
  for (const v of vs) brutos.push({ ...base, [k]: v });
}
brutos.push({ points: 10 }, { login: 'a' }, { points: 10, loggedIn: false }, { v: obj, mode: 5 });

// `newer` não é exportada: aparece em state().outdated.
const versoes = [];
const vs = ['1.0.0', '1.0.1', '1.0', '1', '1.10.0', '1.9.0', '2', '0.0.0', '', '1.0.0.9', '1.0.a', 'x', '1..2', '0x10', '-0x10', '+0b1', '-1', '1e1', ' 1 . 2 ', 'Infinity', '-Infinity', '01.0'];
for (const a of vs) for (const b of vs) {
  const w = createKickWatch({ now: () => T0, settings: () => ({}), officialLives: () => null, scriptVersion: a });
  w.report({ v: b });
  versoes.push({ a, b, saida: w.state().outdated });
}

function roteiro(scriptVersion = '1.1.0') {
  const e = { passos: [], ctx: {} };
  let ctx = { t: T0, ajustes: { enabled: true, autoSwitch: true, autoReload: true, priorityEnabled: false, priority: [], dailyReward: true }, oficiais: ['canal1', 'canal2', 'canal3'], vinculado: 'yuri' };
  let eventos = [], tipos = '';
  const w = createKickWatch({ scriptVersion, now: () => ctx.t, settings: () => ctx.ajustes, linkedLogin: () => ctx.vinculado,
    officialLives: () => ctx.oficiais && ctx.oficiais.map((name, i) => ({ name, viewers: 100 - i })), alert: (t, n) => eventos.push([t, n]), changed: () => eventos.push(['mudou']) });
  e.passo = (op, raw, muda = {}) => {
    const { ajustes, ...resto } = muda;
    ctx = { ...ctx, ...resto, ajustes: { ...ctx.ajustes, ...ajustes } };
    eventos = [];
    // Só o que mudou desde o passo anterior, para a fixture não repetir o ambiente inteiro.
    const p = { op, ctx: Object.fromEntries(Object.entries(copia(ctx)).filter(([k, v]) => JSON.stringify(v) !== e.ctx[k])) };
    e.ctx = Object.fromEntries(Object.entries(copia(ctx)).map(([k, v]) => [k, JSON.stringify(v)]));
    if (op === 'report') Object.assign(p, { raw: copia(raw) }, tentar(() => w.report(raw)));
    else w.tick();
    p.eventos = copia(eventos);
    p.problema = copia(w.problem());
    const estado = copia(w.state()), agora = JSON.stringify(estado.problems.map(x => x.kind));
    if (e.passos.length % 20 === 0 || agora !== tipos) p.estado = estado;
    tipos = agora;
    e.passos.push(p);
    return p;
  };
  e.t = () => ctx.t;
  return Object.assign(e, { scriptVersion });
}
const roteiros = [];
const novo = v => { const e = roteiro(v); roteiros.push({ scriptVersion: e.scriptVersion, passos: e.passos }); return e; };
const abas = ['aba001', 'aba002', 'aba003'];

// Limites de tempo, um ms antes e no ponto, com uma e duas abas.
for (const n of [1, 2]) for (const [campo, limites] of Object.entries({ parado: [2, 3, 8], pontos: [12, 60, 70], silencio: [1.25, 3, 15], sumiu: [15, 30] })) for (const limite of limites) for (const hidden of [false, true]) {
  const e = novo();
  const mandar = (muda, extra = {}) => { for (let i = 0; i < n; i++) e.passo('report', { ...base, tab: abas[i], slug: 'canal' + (i + 1), hidden, ...extra }, i ? {} : muda); };
  const parte = campo === 'parado' ? { playing: false } : campo === 'sumiu' ? { daily: 'missing' } : {};
  mandar({}, parte);
  if (campo === 'silencio') { for (const d of [-1, 0, 1]) e.passo('tick', null, { t: T0 + limite * MIN + d }); mandar({ t: e.t() + 1 }); continue; }
  for (let m = 1; m < limite; m++) mandar({ t: T0 + m * MIN }, { ...parte, ...(campo === 'pontos' && limite > 12 ? { points: 100 + 10 * Math.floor(m / 5) } : {}) });
  for (const d of [-1, 0, 1]) mandar({ t: T0 + limite * MIN + d }, parte);
  mandar({ t: e.t() + 1 }, { points: 500, daily: 'claimed' });
}
// Troca de live: fim, raid, abas iguais, prioridade e nomes estranhos.
for (const ajustes of [{}, { autoSwitch: false }, { priorityEnabled: true, priority: ['canal3'] }, { priorityEnabled: false, priority: ['canal3'] }, { priorityEnabled: true, priority: ['CANAL3'] }, { priorityEnabled: true, priority: 'x' }, { enabled: false }, { dailyReward: false }])
  for (const oficiais of [['canal1', 'canal2', 'canal3'], ['Canal2', 'CANAL3', 'canal1'], ['a b', '', 'ção', 'canal3'], ['canal1'], [], null]) for (const duas of [false, true]) {
    const e = novo();
    e.passo('report', base, { ajustes });
    if (duas) e.passo('report', { ...base, tab: 'aba002' }, { t: e.t() + 1000 });
    e.passo('report', { ...base, live: false, playing: false }, { t: e.t() + 30000, oficiais });
    e.passo('report', { ...base, live: false }, { t: e.t() + 29999 });
    e.passo('report', { ...base, live: false }, { t: e.t() + 31000 });
    e.passo('report', { ...base, slug: 'raidado' }, { t: e.t() + 60000 });
    if (duas) e.passo('report', { ...base, tab: 'aba002', slug: 'canal3' }, { t: e.t() + 1000 });
    e.passo('report', { ...base, slug: null }, { t: e.t() + 60000 });
    e.passo('report', { ...base, slug: null, playing: false }, { t: e.t() + 60000 });
    e.passo('report', { ...base, slug: null, playing: false }, { t: e.t() + 4 * MIN });
    e.passo('tick', null, { ajustes: { enabled: false } });
  }
// Problemas, um a um e somados; script antigo que vira novo; relatório que lança.
{
  const e = novo('1.2.0');
  for (const extra of [{ tab: undefined, v: '1.0.0', loggedIn: undefined }, {}, { loggedIn: false }, { login: 'outro' }, { slug: 'fora' }, { slug: null }, { pointsSource: obj }, { v: obj }]) e.passo('report', { ...base, ...extra }, { t: e.t() + 30000 });
  e.passo('report', { ...base, login: 'outro' }, { vinculado: null }); e.passo('report', { ...base, login: 'outro' }, { vinculado: '' });
  e.passo('report', null); e.passo('report', [1]);
  for (let i = 0; i < 3; i++) e.passo('report', { ...base, tab: abas[i], slug: 'canal' + (i + 1) }, { t: e.t() + 1000 });
  for (let i = 0; i < 3; i++) e.passo('report', { ...base, tab: abas[i], loggedIn: i !== 1, login: i === 2 ? 'outro' : 'yuri' }, { t: e.t() + 1000, vinculado: 'yuri' });
}
// Saldo aproximado parado não vira aviso; o exato, sim.
for (const approx of [true, false]) {
  const e = novo();
  for (let m = 0; m < 14; m++) e.passo('report', { ...base, approx }, { t: T0 + m * MIN });
}
// Simulação de horas de uso com 1 a 4 abas.
for (let semente = 1; semente <= 45; semente++) {
  const r = sorteio(semente), e = novo(r.um(['1.1.0', '1.2.0', '']));
  const uso = [{ slug: 'canal1', points: 100 }, { slug: 'canal2', points: 5000 }, { slug: 'canal3', points: 0 }, { slug: 'canal1', points: 100 }].slice(0, r.inteiro(1, 4)).map((x, i) => ({ ...base, tab: ['aba001', 'aba002', 'aba003', undefined][i], ...x }));
  const ajustes = { autoSwitch: r.chance(0.8), autoReload: r.chance(0.8), priorityEnabled: r.chance(0.5), priority: r.um([['canal3'], ['canal9', 'canal2'], []]) };
  for (let k = 0; k < 60; k++) {
    const a = r.um(uso), muda = { t: e.t() + r.um([1000, 20000, 30000, 30000, MIN, MIN, 2 * MIN, 5 * MIN, r.chance(0.1) ? 16 * MIN : MIN]), ajustes: { ...ajustes, enabled: r.chance(0.97) } };
    if (r.chance(0.12)) muda.oficiais = r.um([['canal1', 'canal2', 'canal3'], ['canal1', 'canal2', 'canal3'], ['canal2', 'canal3', 'canal4'], ['canal3'], [], null]);
    if (r.chance(0.2)) e.passo('tick', null, muda);
    else {
      if (r.chance(0.6)) a.points += r.um([10, 10, 50, -100]);
      if (a.points < 0) a.points = 0;
      if (r.chance(0.15)) a.playing = r.chance(0.5);
      if (r.chance(0.1)) a.live = r.um([true, true, false, null]);
      if (r.chance(0.05)) a.slug = r.um(['canal1', 'canal2', 'canal4', 'raid', null]);
      if (r.chance(0.05)) a.loggedIn = r.chance(0.7);
      if (r.chance(0.05)) a.login = r.um(['Yuri', 'outro']);
      if (r.chance(0.05)) a.hidden = !a.hidden;
      if (r.chance(0.05)) a.daily = r.um(['claimed', 'missing', 'missing', 'waiting', null]);
      const { saida } = e.passo('report', a, muda);
      if (saida?.go && r.chance(0.9)) { a.slug = saida.go; a.live = true; a.playing = true; }
      if (saida?.reload) a.playing = r.chance(0.7);
    }
  }
}
gravar('kick_watch', { notificam: [...NOTIFY_KINDS], brutos: brutos.map(v => ({ v, ...tentar(() => cleanReport(v)) })), versoes, roteiros });
