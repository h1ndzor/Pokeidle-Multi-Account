// Gera tests/fixtures/backup.json rodando o JS original. Entradas sintéticas.
// Conferência pesada (não congelada): CASOS=50000 SEMENTE=7 SAIDA=/tmp/x node gerar-backup.cjs
const path = require('node:path');
const { sorteio, gravar } = require('../../registro/tests/gerar-comum.cjs');
const criar = require('./gerar-preferencias.cjs');
const { podarPreferencias } = require('./gerar-export-podar.cjs');
const { exportOf, parseBackup, validatePreferences, mergeInto, gameURL } = require('../../../../src/backup');

const r = sorteio(Number(process.env.SEMENTE || 1224));
const g = criar(r);
const total = Number(process.env.CASOS || 220);
const json = v => JSON.parse(JSON.stringify(v));

const exportar = [];
const misturar = [];
const exporta = (salvo, versao, agora) => {
  const out = exportOf(salvo, { version: versao, now: agora === null ? NaN : agora });
  out.preferencias = podarPreferencias(out.preferencias);
  exportar.push({ salvo, ...(versao === undefined ? {} : { versao }), agora, saida: JSON.stringify(out), bonito: exportar.length < 20 ? JSON.stringify(out, null, 2) : undefined, descartadas: out.descartadas });
};
for (const salvo of [null, 'lixo', 7, [], {}, [1, 2]]) exporta(salvo, '1.0.0', 0);
for (const versao of [undefined, null, 3, 1.5, ['1', null], { a: 1 }, true]) exporta({}, versao, 1796000000000.5);
exporta({}, '', null);
for (let i = 0; i < 12; i++) exporta(g.completas(), '1.4.0-beta.1', 1796000000000 + i);
for (let i = 0; i < total; i++) exporta(g.prefs(r.inteiro(0, 10)), r.um([undefined, '1.4.0']), r.um([0, 1796000000000, null]));

const arquivo = (preferencias, extra = {}) => JSON.stringify({ app: 'pokeidle-multi', formato: 1, versao: '1.4.0', criadoEm: '2026-12-24T12:00:00.000Z', preferencias, ...extra });
const ler = [];
const lido = (texto, estrito) => ler.push({ texto, estrito, saida: JSON.stringify(parseBackup(texto, estrito ? { strict: true } : undefined)) });
const FIXOS = ['', '  \n', '\u00a0', '\ufeff', '\ufeff\ufeff{}', '{', 'backup', 'null', '123', '[1,2]', '"t"', '{}', '{"app":"outro"}', '{"app":"pokeidle-multi"}',
  '{"app":"pokeidle-multi","formato":1}', arquivo({}, { formato: 2 }), arquivo({}, { formato: '1' }), arquivo({}, { formato: 1.0 }), arquivo({}, { mais: 1 }),
  arquivo([]), arquivo('x'), arquivo(null), arquivo(7), '\ufeff' + arquivo({ alerts: false }), ' ' + arquivo({ alerts: false }) + '\n', arquivo({ alerts: false }) + 'x',
  '{"app":"pokeidle-multi","formato":1,"preferencias":{"__proto__":{"a":1},"alerts":false}}',
  '{"app":"pokeidle-multi","formato":1,"preferencias":{"memory":{"constructor":{"a":1}}}}',
  '{"app":"pokeidle-multi","formato":1,"preferencias":{"torreAuto":{"hour":[{"prototype":1},18,18,18]}}}',
  '{"app":"pokeidle-multi","formato":1,"preferencias":{"kick":{"constructor":1}}}',
  '{"app":"pokeidle-multi","formato":1,"preferencias":{"alerts":true,"alerts":false}}',
  '{"app":"pokeidle-multi","formato":1,"preferencias":{"zoom":[1e0,10e-1,0.1e1,1.0000000000000000000000001]}}',
  arquivo({ rail: { collapsed: [[[[[[[1]]]]]]] } }), arquivo({ notify: [[[[[[1]]]]]] }), arquivo({ desconhecida: [[[[[[[[[1]]]]]]]]] })];
for (const t of FIXOS) { lido(t, false); lido(t, true); }
const gigantes = [['x', 200 * 1024], ['x', 300 * 1024], ['é', 140 * 1024], ['👑', 66000]].map(([rep, n]) => {
  const antes = '{"app":"pokeidle-multi","formato":1,"preferencias":{"names":["', depois = '","","",""]}}';
  return { antes, rep, n, depois, saida: JSON.stringify(parseBackup(antes + rep.repeat(n) + depois)).slice(0, 200) };
});
for (let i = 0; i < total; i++) {
  const prefs = g.prefs(r.inteiro(0, 6), r.um([0, 0.15, 0.5]));
  let texto = arquivo(prefs, r.chance(0.03) ? { formato: r.um([0, 2, null]) } : {});
  if (r.chance(0.04)) texto = texto.slice(0, r.inteiro(0, texto.length - 1)).toWellFormed();
  lido(texto, r.chance(0.6));
}
for (let i = 0; i < 6; i++) lido(arquivo(g.completas()), i % 2 === 0);
for (let i = 0; i < total / 2; i++) {
  const prefs = g.validas(r.inteiro(1, 25));
  lido(arquivo(prefs), true);
  exporta(prefs, '1.4.0', 1796000000000);
  misturar.push({ salvo: g.validas(8), preferencias: prefs, saida: null });
}

const validar = [];
const valida = preferencias => validar.push({ preferencias, saida: validatePreferences(preferencias) });
for (const v of [null, 1, 'x', [], {}, { x: 1 }, { alerts: true, remote: {} }]) valida(v);
// Cada chave da lista com valores de tipos diferentes (cobre rótulos e mensagens) e cada item das listas fechadas.
const CHAVES = ['appearance', 'rail', 'focusColumn', 'performanceProfile', 'viewMode', 'accountCount', 'alerts', 'notify', 'names', 'colors', 'zoom', 'muted', 'browsers',
  'lightMode', 'lightPinned', 'economy', 'memory', 'trayMode', 'startWithWindows', 'objectives', 'order', 'autoHunt', 'torreAuto', 'torreSwap', 'passeAuto', 'passeRemind', 'url',
  'schedules', 'kick', 'periodSummary', 'alertRules', 'updateChannel', 'shortcuts', 'autoRecover', 'enabled', 'zoomFull', 'keepAwake', 'accountAlerts', 'quietHours', 'privateAlerts', 'miniReport'];
const amostras = [null, true, false, 0, 3, 4, 1.5, '', 'zz', [], [true, true, true, true], [1, 1, 1, 1], [0, 1, 2, 3], {}, { zz: 1 }, { enabled: true }];
const exaustivo = [];
for (const k of CHAVES) for (const v of amostras) exaustivo.push({ [k]: v });
for (const k of ['quedas', 'lenta', 'shiny', 'p5', 'drop', 'sniper', 'reminders', 'lives', 'liveEnded', 'estoque', 'kick', 'objetivos']) exaustivo.push({ notify: { [k]: true } });
for (const [campo, valores] of Object.entries({ palette: ['gelo', 'brasa', 'nevoa'], density: ['comfortable', 'compact'], text: ['standard', 'large'], motion: ['system', 'on', 'off'] }))
  for (const v of [...valores, 'zz']) exaustivo.push({ appearance: { [campo]: v } });
for (const v of ['Equilibrado', 'Economia', 'Máximo', 'Noite', 'Jogando']) exaustivo.push({ performanceProfile: v });
for (const v of ['default', 'internal', 'chrome', 'edge', 'firefox']) exaustivo.push({ browsers: [v, v, v, v] });
for (const v of [399, 400, 500, 600, 800, 1000, 1001]) exaustivo.push({ memory: { limitMb: v } });
for (const v of [-0.5, 0, 0.5, 1, 2, 3, 4, 6, 8, 12, 24, 48]) exaustivo.push({ memory: { hours: v } });
for (const v of [10, 20, 30, 40, 50, 60, 70, 100]) exaustivo.push({ torreAuto: { alvo: [v, v, v, v] } });
for (const type of ['xpH', 'goldH', 'missing', 'drop', 'zz']) for (const minutes of [4, 5, 10, 15, 30, 60]) exaustivo.push({ alertRules: [{ enabled: true, type, account: 3, limit: 1000000000, minutes }] });
for (const chord of ['Ctrl+Shift+N', 'Ctrl+Shift+T', 'Ctrl+Shift+J', 'Ctrl+Shift+C', 'Ctrl+Shift+V', 'Ctrl+Shift+G', 'Ctrl+Alt+Y', 'Ctrl+K', 'Ctrl+A', 'Ctrl+Alt+Shift+M', 'Ctrl+Shift+Alt+M',
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(x => x.length === 1 ? 'Ctrl+Alt+' + x : x))
  exaustivo.push({ shortcuts: { palette: 'Ctrl+K', grid: chord, columns: 'Ctrl+Alt+C', focus: 'Ctrl+Alt+F', collapse: 'Ctrl+Alt+J', painel: 'Ctrl+Alt+H',
    contas: 'Ctrl+Alt+N', atividade: 'Ctrl+Alt+A', ajustes: 'Ctrl+Alt+T', ultra: 'Ctrl+Alt+U', global: 'Ctrl+Alt+M', enabled: true } });
for (const prefs of exaustivo) { valida(prefs); exporta(prefs, '1.4.0', 0); lido(JSON.stringify({ app: 'pokeidle-multi', formato: 1, preferencias: prefs }), true); }
for (let i = 0; i < total * 3; i++) valida(g.prefs(r.um([1, 1, 1, 2, 4]), r.um([0, 0.1, 0.4])));

for (let i = 0; i < total; i++) {
  const salvo = r.chance(0.05) ? r.um([null, 'x', [], 7]) : g.prefs(r.inteiro(0, 6), 0.2);
  const preferencias = r.chance(0.05) ? r.um([null, 'x', [], 7]) : g.prefs(r.inteiro(0, 6), 0.1);
  const antes = json([salvo, preferencias]);
  misturar.push({ salvo, preferencias, saida: JSON.stringify(mergeInto(salvo, preferencias)) });
  if (JSON.stringify(antes) !== JSON.stringify([salvo, preferencias])) throw Error('mergeInto alterou a entrada');
}
for (const c of misturar) c.saida ??= JSON.stringify(mergeInto(c.salvo, c.preferencias));
for (const atual of [{}, { kick: 'ab' }, { kick: [1] }, { kick: null }, { kick: { token: 'ficticio', priority: ['x1'] } }, { names: 'x' }, { names: ['', '  ', 'C', 7] }]) {
  const preferencias = { kick: { priority: ['aa'] }, names: [null, null, null, null], objectives: { tasks: [null] } };
  misturar.push({ salvo: atual, preferencias, saida: JSON.stringify(mergeInto(atual, preferencias)) });
}

// Endereços: `canonico` = forma que a porta promete tratar igual ao original.
const enderecos = [];
const HOSTS = ['pokeidle.io', 'PokeIdle.IO', 'beta.pokeidle.io', 'a-b.c.pokeidle.io', 'ab--cd.pokeidle.io', '-x.pokeidle.io', '1.2.pokeidle.io', 'pokeidle.io.evil.test',
  'evilpokeidle.io', 'pokeidle.com', 'localhost', '127.0.0.1', 'io'];
for (const esquema of ['https://', 'HTTPS://', 'http://', 'ftp://']) for (const host of HOSTS) for (const resto of ['', '/', ':443', ':443/x', ':80', '/a\\b?c#d', '?q=1', '#f', '/ com espaço/👑', '/%zz', '/\u0000', '/a\tb']) {
  const u = esquema + host + resto;
  enderecos.push({ u, js: gameURL(u), canonico: true });
}
for (const u of [' https://pokeidle.io', 'https://pokeidle.io ', 'https:\\\\pokeidle.io', 'https:pokeidle.io', 'https:///pokeidle.io', 'https://@pokeidle.io', 'https://u@pokeidle.io', 'https://pokeidle%2Eio', 'https://pokeidle.io:0443',
  'https://pokeidle.io:', 'https://pokeidle。io', 'https://ｐokeidle.io', 'https://xn--a.pokeidle.io', 'https://xn--caf-dma.pokeidle.io', 'https://a..pokeidle.io', 'https://.pokeidle.io',
  'https://pokeidle.io.', 'https://poke\tidle.io', 'https://pokeidle.io\\@evil.test', 'https://evil.test\\@pokeidle.io', 'https://evil.test#@pokeidle.io', 'https://evil.test?@pokeidle.io',
  'https://pokeidle.io@evil.test', 'https://pokeidle.io:443@evil.test', 'https://evil.test/https://pokeidle.io', 'https://[::1]', 'https://pokeidle.io:65536', 'https://poke idle.io', 'https://é.pokeidle.io', 'https://a_b.pokeidle.io', '', 'x', null, 1, {}]) {
  enderecos.push({ u, js: gameURL(u), canonico: false });
}
const C = [...'https:/\\.@#?%[]-_ \t\n:0143', 'pokeidle', 'io', '.pokeidle.io', 'pokeidle.io', 'xn--', 'é', '。'];
for (let i = 0; i < total; i++) {
  let u = r.um(['https://', 'https://', 'https:', '']);
  for (let j = r.inteiro(0, 8); j > 0; j--) u += r.um(C);
  enderecos.push({ u, js: gameURL(u), canonico: false });
}
gravar(process.env.SAIDA || path.join(__dirname, 'fixtures'), 'backup', { exportar, ler, gigantes, validar, misturar, enderecos });
