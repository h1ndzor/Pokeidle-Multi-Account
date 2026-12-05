const test = require('node:test');
const assert = require('node:assert/strict');
const { createTorreAuto, pickTarget, pageTorreCheck, pageTorreEnter, pageGoCenter, pageDismissTorreRewards, HEAL, STRIP_HUNT_PARAM } = require('../src/torre-auto');

const at = iso => Date.parse(iso);
// 19:00 em Brasília = 22:00 UTC: dentro da janela (depois das 18:05, antes das 17:30 do dia seguinte).
const EVENING = at('2026-12-05T22:00:00Z');

function fakeGame({ place = 'hunt', hunt = 'rota-1' } = {}) {
  const g = { where: place, slug: hunt, torre: null };
  return {
    g,
    api: {
      place: () => (g.torre ? 'torre' : g.where),
      hunt: () => g.slug,
      inCenter: () => g.where === 'centro' && !g.torre,
      tower: () => g.torre
    }
  };
}

function setup({ games, settings = {}, check = () => ({ status: 'livre', affordable: [10, 20, 30], tokens: 3 }), enterOk = true, zoomed = null, clock = EVENING } = {}) {
  const log = [], reports = [], history = [], reminders = [], reloads = [];
  const doneDays = {};
  const t = { now: clock };
  const auto = createTorreAuto({
    accounts: () => Object.keys(games).map(id => ({ id: Number(id) })),
    settings: id => ({ enabled: false, alvo: 30, ...settings[id] }),
    done: { get: id => doneDays[id], set: (id, day) => { doneDays[id] = day; } },
    zoomed: () => zoomed,
    run: async (id, code) => {
      const game = games[id].g;
      if (code.includes('pageTorreCheck')) { log.push([id, 'check']); return check(id); }
      if (code.includes('pageGoCenter')) { log.push([id, 'centro']); game.where = 'centro'; return { ok: true }; }
      if (code === HEAL) { log.push([id, 'curar']); return true; }
      if (code.includes('pageTorreEnter')) { const alvo = Number(code.match(/\((\d+)\)$/)[1]); log.push([id, `entrar ${alvo}`]); if (enterOk) game.torre = { andar: 1, alvo }; return enterOk ? { ok: true } : { ok: false, step: 'confirmação' }; }
      if (code === STRIP_HUNT_PARAM) { log.push([id, 'limpar url']); return true; }
      if (code.includes('pageDismissTorreRewards')) { log.push([id, 'fechar recompensas']); return { closed: 2, drops: game.drops ?? [] }; }
      throw new Error('script inesperado');
    },
    reloadToHunt: (id, slug) => { reloads.push([id, slug]); },
    report: (id, text) => reports.push([id, text]),
    history: (id, text) => history.push([id, text]),
    remind: (ids, text) => reminders.push([ids, text]),
    now: () => t.now,
    sleep: async ms => { t.now += ms; }
  });
  for (const [id, game] of Object.entries(games)) auto.observe(Number(id), game.api);
  return { auto, log, reports, history, reminders, reloads, doneDays, t };
}

test('escolhe o maior andar pago sem passar do escolhido', () => {
  assert.equal(pickTarget(30, [10, 20, 30, 40]), 30);
  assert.equal(pickTarget(50, [10, 20]), 20);
  assert.equal(pickTarget(100, [10, 20, 30, 40, 50, 60, 100]), 100);
  assert.equal(pickTarget(10, []), null);
});

test('entra sozinha a partir da hunt: Centro, cura, andar, e volta para a hunt no fim', async () => {
  const games = { 0: fakeGame({ place: 'hunt', hunt: 'floresta' }) };
  const { auto, log, reports, reloads, doneDays, history, t } = setup({ games, settings: { 0: { enabled: true, alvo: 30 } } });
  await auto.tick();
  assert.deepEqual(log, [[0, 'check'], [0, 'centro'], [0, 'curar'], [0, 'entrar 30']]);
  assert.equal(doneDays[0], '2026-12-05');
  assert.equal(auto.status(0), 'na Torre (alvo: andar 30)');
  assert.equal(auto.busy(0), true);
  assert.deepEqual(reports, [[0, '🗼 Entrou na Torre sozinha (até o andar 30)']]);
  games[0].g.torre = { andar: 17, alvo: 30 };
  await auto.tick();
  // A subida acabou (derrota no 18): a conta está no Centro.
  games[0].g.torre = null; games[0].g.where = 'centro'; games[0].g.drops = ['Fragmento de Z-Move'];
  await auto.tick();
  assert.deepEqual(log.slice(4), [[0, 'fechar recompensas'], [0, 'curar']]);
  assert.deepEqual(reloads, [[0, 'floresta']]);
  assert.equal(auto.returning(0), true);
  assert.deepEqual(history.at(-1), [0, '🗼 Torre feita até o andar 17; voltando para a hunt. Drops: Fragmento de Z-Move.']);
  games[0].g.where = 'hunt';
  t.now += 30000;
  await auto.tick();
  assert.deepEqual(log.slice(6), [[0, 'limpar url']]);
  assert.equal(auto.status(0), 'Torre de hoje feita (andar 17)');
  assert.equal(auto.busy(0), false);
  // Mesmo dia da Torre: não entra de novo.
  t.now += 60 * 60000;
  await auto.tick();
  assert.equal(log.length, 7);
});

test('subida até o alvo que termina já na hunt: só fecha as recompensas e anota', async () => {
  const games = { 0: fakeGame({ hunt: 'vulcao' }) };
  const { auto, log, reloads, history } = setup({ games, settings: { 0: { enabled: true, alvo: 10 } } });
  await auto.tick();
  games[0].g.torre = { andar: 10, alvo: 10 };
  await auto.tick();
  games[0].g.torre = null; games[0].g.where = 'hunt';
  await auto.tick();
  assert.deepEqual(log.slice(4), [[0, 'fechar recompensas']]);
  assert.deepEqual(reloads, []);
  assert.equal(auto.status(0), 'Torre de hoje feita (andar 10)');
  assert.deepEqual(history.at(-1), [0, '🗼 Torre feita até o andar 10.']);
});

test('não mexe em conta desligada, ampliada, ocupada, fora da janela ou com a entrada já usada', async () => {
  const games = { 0: fakeGame(), 1: fakeGame(), 2: fakeGame({ place: 'arena' }), 3: fakeGame() };
  const { auto, log } = setup({ games, zoomed: 1, settings: { 1: { enabled: true }, 2: { enabled: true }, 3: { enabled: true } }, check: () => ({ status: 'usada', affordable: [], tokens: 0 }) });
  await auto.tick();
  assert.deepEqual(log, [[3, 'check']]); // 0 desligada, 1 ampliada, 2 na arena (só espera)
  assert.equal(auto.status(2), 'esperando: a conta está na arena do Boss');
  assert.equal(auto.status(3), 'entrada de hoje já usada');
  await auto.tick();
  assert.equal(log.length, 1);
  // 17:45 em Brasília: perto da renovação, não começa (só confere para o lembrete das 16h).
  const late = setup({ games: { 0: fakeGame() }, settings: { 0: { enabled: true } }, clock: at('2026-12-05T20:45:00Z') });
  await late.auto.tick();
  assert.deepEqual(late.log, [[0, 'check']]);
  assert.equal(late.reminders.length, 1);
});

test('janela do jogo aberta ou sem tokens: tenta de novo mais tarde', async () => {
  let reply = { status: 'ocupada', modal: 'mercado' };
  const games = { 0: fakeGame() };
  const { auto, log, t } = setup({ games, settings: { 0: { enabled: true, alvo: 50 } }, check: () => reply });
  await auto.tick();
  assert.equal(auto.status(0), 'janela do jogo aberta: tenta de novo em 10 min');
  t.now += 5 * 60000; await auto.tick();
  assert.equal(log.length, 1);
  reply = { status: 'livre', affordable: [], tokens: 0 };
  t.now += 5 * 60000; await auto.tick();
  assert.equal(log.length, 2);
  assert.equal(auto.status(0), 'sem Boss Tokens para entrar (tem 0)');
  t.now += 30 * 60000; await auto.tick();
  assert.equal(log.length, 2);
  reply = { status: 'livre', affordable: [10, 20], tokens: 2 };
  t.now += 30 * 60000; await auto.tick();
  assert.deepEqual(log.slice(2), [[0, 'check'], [0, 'centro'], [0, 'curar'], [0, 'entrar 20']]);
});

test('se não entrar, volta para a hunt de antes', async () => {
  const games = { 0: fakeGame({ hunt: 'praia' }) };
  const { auto, reloads } = setup({ games, settings: { 0: { enabled: true } }, enterOk: false });
  await auto.tick();
  assert.deepEqual(reloads, [[0, 'praia']]);
  assert.match(auto.status(0), /não entrou na Torre \(confirmação\)/);
  assert.equal(auto.returning(0), true);
});

test('subida feita na mão conta como feita e não vira entrada automática', async () => {
  const games = { 0: fakeGame() };
  const { auto, log, doneDays, reloads } = setup({ games, settings: { 0: { enabled: true } } });
  games[0].g.torre = { andar: 4, alvo: 10 };
  await auto.tick();
  assert.equal(doneDays[0], '2026-12-05');
  assert.equal(auto.status(0), 'na Torre (andar 4)');
  games[0].g.torre = null; games[0].g.where = 'centro';
  await auto.tick();
  assert.equal(auto.status(0), 'Torre de hoje feita (andar 4)');
  assert.deepEqual(log, []);
  assert.deepEqual(reloads, []);
});

test('lembra às 16h das contas sem a Torre de hoje, conferindo as que dá', async () => {
  const games = { 0: fakeGame(), 1: fakeGame(), 2: fakeGame(), 3: fakeGame() };
  const replies = { 0: { status: 'livre', affordable: [10], tokens: 1 }, 2: { status: 'usada' }, 3: { status: 'livre', affordable: [], tokens: 0 } };
  const { auto, log, reminders, t } = setup({ games, zoomed: 1, check: id => replies[id], clock: at('2026-12-06T18:59:00Z') }); // 15:59
  await auto.tick();
  assert.deepEqual(reminders, []);
  t.now += 60000; // 16:00
  await auto.tick();
  assert.deepEqual(log, [[0, 'check'], [2, 'check'], [3, 'check']]);
  assert.deepEqual(reminders, [[[0, 1], '🗼 Torre de hoje ainda não feita (renova às 18:00)']]);
  t.now += 60 * 60000;
  await auto.tick();
  assert.equal(reminders.length, 1);
});

test('entrada no horário escolhido da conta (ex.: 16h, já que a Torre vira às 18h)', async () => {
  const games = { 0: fakeGame({ hunt: 'mata' }), 1: fakeGame() };
  const { auto, log, t } = setup({ games, settings: { 0: { enabled: true, alvo: 30, hour: 16 }, 1: { enabled: true, alvo: 10, hour: 21 } } }); // 19:00
  await auto.tick();
  assert.deepEqual(log, []);
  assert.equal(auto.status(0), 'ligada: entra às 16h');
  assert.equal(auto.status(1), 'ligada: entra às 21h');
  t.now = at('2026-12-06T00:00:00Z'); // 21:00
  await auto.tick();
  assert.deepEqual(log, [[1, 'check'], [1, 'centro'], [1, 'curar'], [1, 'entrar 10']]);
  t.now = at('2026-12-06T18:59:00Z'); // 15:59 do dia seguinte: ainda não
  await auto.tick();
  assert.equal(log.length, 4);
  t.now += 60000; // 16:00
  await auto.tick();
  assert.deepEqual(log.slice(4), [[0, 'check'], [0, 'centro'], [0, 'curar'], [0, 'entrar 30']]);
});

test('horário 17h: só entre 17h e 17h30; 18h é logo depois da renovação', async () => {
  const games = { 0: fakeGame() };
  const late = setup({ games, settings: { 0: { enabled: true, hour: 17 } }, clock: at('2026-12-06T20:20:00Z') }); // 17:20
  await late.auto.tick();
  assert.deepEqual(late.log.slice(0, 1), [[0, 'check']]);
  const tooLate = setup({ games: { 0: fakeGame() }, settings: { 0: { enabled: true, hour: 17, remind: false } }, clock: at('2026-12-06T20:40:00Z') }); // 17:40
  await tooLate.auto.tick();
  assert.deepEqual(tooLate.log, []);
  const early = setup({ games: { 0: fakeGame() }, settings: { 0: { enabled: true, hour: 18 } }, clock: at('2026-12-06T21:03:00Z') }); // 18:03
  await early.auto.tick();
  assert.deepEqual(early.log, []);
  early.t.now += 2 * 60000; // 18:05
  await early.auto.tick();
  assert.deepEqual(early.log[0], [0, 'check']);
});

test('lembrete por conta: liga/desliga e horário de cada uma; com entrada automática, espera ela tentar', async () => {
  const games = { 0: fakeGame(), 1: fakeGame(), 2: fakeGame({ place: 'arena' }) };
  const settings = { 0: { remind: false }, 1: { remindHour: 20 }, 2: { enabled: true, hour: 16, remindHour: 16 } };
  const { auto, reminders, t } = setup({ games, settings, check: () => ({ status: 'livre', affordable: [10], tokens: 1 }), clock: at('2026-12-05T22:59:00Z') }); // 19:59
  await auto.tick();
  assert.deepEqual(reminders, []);
  t.now += 60000; // 20:00
  await auto.tick();
  assert.deepEqual(reminders, [[[1], '🗼 Torre de hoje ainda não feita (renova às 18:00)']]);
  t.now = at('2026-12-06T19:10:00Z'); // 16:10: a entrada automática da conta 2 ainda pode dar certo
  await auto.tick();
  assert.equal(reminders.length, 1);
  assert.equal(auto.status(2), 'esperando: a conta está na arena do Boss');
  t.now = at('2026-12-06T19:15:00Z'); // 16:15: não entrou (ficou na arena)
  await auto.tick();
  assert.deepEqual(reminders.at(-1), [[2], '🗼 Torre de hoje ainda não feita (renova às 18:00)']);
  t.now += 30 * 60000;
  await auto.tick();
  assert.equal(reminders.length, 2);
});

test('o estado "feita" de ontem não aparece no dia seguinte', async () => {
  const games = { 0: fakeGame() };
  const { auto, t } = setup({ games });
  games[0].g.torre = { andar: 9, alvo: 10 };
  await auto.tick();
  games[0].g.torre = null;
  await auto.tick();
  assert.equal(auto.status(0), 'Torre de hoje feita (andar 9)');
  t.now += 24 * 3600000; // 19:00 do dia seguinte
  assert.equal(auto.status(0), '');
});

// ---- Scripts da página, contra uma imitação mínima da janela da Torre do jogo ----

function fakeTorrePage({ estado = 'livre', tokens = 3, otherModal = null, confirmTitle = 'Entrar na Torre?' } = {}) {
  const page = { modal: otherModal, alvo: 10, confirm: false, entered: null, closed: 0, estado };
  const classes = list => ({ contains: c => list().includes(c) });
  const costOf = a => (a === 100 ? 10 : a / 10);
  const targets = [10, 20, 30, 40, 50, 60, 100].map(a => ({ dataset: { trrAlvo: String(a) }, classList: classes(() => [...(a === page.alvo ? ['on'] : []), ...(costOf(a) > tokens ? ['sem'] : [])]), click: () => { page.alvo = a; } }));
  const enterButton = { get disabled() { return page.estado !== 'livre' || costOf(page.alvo) > tokens; }, click: () => { page.confirm = true; } };
  const doc = {
    querySelector(s) {
      if (s === 'button[data-modal="torre"]') return { classList: classes(() => []), click: () => { page.modal = 'torre'; } };
      if (s === '#app') return { classList: classes(() => []) };
      if (s === '#modal') return { classList: classes(() => (page.modal ? [] : ['hidden'])) };
      if (s === '#modal .modal-caixa') return { dataset: { modal: page.modal } };
      if (s === '#modal-fechar') return { click: () => { page.modal = null; page.closed++; } };
      if (page.modal === 'torre') {
        if (s === '#trr-janela .trr-j-estado') return { classList: classes(() => [page.estado]) };
        if (s === '#trr-janela .trr-j-estado.livre') return page.estado === 'livre' ? {} : null;
        if (s === '#trr-janela .trr-j-entrada .trr-j-topo em') return { textContent: `Você tem ${tokens}` };
        const m = s.match(/^#trr-janela \[data-trr-alvo="(\d+)"\]$/);
        if (m) return targets.find(b => b.dataset.trrAlvo === m[1]) ?? null;
        if (s === '#trr-entrar') return enterButton;
      }
      if (s === '#confirmar') return { classList: classes(() => (page.confirm ? [] : ['hidden'])) };
      if (s === '#confirmar-titulo') return { textContent: confirmTitle };
      if (s === '#confirmar-sim') return { disabled: false, click: () => { page.confirm = false; page.entered = page.alvo; } };
      return null;
    },
    querySelectorAll(s) { return s === '#trr-janela [data-trr-alvo]' && page.modal === 'torre' ? targets : []; }
  };
  return { page, doc };
}

async function inPage(doc, fn, ...args) {
  const previous = global.document;
  global.document = doc;
  try { return await fn(...args); } finally { global.document = previous; }
}

test('confere a Torre pela janela do jogo e fecha', async () => {
  const { page, doc } = fakeTorrePage({ tokens: 3 });
  assert.deepEqual(await inPage(doc, pageTorreCheck), { status: 'livre', affordable: [10, 20, 30], tokens: 3 });
  assert.equal(page.modal, null);
  const used = fakeTorrePage({ estado: 'usada' });
  assert.equal((await inPage(used.doc, pageTorreCheck)).status, 'usada');
  const busy = fakeTorrePage({ otherModal: 'mercado' });
  assert.deepEqual(await inPage(busy.doc, pageTorreCheck), { status: 'ocupada', modal: 'mercado' });
  assert.equal(busy.page.modal, 'mercado');
});

test('entra escolhendo o andar e confirmando só a caixa da Torre', async () => {
  const { page, doc } = fakeTorrePage({ tokens: 3 });
  assert.deepEqual(await inPage(doc, pageTorreEnter, 30), { ok: true });
  assert.equal(page.entered, 30);
  assert.equal(page.modal, null);
  const poor = fakeTorrePage({ tokens: 1 });
  assert.deepEqual(await inPage(poor.doc, pageTorreEnter, 30), { ok: false, step: 'botão Entrar' });
  assert.equal(poor.page.entered, null);
  const other = fakeTorrePage({ confirmTitle: 'Vender tudo?' });
  assert.deepEqual(await inPage(other.doc, pageTorreEnter, 10), { ok: false, step: 'confirmação' });
  assert.equal(other.page.entered, null);
  const used = fakeTorrePage({ estado: 'usada' });
  assert.deepEqual(await inPage(used.doc, pageTorreEnter, 10), { ok: false, step: 'entrada de hoje não está livre' });
});

test('vai ao Centro pelo botão do jogo, esperando o tempo de combate', async () => {
  let disabledUntil = Date.now() + 400, clicked = 0;
  const button = { classList: { contains: () => false }, get disabled() { return Date.now() < disabledUntil; }, click: () => { clicked++; } };
  const doc = { querySelector: s => (s === '#ir-centro' ? button : s === '#eco-ir-centro' ? { classList: { contains: c => c === 'hidden' } } : null) };
  assert.deepEqual(await inPage(doc, pageGoCenter), { ok: true });
  assert.equal(clicked, 1);
});

test('fecha os drops de cada chefe e o resumo do fim da Torre, anotando o que caiu', async () => {
  const page = { loots: [['Fragmento de Z-Move'], []], reward: false };
  const el = (visible, extra = {}) => ({ classList: { contains: c => (c === 'hidden' ? !visible() : (extra.classes ?? []).includes(c)) }, ...extra });
  const doc = {
    querySelector(s) {
      if (s === '#boss-loot') return el(() => page.loots.length > 0, { dataset: { torre: '1' }, querySelectorAll: () => (page.loots[0] ?? []).map(name => ({ getAttribute: () => `${name} · 1%` })) });
      if (s === '#boss-loot-ok') return { click: () => { page.loots.shift(); if (!page.loots.length) page.reward = true; } };
      if (s === '#recompensa') return el(() => page.reward, { classes: ['rc-torre'] });
      if (s === '#rc-ok') return { click: () => { page.reward = false; } };
      return null;
    }
  };
  const result = await inPage(doc, pageDismissTorreRewards);
  assert.deepEqual(result, { closed: 3, drops: ['Fragmento de Z-Move'] });
  assert.equal(page.reward, false);
});

test('lista de diárias: confere, entra na hora e mostra o estado do dia', async () => {
  let reply = { status: 'livre', affordable: [10], tokens: 1 };
  const games = { 0: fakeGame({ hunt: 'rota-1' }), 1: fakeGame() };
  const { auto, log, doneDays } = setup({ games, settings: { 0: { enabled: false, alvo: 30 } }, zoomed: 0, check: () => reply });
  assert.equal(auto.dayState(0), 'desconhecida');
  assert.equal(await auto.checkNow(0), 'entrada de hoje livre');
  assert.equal(auto.dayState(0), 'livre');
  reply = { status: 'livre', affordable: [], tokens: 0 };
  await auto.checkNow(1);
  assert.equal(auto.dayState(1), 'sem-tokens');
  // Entrar agora: mesmo desligada e ampliada (a pessoa pediu), no maior andar pago até o escolhido.
  reply = { status: 'livre', affordable: [10], tokens: 1 };
  await auto.enterNow(0);
  assert.deepEqual(log.slice(-4), [[0, 'check'], [0, 'centro'], [0, 'curar'], [0, 'entrar 10']]);
  assert.equal(auto.dayState(0), 'andamento');
  assert.equal(doneDays[0], '2026-12-05');
  await assert.rejects(auto.enterNow(9), /não está no jogo/);
  games[0].g.torre = null; games[0].g.where = 'hunt';
  await auto.tick();
  assert.equal(auto.dayState(0), 'feita');
  assert.equal(await auto.enterNow(0), 'Torre de hoje feita (andar 1)');
});
