const test = require('node:test');
const assert = require('node:assert/strict');
const { createKickWatch, cleanReport } = require('../src/kick-watch');

function setup({ settings = {}, lives = [{ name: 'canal1', viewers: 50 }, { name: 'canal2', viewers: 20 }, { name: 'canal3', viewers: 10 }], linked = 'yuri', scriptVersion = '1.1.0' } = {}) {
  const t = { now: Date.parse('2026-12-05T23:00:00Z') };
  const alerts = [];
  const opts = { enabled: true, autoSwitch: true, autoReload: true, ...settings };
  const env = { lives };
  const watch = createKickWatch({ now: () => t.now, settings: () => opts, officialLives: () => env.lives, linkedLogin: () => linked,
    alert: (text, notify) => alerts.push([text, notify]), scriptVersion });
  const report = (patch = {}) => watch.report({ v: '1.0.0', slug: 'canal1', live: true, playing: true, hasVideo: true, login: 'Yuri', points: 100, url: 'https://kick.com/canal1', ...patch });
  return { watch, report, alerts, t, opts, env };
}
const min = 60000;

test('relatório limpo: só passa o que tem formato conhecido', () => {
  const r = cleanReport({ slug: 'Canal_1', login: 'Yuri.X', points: 12.5, url: 'https://evil.example/x', live: 'sim', playing: 1, pointsSource: 'a'.repeat(200), tab: '../x' });
  assert.equal(r.slug, 'canal_1'); assert.equal(r.login, 'yuri.x'); assert.equal(r.points, null); assert.equal(r.url, ''); assert.equal(r.tab, 'aba');
  assert.equal(cleanReport({ points: 10 }).loggedIn, true, 'saldo na tela = logada (script 1.0.0)');
  assert.equal(cleanReport({}).loggedIn, null);
  assert.equal(cleanReport({ loggedIn: false, points: 10 }).loggedIn, false);
  assert.equal(r.live, null); assert.equal(r.playing, false); assert.equal(r.pointsSource.length, 80);
  assert.equal(cleanReport({ slug: '../x', url: 'https://kick.com/canal' }).slug, null);
  assert.equal(cleanReport({ url: 'https://kick.com/canal' }).url, 'https://kick.com/canal');
  assert.throws(() => cleanReport(null)); assert.throws(() => cleanReport([1]));
});

test('tudo certo: conectado, pontos por hora e sem problema', () => {
  const { watch, report, t } = setup();
  for (let k = 0; k <= 6; k++) { report({ points: 100 + k * 10 }); t.now += 5 * min; }
  t.now -= 5 * min;
  const s = watch.state(), tab = s.tabs[0];
  assert.equal(s.connected, true); assert.equal(tab.official, true); assert.equal(tab.points, 160);
  assert.equal(tab.perHour, 120); // 10 pontos a cada 5 min
  assert.equal(s.problem, null); assert.equal(s.outdated, true, 'relatório veio da 1.0.0');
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
  assert.equal(watch.state().tabs[0].perHour, 120);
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
  assert.equal(alerts.at(-1)[0].startsWith('📺 A live de canal1'), true, 'uma aba só: sem "Aba 1"');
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
  t.now += 15 * min; watch.tick();
  assert.deepEqual(watch.state().tabs, [], 'aba sem notícia há 15 min some da lista');
  env.lives = []; watch.tick();
  assert.equal(watch.problem(), null);
});

test('deslogada, ou logada com outra conta da Kick que não a do treinador', () => {
  const a = setup();
  a.report({ login: null, loggedIn: false });
  assert.equal(a.watch.problem().kind, 'logout');
  const unknown = setup();
  unknown.report({ login: null, points: null, loggedIn: null });
  assert.equal(unknown.watch.problem(), null, 'sem saber se está logada, não avisa');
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

const tab = (id, patch = {}) => ({ tab: id, ...patch });

test('duas abas (a Kick dá pontos em 2 lives): cada uma vigiada, e a troca não repete a live da outra aba', () => {
  const { watch, report, alerts, t } = setup();
  report(tab('abaum1', { slug: 'canal1' }));
  report(tab('abadois2', { slug: 'canal2', url: 'https://kick.com/canal2', points: 50 }));
  assert.equal(watch.state().tabs.length, 2);
  t.now += min;
  const r = report(tab('abaum1', { slug: 'canal1', live: false }));
  assert.equal(r.go, 'canal3', 'canal2 já está na outra aba');
  assert.match(alerts.at(-1)[0], /^📺 Aba 1: a live de canal1 acabou: troquei a aba da Kick para canal3/);
});

test('duas abas na mesma live: a mais nova vai para outra live oficial', () => {
  const { watch, report, alerts, t } = setup();
  report(tab('abaum1', { slug: 'canal1' }));
  t.now += 1000;
  const r = report(tab('abadois2', { slug: 'canal1' }));
  assert.equal(r.go, 'canal2');
  assert.match(alerts.at(-1)[0], /Duas abas estavam em canal1: troquei uma para canal2/);
  const off = setup({ settings: { autoSwitch: false } });
  off.report(tab('abaum1', { slug: 'canal1' })); off.t.now += 1000; off.report(tab('abadois2', { slug: 'canal1' }));
  assert.match(off.watch.state().problems[0].text, /^Aba 2: Duas abas na mesma live \(canal1\)/);
  void watch;
});

test('três abas em lives oficiais: avisa do limite de 2 da Kick (só na tela)', () => {
  const { watch, report, alerts } = setup({ settings: { autoSwitch: false } });
  report(tab('abaum1', { slug: 'canal1' }));
  report(tab('abadois2', { slug: 'canal2' }));
  report(tab('abatres3', { slug: 'canal3' }));
  assert.equal(watch.state().problems.at(-1).kind, 'too-many');
  assert.deepEqual(alerts, []);
});

test('aviso de uma aba diz qual é quando há duas', () => {
  const { report, alerts, t } = setup();
  report(tab('abaum1', { slug: 'canal1' }));
  report(tab('abadois2', { slug: 'canal2' }));
  t.now += min; report(tab('abadois2', { slug: 'canal2', playing: false }));
  t.now += 2 * min; report(tab('abadois2', { slug: 'canal2', playing: false })); report(tab('abaum1', { slug: 'canal1', points: 110 }));
  assert.ok(alerts.some(([text, notify]) => notify && text === '📺 Aba 2: Player da Kick parado em canal2 há 2 min.'));
});

test('script novo substitui a entrada do 1.0.0 e não troca a live por engano', () => {
  const { watch, report, alerts, t } = setup();
  report({ slug: 'canal1' }); // 1.0.0: sem nome de aba
  t.now += 20000;
  const r = report(tab('abanova1', { slug: 'canal1', v: '1.1.0' })); // a mesma aba depois do F5
  assert.equal(r.go, null);
  assert.deepEqual(watch.state().tabs.map(x => x.id), ['abanova1']);
  assert.deepEqual(alerts, []);
});

test('aba fechada há pouco na mesma live não faz a aba nova trocar de live', () => {
  const { report, t } = setup();
  report(tab('abaum1', { slug: 'canal1' }));
  t.now += 2 * min; // a aba 1 foi fechada (não manda mais nada)
  assert.equal(report(tab('abadois2', { slug: 'canal1' })).go, null);
});

test('player parado em aba de fundo explica o bloqueio do Firefox', () => {
  const { watch, report, t } = setup();
  report({ playing: false, hidden: true });
  t.now += 2 * min; report({ playing: false, hidden: true });
  assert.match(watch.problem().text, /segundo plano: o Firefox só dá play depois que você abre a aba uma vez/);
});

test('o app nunca manda o script clicar no Daily, mesmo com a opção ligada', () => {
  const { report, t, opts } = setup({ settings: { dailyReward: true } });
  assert.equal(report({ tab: 'abaum1' }).daily, false);
  t.now += 1000;
  assert.equal(report({ tab: 'abadois2', slug: 'canal2' }).daily, false, 'a segunda aba não');
  assert.equal(report({ tab: 'abaum1' }).daily, false);
  opts.dailyReward = false;
  assert.equal(report({ tab: 'abaum1' }).daily, false);
});

test('Daily Reward: pego vira aviso (sem notificação); não achar avisa uma vez depois de 30 min', () => {
  const { watch, report, alerts, t } = setup({ settings: { dailyReward: true } });
  report({ tab: 'abaum1', daily: 'waiting' });
  assert.equal(watch.state().daily.status, 'waiting');
  report({ tab: 'abaum1', daily: 'claimed' });
  assert.deepEqual(alerts.at(-1), ['📺 🎁 Daily Reward da Kick pego.', false]);
  assert.equal(watch.state().daily.claimedAt, t.now);
  const missing = () => alerts.filter(([text]) => /Não achei o Daily Reward/.test(text)).length;
  report({ tab: 'abaum1', daily: 'missing' });
  t.now += 20 * min; report({ tab: 'abaum1', daily: 'missing' });
  assert.equal(missing(), 0, 'ainda não');
  t.now += 11 * min; report({ tab: 'abaum1', daily: 'missing' });
  t.now += 10 * min; report({ tab: 'abaum1', daily: 'missing' });
  assert.equal(missing(), 1, 'avisa uma vez só');
  assert.equal(cleanReport({ daily: 'hack' }).daily, null);
});

test('aba que volta a um canal depois de horas não acusa "pontos parados" na chegada', () => {
  const { watch, report, alerts, t } = setup();
  report({ points: 200 });
  t.now += 30 * min; report({ points: 260 });
  t.now += min; report({ slug: 'canal2', points: 50, url: 'https://kick.com/canal2' }); // a aba foi para outro canal
  t.now += 12 * 60 * min; report({ points: 180 }); // 12 h depois volta (com um resgate no meio: saldo menor)
  assert.equal(watch.problem(), null);
  assert.ok(!alerts.some(([text]) => /não sobem/.test(text)));
  t.now += 13 * min; report({ points: 180 });
  assert.equal(watch.problem().kind, 'no-points', 'parado de verdade depois que chegou ainda avisa');
});

test('aba de fundo travada não entra em ciclo de recarga', () => {
  const { report, t } = setup();
  report({ hidden: true });
  t.now += min; report({ playing: false, hidden: true });
  t.now += 4 * min; assert.equal(report({ playing: false, hidden: true }).reload, false);
  t.now += 10 * min; assert.equal(report({ playing: false, hidden: true }).reload, false);
});

test('prioridade é opt-in: só true ativa a lista e não liga a troca por conta própria', () => {
  const priority = ['canal3'];
  for (const priorityEnabled of [undefined, false, 1, 'true']) {
    const { report } = setup({ settings: { priority, priorityEnabled } });
    assert.equal(report({ live: false }).go, 'canal2');
  }
  const { report } = setup({ settings: { priority, priorityEnabled: true, autoSwitch: false } });
  assert.equal(report({ live: false }).go, null);
});

test('na troca, ignora canal atual e offline e segue a ordem manual, não a audiência', () => {
  const { report } = setup({ settings: { priorityEnabled: true, priority: ['canal1', 'offline', 'canal3', 'canal2'] } });
  assert.equal(report().go, null, 'não interrompe a live atual');
  assert.equal(report({ live: false }).go, 'canal3');
});

test('sem prioridade disponível, volta à mais vista elegível; sem oficiais não navega', () => {
  for (const priority of [[], ['offline'], ['https://kick.com/canal3', 'canal3']]) {
    const { report } = setup({ settings: { priorityEnabled: true, priority } });
    assert.equal(report({ live: false }).go, 'canal2');
  }
  const { report } = setup({ settings: { priorityEnabled: true, priority: ['canal3'] }, lives: [] });
  assert.equal(report({ live: false }).go, null);
});

test('prioridade pula canal em outra aba antes de recorrer à maior audiência', () => {
  const { report } = setup({ settings: { priorityEnabled: true, priority: ['canal2', 'canal3'] } });
  report({ tab: 'aaaaaa', slug: 'canal2' });
  assert.equal(report({ tab: 'bbbbbb', slug: 'fim', live: false }).go, 'canal3');
});

test('destino vem de um nome oficial válido, não de um valor convertido em texto', () => {
  const { report } = setup({ settings: { priorityEnabled: true, priority: ['123', 'canal3'] },
    lives: [{ name: 123 }, { name: 'canal2' }, { name: 'Canal3' }] });
  assert.equal(report({ live: false }).go, 'Canal3');
});
