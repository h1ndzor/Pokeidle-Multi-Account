const test = require('node:test');
const assert = require('node:assert/strict');
const { createKickWatch, cleanReport } = require('../src/kick-watch');

function setup({ settings = {}, lives = [{ name: 'canal1', viewers: 50 }, { name: 'canal2', viewers: 20 }], linked = 'yuri' } = {}) {
  const t = { now: Date.parse('2026-12-05T23:00:00Z') };
  const alerts = [];
  const opts = { enabled: true, autoSwitch: true, autoReload: true, ...settings };
  const env = { lives };
  const watch = createKickWatch({ now: () => t.now, settings: () => opts, officialLives: () => env.lives, linkedLogin: () => linked,
    alert: (text, notify) => alerts.push([text, notify]) });
  const report = (patch = {}) => watch.report({ v: '1.0.0', slug: 'canal1', live: true, playing: true, hasVideo: true, login: 'Yuri', points: 100, url: 'https://kick.com/canal1', ...patch });
  return { watch, report, alerts, t, opts, env };
}
const min = 60000;

test('relatório limpo: só passa o que tem formato conhecido', () => {
  const r = cleanReport({ slug: 'Canal_1', login: 'Yuri.X', points: 12.5, url: 'https://evil.example/x', live: 'sim', playing: 1, pointsSource: 'a'.repeat(200) });
  assert.equal(r.slug, 'canal_1'); assert.equal(r.login, 'yuri.x'); assert.equal(r.points, null); assert.equal(r.url, '');
  assert.equal(r.live, null); assert.equal(r.playing, false); assert.equal(r.pointsSource.length, 80);
  assert.equal(cleanReport({ slug: '../x', url: 'https://kick.com/canal' }).slug, null);
  assert.equal(cleanReport({ url: 'https://kick.com/canal' }).url, 'https://kick.com/canal');
  assert.throws(() => cleanReport(null)); assert.throws(() => cleanReport([1]));
});

test('tudo certo: conectado, pontos por hora e sem problema', () => {
  const { watch, report, t } = setup();
  for (let k = 0; k <= 6; k++) { report({ points: 100 + k * 10 }); t.now += 5 * min; }
  t.now -= 5 * min;
  const s = watch.state();
  assert.equal(s.connected, true); assert.equal(s.official, true); assert.equal(s.points, 160);
  assert.equal(s.perHour, 120); // 10 pontos a cada 5 min
  assert.equal(s.problem, null);
});

test('pontos que não sobem com a live tocando: avisa uma vez e "voltou" quando sobe', () => {
  const { report, alerts, t } = setup();
  report({ points: 100 });
  for (let k = 0; k < 12; k++) { t.now += min; report({ points: 100 }); }
  assert.deepEqual(alerts, [['📺 Os pontos da Kick não sobem há 12 min em canal1 (a live está tocando).', true]]);
  t.now += min; report({ points: 100 });
  assert.equal(alerts.length, 1, 'não repete');
  t.now += min; report({ points: 110 });
  assert.deepEqual(alerts.at(-1), ['📺 Kick: voltou ao normal.', false]);
});

test('resgate (saldo cai) não conta como pontos parados nem estraga a conta por hora', () => {
  const { watch, report, t } = setup();
  report({ points: 600 });
  t.now += 5 * min; report({ points: 610 });
  t.now += min; report({ points: 110 }); // resgatou 500
  t.now += 4 * min; report({ points: 120 });
  t.now += 5 * min; report({ points: 130 });
  assert.equal(watch.problem(), null);
  assert.equal(watch.state().perHour, 120);
});

test('player parado: avisa em 2 min e manda recarregar em 3 min (se ligado)', () => {
  const { watch, report, alerts, t, opts } = setup();
  report();
  t.now += min; assert.equal(report({ playing: false }).reload, false);
  t.now += 2 * min; report({ playing: false });
  assert.equal(watch.problem().kind, 'stopped');
  assert.deepEqual(alerts.at(-1), ['📺 Player da Kick parado em canal1 há 2 min.', true]);
  t.now += min; const r = report({ playing: false });
  assert.equal(r.reload, true);
  t.now += min; assert.equal(report({ playing: false }).reload, false, 'no máximo uma vez a cada 5 min');
  opts.autoReload = false;
  t.now += 10 * min; assert.equal(report({ playing: false }).reload, false);
});

test('live acabou: troca para a oficial mais vista no ar, no máximo uma vez por minuto', () => {
  const { report, alerts, t, env } = setup();
  report();
  env.lives = [{ name: 'canal2', viewers: 20 }];
  t.now += 30000;
  const r = report({ live: false, playing: false, hasVideo: false });
  assert.equal(r.go, 'canal2');
  assert.match(alerts.at(-1)[0], /A live de canal1 acabou: troquei a aba da Kick para canal2/);
  t.now += 30000; assert.equal(report({ live: false }).go, null, 'espera 1 min entre trocas');
  t.now += 31000; assert.equal(report({ live: false }).go, 'canal2');
});

test('raid depois que a live oficial saiu do ar: volta para uma oficial; navegação da pessoa com a live no ar, não', () => {
  const { report, t, env } = setup();
  report();
  t.now += min;
  assert.equal(report({ slug: 'outro', url: 'https://kick.com/outro' }).go, null, 'canal1 ainda está no ar: foi a pessoa que mudou');
  env.lives = [{ name: 'canal2', viewers: 20 }];
  t.now += min;
  assert.equal(report({ slug: 'raidado', url: 'https://kick.com/raidado' }).go, 'canal2');
});

test('troca desligada, ou nenhuma live oficial no ar: fica onde está', () => {
  const a = setup({ settings: { autoSwitch: false } });
  a.report(); a.t.now += min;
  assert.equal(a.report({ live: false }).go, null);
  const b = setup({ lives: [] });
  b.report(); b.t.now += min;
  assert.equal(b.report({ live: false }).go, null);
  assert.equal(b.watch.problem(), null);
});

test('aba sem notícia há 3 min com live oficial no ar avisa; sem live no ar, não', () => {
  const { watch, report, alerts, t, env } = setup();
  report();
  t.now += 3 * min + 1000; watch.tick();
  assert.equal(watch.problem().kind, 'silent');
  assert.equal(alerts.at(-1)[1], true);
  assert.equal(watch.state().connected, false);
  env.lives = []; watch.tick();
  assert.equal(watch.problem(), null);
});

test('deslogada, ou logada com outra conta da Kick que não a do treinador', () => {
  const a = setup();
  a.report({ login: null });
  assert.equal(a.watch.problem().kind, 'logout');
  const b = setup({ linked: 'yuri' });
  b.report({ login: 'outra' });
  assert.match(b.watch.problem().text, /logada na Kick como outra, mas o treinador está vinculado a yuri/);
});

test('fora de live oficial só aparece na tela (sem notificação)', () => {
  const { watch, report, alerts } = setup();
  report({ slug: 'qualquer', url: 'https://kick.com/qualquer' });
  assert.equal(watch.problem().kind, 'off-live');
  assert.deepEqual(alerts, []);
});

test('vigia desligado: aceita o relatório mas não decide nada', () => {
  const { watch, report, alerts, opts } = setup();
  opts.enabled = false;
  assert.deepEqual(report({ live: false }), { ok: true, go: null, reload: false, enabled: false });
  assert.equal(watch.problem(), null); assert.deepEqual(alerts, []);
});
