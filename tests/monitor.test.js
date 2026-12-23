const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createMonitor, nextDaily, memoryLimit } = require('../src/monitor');
const { createResumoEstoque } = require('../src/estoque-resumo');

// Relógio e temporizadores falsos: `tick(ms)` avança o tempo e dispara o que venceu.
function fakeTime(start = Date.UTC(2026, 11, 3, 15, 0, 0)) {
  let now = start, seq = 0;
  const timers = new Map();
  const add = (fn, ms, repeat) => { const id = ++seq; timers.set(id, { fn, at: now + ms, ms, repeat }); return id; };
  return {
    now: () => now,
    every: (fn, ms) => add(fn, ms, true), at: (fn, ms) => add(fn, ms, false),
    stop: id => timers.delete(id), cancel: id => timers.delete(id),
    async tick(ms) {
      const end = now + ms;
      for (;;) {
        const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        const [id, t] = due;
        now = t.at;
        if (t.repeat) t.at += t.ms; else timers.delete(id);
        await t.fn();
        await new Promise(resolve => setImmediate(resolve));
      }
      now = end;
    }
  };
}

function fakePage(probe) {
  const dbg = new EventEmitter();
  let attached = false;
  Object.assign(dbg, { attach: () => { attached = true; }, isAttached: () => attached, detach: () => { attached = false; dbg.emit('detach'); }, commands: [],
    sendCommand: (method, params) => { dbg.commands.push([method, params]); return Promise.resolve({}); } });
  const page = { probe, debugger: dbg, isDestroyed: () => false, getURL: () => 'https://pokeidle.io/',
    executeJavaScript: async () => (typeof page.probe === 'function' ? page.probe() : page.probe) };
  page.frame = message => dbg.emit('message', {}, 'Network.webSocketFrameReceived', { requestId: 'ws1', response: { opcode: 1, payloadData: JSON.stringify(message) } });
  page.open = () => dbg.emit('message', {}, 'Network.webSocketCreated', { requestId: 'ws1', url: 'wss://pokeidle.io/ws' });
  return page;
}
const inGame = (extra = {}) => ({ inGame: true, taken: false, alert: null, vote: false, nick: 'Ash', session: null, purchases: [], ...extra });

function setup({ pages, discarded, leitoresEstoque, config = {}, memory = new Map(), focused, forward, muted, estoqueResumo } = {}) {
  const time = fakeTime();
  const notes = [], reloads = [];
  const options = { alerts: true, notify: { quedas: true, shiny: true, p5: true, drop: true, sniper: true, reminders: true, lives: false },
    memory: { enabled: true, limitMb: 500, hours: 0 }, votedAt: [0, 0, 0, 0], ...config };
  const monitor = createMonitor({ discarded, leitoresEstoque, estoqueResumo, accounts: () => pages.map((wc, id) => ({ id, wc })), label: i => `Conta ${i + 1}`, options: () => options,
    notify: n => notes.push(n), reload: (id, reason) => reloads.push({ id, reason }), memory: () => memory, changed: () => {},
    forward, muted, focused, now: time.now, every: time.every, at: time.at, stop: time.stop, cancel: time.cancel });
  return { time, notes, reloads, options, monitor };
}

test('frames do jogo viram uma notificação agrupada por conta, respeitando as opções', async () => {
  const page = fakePage(inGame());
  const { time, notes, monitor, options } = setup({ pages: [page] });
  monitor.attach(0, page);
  assert.deepEqual(page.debugger.commands[0][0], 'Network.enable');
  page.open();
  page.frame({ t: 'welcome', estado: { nick: 'Ash', huntSlug: 'rota-1' } });
  page.frame({ t: 'batalha', ev: [{ k: 'capturado', pokemon: { nome: 'Pikachu', level: 5, shiny: true } }, { k: 'morte', quem: 'selvagem', drops: [{ itemId: 70000, qtd: 1 }] }] });
  // Socket de outro site na mesma página: ignorado.
  page.debugger.emit('message', {}, 'Network.webSocketCreated', { requestId: 'ws2', url: 'wss://irc-ws.chat.twitch.tv/' });
  page.debugger.emit('message', {}, 'Network.webSocketFrameReceived', { requestId: 'ws2', response: { opcode: 1, payloadData: '{"t":"batalha","ev":[{"k":"capturado","pokemon":{"nome":"X","shiny":true}}]}' } });
  assert.equal(notes.length, 0);
  await time.tick(4000);
  assert.equal(notes.length, 1);
  assert.equal(notes[0].title, 'Conta 1');
  assert.equal(notes[0].account, 0);
  assert.match(notes[0].body, /Shiny capturado: Pikachu[\s\S]*Boss Token/);
  options.notify.drop = false;
  page.frame({ t: 'batalha', ev: [{ k: 'morte', quem: 'selvagem', drops: [{ itemId: 70000, qtd: 1 }] }] });
  await time.tick(5000);
  assert.equal(notes.length, 1, 'drop desligado não notifica');
  assert.equal(monitor.state().recent[0].type, 'drop', 'mas fica nos últimos avisos');
  options.alerts = false;
  page.frame({ t: 'batalha', ev: [{ k: 'capturado', pokemon: { nome: 'Mew', shiny: true } }] });
  await time.tick(5000);
  assert.equal(notes.length, 1, 'notificações do Windows desligadas');
});

test('conta caída: confirma em duas consultas, avisa uma vez por incidente e sessão tomada avisa na hora', async () => {
  const page = fakePage(inGame({ inGame: false }));
  const { time, notes, monitor } = setup({ pages: [page] });
  monitor.start();
  await time.tick(20000);
  assert.equal(notes.length, 0, 'uma consulta só pode ser a página carregando');
  await time.tick(20000);
  assert.equal(notes.length, 1);
  assert.match(notes[0].title, /Conta 1 precisa de atenção/);
  assert.match(notes[0].body, /tela de login/);
  assert.equal(monitor.accountState(0).problem, notes[0].body);
  await time.tick(60000);
  assert.equal(notes.length, 1, 'o mesmo problema não repete');
  page.probe = inGame();
  await time.tick(20000);
  assert.equal(monitor.accountState(0).problem, null);
  page.probe = inGame({ taken: true });
  await time.tick(20000);
  assert.equal(notes.length, 2);
  assert.match(notes[1].body, /aberta em outro lugar/);
  monitor.stopAll();
});

test('compras do Rotom Sniper, voto disponível e lembrete 24 h depois do voto', async () => {
  const page = fakePage(inGame({ vote: true, purchases: [{ item: 'Ultra Ball', qty: 5, price: 100, currency: 'gold' }] }));
  let saved = 0;
  const time = fakeTime();
  const notes = [];
  const options = { alerts: true, notify: { sniper: true, reminders: true, quedas: true }, memory: { enabled: false }, votedAt: [0, 0, 0, 0] };
  const monitor = createMonitor({ accounts: () => [{ id: 0, wc: page }], label: () => 'Conta 1', options: () => options, saveVotes: () => { saved++; },
    notify: n => notes.push(n), reload: () => {}, memory: () => new Map(), changed: () => {}, now: time.now, every: time.every, at: time.at, stop: time.stop, cancel: time.cancel });
  await monitor.probeAll();
  await time.tick(4000);
  assert.equal(notes.length, 2);
  assert.match(notes[0].body, /Sniper comprou 5× Ultra Ball/);
  assert.equal(notes[1].body, '🗳 Voto disponível no IdleHub: Conta 1.');
  assert.equal(notes[1].account, 0);
  page.probe = inGame({ vote: true });
  await monitor.probeAll(); await time.tick(5000);
  assert.equal(notes.length, 2, 'voto disponível avisa uma vez');
  page.probe = inGame({ vote: false });
  await monitor.probeAll();
  assert.equal(options.votedAt[0], time.now(), 'o voto foi registrado');
  assert.equal(saved, 1);
  await time.tick(24 * 3600000);
  await monitor.probeAll(); await time.tick(5000);
  assert.equal(notes.length, 3);
  assert.match(notes[2].body, /Voto liberado de novo no IdleHub \(24 h desde o último\): Conta 1\./);
  assert.equal(options.votedAt[0], 0);
});

test('memória: recarrega uma conta por vez, só em lugar seguro, e confere a volta para a hunt', async () => {
  const pages = [fakePage(inGame()), fakePage(inGame()), fakePage(inGame())];
  const memory = new Map([[0, 300], [1, 300], [2, 300]]);
  const { time, notes, reloads, monitor } = setup({ pages, memory });
  pages.forEach((page, i) => { monitor.attach(i, page); page.open(); monitor.pageLoaded(i); });
  pages[0].frame({ t: 'welcome', estado: { nick: 'A', huntSlug: 'rota-1' } });
  pages[1].frame({ t: 'welcome', estado: { nick: 'B', boss: { arena: 'x' } } });
  pages[2].frame({ t: 'welcome', estado: { nick: 'C', huntSlug: 'rota-2' } });
  monitor.start();
  await time.tick(6 * 60000); // base de memória medida aos 5 min: 300 MB
  assert.equal(monitor.accountState(0).memoryLimit, 500);
  memory.set(0, 700); memory.set(1, 900); memory.set(2, 650);
  await time.tick(10 * 60000);
  assert.equal(reloads.length, 0, 'nenhuma conta com 20 min de página ainda');
  await time.tick(5 * 60000);
  assert.equal(reloads.length, 1);
  assert.equal(reloads[0].id, 0, 'a maior em lugar seguro (a Conta 2 está na arena do Boss)');
  assert.match(reloads[0].reason, /700 MB/);
  await time.tick(60000);
  assert.equal(reloads.length, 1, 'espera 3 min antes da próxima');
  // Depois da recarga a Conta 1 não voltou para a hunt.
  monitor.pageLoaded(0);
  pages[0].frame({ t: 'welcome', estado: { nick: 'A', noCentro: true } });
  memory.set(0, 300);
  await time.tick(2 * 60000);
  assert.equal(reloads.length, 2);
  assert.equal(reloads[1].id, 2);
  await time.tick(60000);
  assert.ok(notes.some(n => /não voltou para a hunt rota-1/.test(n.body)));
  monitor.stopAll();
});

test('conta que já abre grande usa 60% acima do próprio começo como limite', () => {
  assert.equal(memoryLimit(500, 300), 500);
  assert.equal(memoryLimit(500, 450), 720);
  assert.equal(memoryLimit(500, undefined), 500);
});

test('lives novas avisam (quando ligado) e 18h é calculado no horário de Brasília', async () => {
  const page = fakePage(inGame());
  const { time, notes, monitor } = setup({ pages: [page], config: { notify: { lives: true, reminders: true } } });
  monitor.attach(0, page); page.open();
  page.frame({ t: 'welcome', estado: { nick: 'Ash', twitch: { oficiais: [{ login: 'um', aoVivo: true, ativo: true }] } } });
  await monitor.probeAll();
  assert.equal(notes.length, 0, 'a primeira leitura só conhece quem já está no ar');
  page.frame({ t: 'estado', estado: { twitch: { oficiais: [{ login: 'um', aoVivo: true, ativo: true }, { login: 'dois', aoVivo: true, ativo: true, espectadores: 9 }] } } });
  await monitor.probeAll();
  assert.equal(notes.length, 1);
  assert.match(notes[0].body, /dois entrou ao vivo na Twitch/);
  assert.deepEqual(monitor.state().lives.map(l => l.name), ['dois', 'um']);
  // 15:00 UTC = 12:00 em Brasília: o próximo 18h é hoje às 21:00 UTC.
  assert.equal(new Date(nextDaily(18, Date.UTC(2026, 11, 3, 15))).toISOString(), '2026-12-03T21:00:00.000Z');
  assert.equal(new Date(nextDaily(18, Date.UTC(2026, 11, 3, 22))).toISOString(), '2026-12-04T21:00:00.000Z');
  monitor.start();
  await time.tick(6 * 3600000 + 1000);
  assert.ok(notes.some(n => /Torre Eterna renovou/.test(n.body)));
  monitor.stopAll();
});

test('voto disponível em várias contas vira uma notificação só', async () => {
  const pages = [fakePage(inGame({ vote: true })), fakePage(inGame({ vote: false })), fakePage(inGame({ vote: true }))];
  const { time, notes, monitor } = setup({ pages });
  await monitor.probeAll();
  await time.tick(4000);
  assert.deepEqual(notes.map(n => n.body), ['🗳 Voto disponível no IdleHub: Conta 1, Conta 3.']);
  assert.equal(notes[0].account, null);
  assert.equal(monitor.state().recent.filter(r => r.type === 'reminders').length, 2, 'cada conta aparece nos últimos avisos');
});

test('ritmo caindo vira aviso "lenta" (um por hora) e tudo que vai para os últimos avisos passa pelo envio ao celular', async () => {
  let kills = 0, ms = 0;
  const page = fakePage(() => inGame({ session: { abates: kills, ms } }));
  const time = fakeTime();
  const notes = [], forwarded = [];
  const options = { alerts: true, notify: { quedas: true, lenta: true, shiny: true, p5: true, drop: true, sniper: true, reminders: true, lives: false },
    memory: { enabled: false, limitMb: 500, hours: 0 }, votedAt: [0, 0, 0, 0] };
  const monitor = createMonitor({ accounts: () => [{ id: 0, wc: page }], label: i => `Conta ${i + 1}`, options: () => options,
    notify: n => notes.push(n), reload: () => {}, memory: () => new Map(), changed: () => {}, forward: f => forwarded.push(f),
    now: time.now, every: time.every, at: time.at, stop: time.stop, cancel: time.cancel });
  monitor.attach(0, page);
  page.open();
  page.frame({ t: 'welcome', estado: { nick: 'Ash', huntSlug: 'rota-1' } });
  monitor.start();
  // 80 min caçando a 10 abates por minuto (as leituras são a cada 20 s).
  for (let i = 0; i < 80 * 3; i++) { kills += 3; ms += 20000; page.frame({ t: 'pong' }); await time.tick(20000); }
  assert.equal(notes.length, 0);
  assert.equal(monitor.accountState(0).slow, false);
  // 15 min bem devagar.
  for (let i = 0; i < 15 * 3; i++) { kills += i % 3 === 0 ? 1 : 0; ms += 20000; page.frame({ t: 'pong' }); await time.tick(20000); }
  await time.tick(5000);
  const slow = notes.filter(n => n.body.includes('Ritmo caiu'));
  assert.equal(slow.length, 1);
  assert.equal(monitor.accountState(0).slow, true);
  assert.match(slow[0].body, /📉 Ritmo caiu: \d+ abates nos últimos 15 min \(antes, uns \d+\)\./);
  assert.ok(forwarded.some(f => f.account === 0 && f.type === 'lenta' && f.text.startsWith('📉 Ritmo caiu')));
  monitor.stop?.();
});

// "Não incomodar": `muted` é a decisão de quem chama (no app, o processo principal, por quiet-hours.js).
test('"Não incomodar": o aviso silenciado fica nos últimos avisos com a marca, sem Windows e sem celular; shiny passa no mesmo lote', async () => {
  const page = fakePage(inGame());
  const forwarded = [], asked = [];
  const { time, notes, monitor } = setup({ pages: [page], forward: f => forwarded.push(f), muted: (account, type) => { asked.push([account, type]); return type !== 'shiny'; } });
  monitor.attach(0, page); page.open();
  page.frame({ t: 'welcome', estado: { nick: 'Ash', huntSlug: 'rota-1' } });
  page.frame({ t: 'batalha', ev: [{ k: 'capturado', pokemon: { nome: 'Pikachu', level: 5, shiny: true } }, { k: 'morte', quem: 'selvagem', drops: [{ itemId: 70000, qtd: 1 }] },
    { k: 'capturado', pokemon: { nome: 'Ditto', level: 50, potencia: 5 } }] });
  await time.tick(4000);
  assert.deepEqual(asked, [[0, 'shiny'], [0, 'drop'], [0, 'p5']], 'a decisão é aviso por aviso, com a conta e o tipo');
  assert.deepEqual(notes.map(n => n.body), ['✨ Shiny capturado: Pikachu Nv 5'], 'só o que passa entra na notificação do Windows');
  assert.deepEqual(forwarded.map(f => [f.account, f.type]), [[0, 'shiny']], 'e só o que passa vai para o celular');
  assert.deepEqual(monitor.state().recent.map(r => [r.type, r.text, r.silenced]),
    [['p5', '💎 P5 capturado: Ditto Nv 50', true], ['drop', '🎁 Drop raro: Boss Token', true], ['shiny', '✨ Shiny capturado: Pikachu Nv 5', undefined]],
    'os três ficam na lista, na ordem de sempre; os silenciados levam a marca');
  // Fora da janela, tudo volta a sair.
  const freed = setup({ pages: [page] });
  freed.monitor.attach(0, page); page.open();
  page.frame({ t: 'welcome', estado: { nick: 'Ash', huntSlug: 'rota-1' } });
  page.frame({ t: 'batalha', ev: [{ k: 'morte', quem: 'selvagem', drops: [{ itemId: 70000, qtd: 1 }] }] });
  await freed.time.tick(4000);
  assert.deepEqual([freed.notes.length, freed.monitor.state().recent[0].silenced], [1, undefined]);
});

test('"Não incomodar": conta caída silenciada não notifica e fica marcada; depois da janela, avisa como sempre', async () => {
  const page = fakePage(inGame({ inGame: false }));
  let quiet = true;
  const { time, notes, monitor } = setup({ pages: [page], muted: () => quiet });
  monitor.start();
  await time.tick(40000);
  assert.equal(notes.length, 0, 'silenciado: o Windows não avisa');
  assert.deepEqual([monitor.state().recent[0].type, monitor.state().recent[0].silenced], ['quedas', true], 'mas fica na lista, marcado');
  assert.match(monitor.state().recent[0].text, /tela de login/);
  page.probe = inGame();
  await time.tick(20000);
  quiet = false;
  page.probe = inGame({ taken: true });
  await time.tick(20000);
  assert.equal(notes.length, 1);
  assert.match(notes[0].body, /aberta em outro lugar/);
  assert.equal(monitor.state().recent[0].silenced, undefined, 'sem a marca');
  monitor.stopAll();
});

test('"Não incomodar": o voto silenciado de uma conta não entra no aviso do grupo, e as outras continuam avisando', async () => {
  const pages = [fakePage(inGame({ vote: true })), fakePage(inGame({ vote: true })), fakePage(inGame({ vote: true }))];
  const { time, notes, monitor } = setup({ pages, muted: account => account === 1 });
  await monitor.probeAll();
  await time.tick(4000);
  assert.deepEqual(notes.map(n => [n.body, n.account]), [['🗳 Voto disponível no IdleHub: Conta 1, Conta 3.', null]]);
  assert.deepEqual(monitor.state().recent.map(r => [r.account, r.silenced === true]), [[2, false], [1, true], [0, false]], 'o da conta 2 fica na lista, marcado');
  // Só o voto dela: nada chega ao Windows.
  const alone = setup({ pages: [fakePage(inGame({ vote: true }))], muted: () => true });
  await alone.monitor.probeAll();
  await alone.time.tick(4000);
  assert.deepEqual([alone.notes.length, alone.monitor.state().recent.length], [0, 1]);
});

test('held registra na lista, marcado como silenciado, o aviso que foi segurado por decisão de fora do vigia (saúde da página)', () => {
  const { time, monitor } = setup({ pages: [fakePage(inGame())] });
  monitor.held(2, 'quedas', '⚠️ Página sem responder');
  assert.deepEqual(monitor.state().recent, [{ at: time.now(), account: 2, type: 'quedas', text: '⚠️ Página sem responder', silenced: true }]);
});

test('falha na decisão do "Não incomodar" nunca segura um aviso; anotação só local nem pergunta', async () => {
  const page = fakePage(inGame());
  const forwarded = [];
  const { time, notes, monitor } = setup({ pages: [page], forward: f => forwarded.push(f), muted: () => { throw Error('quebrado'); } });
  monitor.attach(0, page); page.open();
  page.frame({ t: 'welcome', estado: { nick: 'Ash', huntSlug: 'rota-1' } });
  page.frame({ t: 'batalha', ev: [{ k: 'capturado', pokemon: { nome: 'Mew', shiny: true } }] });
  await time.tick(4000);
  assert.deepEqual([notes.length, forwarded.length, monitor.state().recent[0].silenced], [1, 1, undefined]);
  const asked = [];
  const local = setup({ pages: [page], muted: (account, type) => { asked.push([account, type]); return true; } });
  local.monitor.localNote(0, 'sniper', 'regra aplicada');
  assert.deepEqual([asked, local.monitor.state().recent[0].silenced], [[], undefined], 'o que nunca sai do app não é silenciado');
});

test('avisos da Kick ficam numa lista própria e as duas listas guardam bem mais que 12', () => {
  const { monitor } = setup({ pages: [fakePage(inGame())] });
  for (let k = 0; k < 30; k++) monitor.note(0, 'memoria', `jogo ${k}`);
  for (let k = 0; k < 20; k++) monitor.note(3, 'kick', `kick ${k}`);
  const s = monitor.state();
  assert.equal(s.recent.length, 30, 'os do jogo não somem por causa da Kick');
  assert.equal(s.recentKick.length, 20);
  assert.ok(s.recent.every(r => r.type !== 'kick'));
  assert.ok(s.recentKick.every(r => r.type === 'kick'));
  assert.equal(s.recent[0].text, 'jogo 29', 'mais novo em cima');
  for (let k = 0; k < 200; k++) monitor.note(0, 'memoria', `mais ${k}`);
  assert.equal(monitor.state().recent.length, 150, 'tem limite');
});

test('memória: conta ampliada acima do limite não é recarregada', async () => {
  let selected = 0;
  const pages = [fakePage(inGame())];
  const memory = new Map(pages.map((_, id) => [id, 300]));
  const { time, reloads, monitor } = setup({ pages, memory, focused: () => selected,
    config: { memory: { enabled: true, limitMb: 500, hours: 0 } } });
  pages.forEach((page, id) => {
    monitor.attach(id, page); page.open(); monitor.pageLoaded(id);
    page.frame({ t: 'welcome', estado: { nick: 'Ash', huntSlug: 'rota-1' } });
  });
  monitor.start();
  await time.tick(6 * 60000);
  memory.set(0, 900);
  await time.tick(15 * 60000);
  assert.equal(reloads.length, 0);
  monitor.stopAll();
});

test('memória: conta ampliada após 6 h não é recarregada', async () => {
  let selected = 0;
  const pages = [fakePage(inGame())];
  const memory = new Map(pages.map((_, id) => [id, 300]));
  const { time, reloads, monitor } = setup({ pages, memory, focused: () => selected,
    config: { memory: { enabled: true, limitMb: 500, hours: 6 } } });
  pages.forEach((page, id) => {
    monitor.attach(id, page); page.open(); monitor.pageLoaded(id);
    page.frame({ t: 'welcome', estado: { nick: 'Ash', huntSlug: 'rota-1' } });
  });
  monitor.start();
  await time.tick(6 * 60000);
  await time.tick(6 * 3600000);
  assert.equal(reloads.length, 0);
  monitor.stopAll();
});

test('memória: conta ampliada não bloqueia a recarga de outra candidata', async () => {
  let selected = 0;
  const pages = [fakePage(inGame()), fakePage(inGame())];
  const memory = new Map(pages.map((_, id) => [id, 300]));
  const { time, reloads, monitor } = setup({ pages, memory, focused: () => selected,
    config: { memory: { enabled: true, limitMb: 500, hours: 0 } } });
  pages.forEach((page, id) => {
    monitor.attach(id, page); page.open(); monitor.pageLoaded(id);
    page.frame({ t: 'welcome', estado: { nick: 'Ash', huntSlug: 'rota-1' } });
  });
  monitor.start();
  await time.tick(6 * 60000);
  memory.set(0, 900); memory.set(1, 700);
  await time.tick(15 * 60000);
  assert.deepEqual(reloads.map(r => r.id), [1]);
  monitor.stopAll();
});

test('memória: ao sair do foco a conta é recarregada na checagem seguinte', async () => {
  let selected = 0;
  const pages = [fakePage(inGame())];
  const memory = new Map(pages.map((_, id) => [id, 300]));
  const { time, reloads, monitor } = setup({ pages, memory, focused: () => selected,
    config: { memory: { enabled: true, limitMb: 500, hours: 0 } } });
  pages.forEach((page, id) => {
    monitor.attach(id, page); page.open(); monitor.pageLoaded(id);
    page.frame({ t: 'welcome', estado: { nick: 'Ash', huntSlug: 'rota-1' } });
  });
  monitor.start();
  await time.tick(6 * 60000);
  memory.set(0, 900);
  await time.tick(15 * 60000);
  assert.equal(reloads.length, 0);
  selected = null;
  await time.tick(60000);
  assert.deepEqual(reloads.map(r => r.id), [0]);
  monitor.stopAll();
});

test('memória: recarga de meia hora espera o intervalo e informa 30 min', async () => {
  const page = fakePage(inGame());
  const { time, reloads, monitor } = setup({ pages: [page], memory: new Map([[0, 300]]),
    config: { memory: { enabled: true, limitMb: 500, hours: 0.5 } } });
  monitor.attach(0, page); page.open(); monitor.pageLoaded(0);
  page.frame({ t: 'welcome', estado: { nick: 'Ash', huntSlug: 'rota-1' } });
  monitor.start();
  await time.tick(20 * 60000);
  assert.equal(reloads.length, 0);
  await time.tick(10 * 60000);
  assert.equal(reloads.length, 0);
  await time.tick(60000);
  assert.deepEqual(reloads, [{ id: 0, reason: 'Recarregada após 30 min aberta, para liberar memória.' }]);
  monitor.stopAll();
});

test('uma página pendente não impede novas leituras nas contas 3 e 4', async () => {
  let resume;
  const pages = Array.from({ length: 4 }, () => fakePage(inGame()));
  pages[1].probe = () => new Promise(resolve => { resume = resolve; });
  const { monitor } = setup({ pages });
  const first = monitor.probeAll();
  await new Promise(resolve => setImmediate(resolve));
  for (const id of [2, 3]) pages[id].probe = inGame({ session: { ms: 3600000, xpTreinador: id, gold: 0 } });
  await monitor.probeAll();
  resume(inGame()); await first;
  for (const id of [2, 3]) assert.equal(monitor.accountState(id).summary?.xpH, id);
});

test('memória: última leitura alta não recarrega se a atual falhar', async () => {
  let selected = 0;
  const pages = [fakePage(inGame())];
  const memory = new Map(pages.map((_, id) => [id, 300]));
  const { time, reloads, monitor } = setup({ pages, memory, focused: () => selected,
    config: { memory: { enabled: true, limitMb: 500, hours: 0 } } });
  pages.forEach((page, id) => {
    monitor.attach(id, page); page.open(); monitor.pageLoaded(id);
    page.frame({ t: 'welcome', estado: { nick: 'Ash', huntSlug: 'rota-1' } });
  });
  monitor.start();
  await time.tick(6 * 60000);
  memory.set(0, 900);
  await time.tick(15 * 60000);
  assert.equal(reloads.length, 0);
  memory.clear(); selected = null;
  await time.tick(60000);
  assert.equal(reloads.length, 0);
  monitor.stopAll();
});

function liveSetup(config, count = 1, muted) {
  const pages = Array.from({ length: count }, () => fakePage(inGame()));
  const forwarded = [];
  const ctx = setup({ pages, config, muted, forward: item => forwarded.push(item) });
  pages.forEach((page, i) => { ctx.monitor.attach(i, page); page.open(); });
  const read = async (page, estado, t = 'estado') => {
    page.frame({ t, estado });
    await ctx.monitor.probeAll();
  };
  return { ...ctx, pages, read, forwarded, ended: () => ctx.monitor.state().recent.filter(e => e.type === 'liveEnded') };
}
const twitchLive = (aoVivo, ativo = true) => ({ twitch: { oficiais: [{ login: 'CanalPrivado', aoVivo, ativo }] } });
const kickLive = aoVivo => ({ kick: { oficiais: [{ slug: 'canalprivado', aoVivo, ativo: true }] } });

test('fim de live é opt-in e não reutiliza a opção de início', async () => {
  const { pages: [page], read, notes, ended, forwarded } = liveSetup({ notify: { lives: true } });
  await read(page, twitchLive(true), 'welcome');
  await read(page, twitchLive(false));
  assert.deepEqual([notes, ended(), forwarded], [[], [], []]);
});

test('fim de live: uma vez entre contas, só quando nenhuma vê o canal no ar', async () => {
  const { pages: [a,b], read, notes, ended } = liveSetup({ notify: { liveEnded: true, lives: false } }, 2);
  await read(a, twitchLive(true), 'welcome');
  await read(b, twitchLive(true), 'welcome');
  await read(a, twitchLive(false));
  assert.equal(notes.length, 0);
  await read(b, twitchLive(false));
  await read(b, twitchLive(false));
  assert.equal(notes.length, 1);
  assert.equal(ended().length, 1);
  assert.equal(ended()[0].account, null);
  assert.equal(notes[0].body, '🎥 Uma live oficial do PokeIdle terminou na Twitch.');
  await read(b, twitchLive(true));
  await read(b, twitchLive(false));
  assert.equal(notes.length, 2);
});

test('fim de live: só celular, sem nomes, plataformas independentes', async () => {
  const { pages: [page], read, notes, forwarded } = liveSetup({ remote: { types: { liveEnded: true } } });
  await read(page, { ...kickLive(true), ...twitchLive(true) }, 'welcome');
  await read(page, kickLive(false));
  assert.deepEqual(forwarded, [{ account: null, type: 'liveEnded', text: '🎥 Uma live oficial do PokeIdle terminou na Kick.' }]);
  assert.equal(notes.length, 0);
});

test('fim de live: Não incomodar guarda só na Atividade, em Farming', async () => {
  const { silences } = require('../src/quiet-hours');
  const { filterItems } = require('../src/activity');
  const { pages: [page], read, notes, forwarded, ended } = liveSetup({ notify: { liveEnded: true } }, 1,
    (id, type) => silences({ enabled: true, start: '23:00', end: '07:00' }, [type], new Date(2026, 1, 2, 1)));
  await read(page, kickLive(true), 'welcome');
  await read(page, kickLive(false));
  assert.equal(filterItems(ended(), 'farming')[0].silenced, true);
  assert.deepEqual([notes, forwarded], [[], []]);
});

test('fim de live: ausência, valores inválidos, inatividade e nova conexão não provam encerramento', async () => {
  const { pages: [page], read, ended } = liveSetup({ notify: { liveEnded: true, lives: false } });
  await read(page, twitchLive(false), 'welcome');
  for (const state of [{ twitch: null }, { twitch: { oficiais: [] } }, twitchLive(0), twitchLive(false, false)]) {
    await read(page, twitchLive(true));
    await read(page, state);
    await read(page, twitchLive(false));
  }
  await read(page, twitchLive(true));
  page.debugger.emit('message', {}, 'Network.webSocketClosed', { requestId: 'ws1' });
  page.open();
  await read(page, twitchLive(false), 'welcome');
  assert.deepEqual(ended(), []);
});

// Leitores sintéticos injetados apenas nos testes; não documentam o protocolo.
function estoqueSetup(config, { real = false, muted, estoqueResumo } = {}) {
  const page = fakePage(inGame()), enviados = [];
  const leitor = k => (lista, automacao) => ({ ativo: automacao[k], itens: lista[k] });
  const ctx = setup({ pages: [page], config, muted, forward: e => enviados.push(e), estoqueResumo,
    leitoresEstoque: real ? undefined : { bolas: leitor(0), pocoes: leitor(1), revives: leitor(2) } });
  ctx.monitor.attach(0, page);
  page.open();
  const itens = qtd => [{ id: 'sigilo', qtd }];
  const estado = { balls: [itens(10)], items: [null, itens(30), itens(60)], automation: [true, true, true] };
  async function ler(delta = estado, t = 'estado', ms = 20000) {
    await ctx.time.tick(ms);
    page.frame({ t, estado: delta });
    await ctx.monitor.probeAll();
  }
  return { ...ctx, ler, page, estado, enviados, bolas: qtd => ({ balls: [itens(qtd)] }),
    painel: () => ctx.monitor.accountState(0)?.estoque,
    // O resumo periódico virou tipo próprio ('estoqueResumo'); os avisos continuam 'estoque'.
    recentes: () => ctx.monitor.state().recent.filter(e => e.type === 'estoque' || e.type === 'estoqueResumo') };
}

test('estoque real: aliases tentativos e IDs não provam interruptores nem contagens', async () => {
  const { ler, painel, recentes } = estoqueSetup({ notify: { estoque: true } }, { real: true });
  await ler({ balls: {1: 0}, items: {2: 0, 3: 0},
    automation: { ballIds: [1], potionIds: [2], reviveIds: [3], lancar: true, potionOn: true, reviveOn: true } }, 'welcome');
  await ler({}, 'estado', 21600000);
  for (const g of Object.values(painel().grupos)) {
    assert.deepEqual(g, { disponivel: false, ativo: null, duracaoMs: null, duracaoTexto: 'indisponível', aviso: null });
  }
  assert.equal(painel().alerta, false);
  assert.deepEqual(recentes(), []);
});

test('estoque: painel mesmo sem opt-in; nunca notifica ou resume por padrão', async () => {
  const { ler, painel, bolas, recentes, enviados, notes, estado: jogo } = estoqueSetup({});
  await ler(undefined, 'welcome');
  await ler(bolas(9));
  assert.equal(painel().grupos.bolas.duracaoMs, 180000);
  assert.equal(painel().grupos.bolas.aviso, 'baixo');
  assert.equal(painel().alerta, true);
  assert.equal(painel().grupos.pocoes.duracaoMs, null);
  await ler({ ...jogo, balls: bolas(0).balls }, 'estado', 21600000);
  assert.equal(painel().grupos.bolas.duracaoMs, 0);
  assert.deepEqual([...recentes(), ...notes, ...enviados], []);
});

test('estoque: baixo, zerado e desligou só uma vez por transição; reposição rearma', async () => {
  const { ler, bolas, painel, recentes, notes } = estoqueSetup({ notify: { estoque: true } });
  await ler(undefined, 'welcome');
  await ler(bolas(9));
  await ler(bolas(8));
  await ler(bolas(0));
  await ler({ automation: [false,true,true] });
  assert.equal(painel().grupos.bolas.aviso, 'desligado');
  await ler({});
  assert.equal(painel().alerta, false);
  assert.equal(recentes().length, 3);
  assert.match(notes[0].body, /acaba em/);
  assert.match(notes[1].body, /zerado/);
  assert.match(notes[2].body, /desligou/);
  await ler({ ...bolas(50), automation: [true,true,true] });
  await ler(bolas(0));
  assert.equal(notes.length, 4);
});

// Contrato do resumo como o main monta: opt-in próprio, pendência, confirmação e destino por conta.
const novoEstadoResumo = () => ({ estoqueResumoAt: [0, 0, 0, 0], estoqueResumoTentativaEm: [0, 0, 0, 0] });
const contratoResumo = (tipos, estado, extra = () => ({})) => {
  const resumo = createResumoEstoque({ prefs: estado });
  return id => ({ ligado: tipos?.estoqueResumo === true, destinoOk: () => true, ...resumo.contrato(id), ...extra(id) });
};

test('estoque: resumo de 6 h é tipo próprio, só com opt-in, e grava na confirmação', async () => {
  const estado = novoEstadoResumo();
  const config = { remote: { types: { estoque: true } } };
  const { ler, enviados, notes, options, recentes, painel, estado: jogo } = estoqueSetup(config,
    { estoqueResumo: contratoResumo(config.remote.types, estado) });
  await ler(undefined, 'welcome');
  await ler({ items: [null, [{ id: 'sigilo', qtd: 0 }], [{ id: 'sigilo', qtd: 59 }]] });
  assert.equal(painel().grupos.pocoes.aviso, 'zerado');
  assert.equal(painel().grupos.revives.aviso, 'baixo');
  await ler({}, 'estado', 21600000 - 20001);
  assert.equal(enviados.length, 2, 'avisos de transição saem; o resumo continua desligado');
  options.remote.types.estoqueResumo = true;
  await ler(jogo, 'estado', 1);
  assert.equal(enviados.length, 3, 'opt-in ligado: o período vencido sai na leitura seguinte');
  assert.match(enviados[2].text, /Conta 1: Estoque .*Bolas: .*Poções: .*Revives:/);
  assert.ok(enviados.every(e => e.fixedTitle && !/Ash|sigilo/.test(e.text)), 'título fixo, sem nick nem IDs');
  assert.deepEqual(notes, [], 'o resumo não vira notificação no Windows');
  assert.equal(estado.estoqueResumoAt[0], 0, 'antes da confirmação nada é gravado');
  assert.equal(typeof enviados[2].confirmar, 'function', 'a mensagem carrega a confirmação');
  enviados[2].confirmar(true);
  assert.ok(estado.estoqueResumoAt[0] > 0, 'entrega confirmada grava o último envio');
  assert.equal(estado.estoqueResumoTentativaEm[0], 0, 'pendência limpa na confirmação');
  await ler(jogo, 'estado', 20000);
  assert.equal(enviados.length, 3, 'não repete antes de 6 h');
  await ler(jogo, 'estado', 21600000 - 20000);
  assert.equal(enviados.length, 4, 'vencidas as 6 h do confirmado, sai de novo');
  const gravado = estado.estoqueResumoAt[0];
  enviados[3].confirmar(false);
  assert.equal(estado.estoqueResumoAt[0], gravado, 'falha na entrega não grava');
  assert.ok(estado.estoqueResumoTentativaEm[0] > 0, 'falha deixa a tentativa pendente');
  const pendente = estado.estoqueResumoTentativaEm[0];
  options.remote.types.estoqueResumo = false;
  await ler(jogo, 'estado', 21600000);
  assert.equal(enviados.length, 4, 'opt-in desligado não envia mais');
  assert.equal(recentes().length, 4, 'dois avisos de transição e dois resumos na Atividade');
  enviados[3].confirmar(true);
  assert.equal(estado.estoqueResumoAt[0], gravado, 'confirmação tardia do mesmo aviso não grava de novo');
  assert.equal(estado.estoqueResumoTentativaEm[0], pendente, 'a pendência continua para a retentativa');
});

test('estoque: fila recusada não consome e vira retentativa no intervalo', async () => {
  const estado = novoEstadoResumo();
  const config = { remote: { types: { estoqueResumo: true } } };
  const { ler, enviados, options, estado: jogo } = estoqueSetup(config,
    { estoqueResumo: contratoResumo(config.remote.types, estado) });
  await ler(undefined, 'welcome');
  assert.equal(enviados.length, 1, 'a primeira tentativa entra na fila');
  enviados[0].confirmar(true);
  await ler(jogo, 'estado', 21600000);
  assert.equal(enviados.length, 2, 'vencidas 6 h do confirmado, sai de novo');
  enviados[1].confirmar(false);
  assert.ok(estado.estoqueResumoTentativaEm[0] > 0, 'falha deixa a tentativa pendente');
  const gravado = estado.estoqueResumoAt[0];
  await ler(jogo, 'estado', 20000);
  assert.equal(enviados.length, 2, 'recém-falhada não reenvia');
  assert.equal(estado.estoqueResumoAt[0], gravado, 'falha não grava');
  await ler(jogo, 'estado', 9 * 60000);
  assert.equal(enviados.length, 2, 'ainda dentro da espera da retentativa');
  await ler(jogo, 'estado', 2 * 60000);
  assert.equal(enviados.length, 3, 'vencida a espera, retenta uma vez');
  enviados[2].confirmar(true);
  assert.ok(estado.estoqueResumoAt[0] > gravado, 'a retentativa confirmada grava o último envio');
});

test('estoque: destino bloqueado e Não incomodar não geram nem consomem', async () => {
  const estado = novoEstadoResumo();
  const config = { remote: { types: { estoqueResumo: true } } };
  let destinoOk = false, silencio = true;
  const { ler, enviados, options, estado: jogo } = estoqueSetup(config,
    { muted: (id, type) => type === 'estoqueResumo' && silencio,
      estoqueResumo: contratoResumo(config.remote.types, estado, () => ({ destinoOk: () => destinoOk })) });
  await ler(undefined, 'welcome');
  await ler(jogo, 'estado', 21600000);
  assert.deepEqual(enviados, [], 'bloqueada e em silêncio: nada sai');
  assert.equal(estado.estoqueResumoTentativaEm[0], 0, 'nenhuma pendência criada');
  silencio = false;
  await ler(jogo, 'estado', 60000);
  assert.deepEqual(enviados, [], 'fora do silêncio, mas sem destino: ainda nada');
  destinoOk = true;
  await ler(jogo, 'estado', 60000);
  assert.equal(enviados.length, 1, 'destino pronto: o período vencido sai uma vez');
  enviados[0].confirmar(true);
  assert.ok(estado.estoqueResumoAt[0] > 0, 'as 6 h só contam da confirmação em diante');
});

test('estoque: erro de gravação não derruba o resumo nem repete no mesmo uso', async () => {
  const estado = novoEstadoResumo();
  const logs = [];
  const resumo = createResumoEstoque({ prefs: estado, gravar: () => { throw new Error('disco cheio'); },
    log: aviso => logs.push(/tentativa/.test(aviso) ? 'tentativa' : 'ultimo') });
  const { ler, enviados, options, estado: jogo } = estoqueSetup({ remote: { types: { estoqueResumo: true } } },
    { estoqueResumo: id => ({ ligado: true, destinoOk: () => true, ...resumo.contrato(id) }) });
  await ler(undefined, 'welcome');
  assert.equal(enviados.length, 1, 'a tentativa sai mesmo sem conseguir gravar');
  assert.deepEqual(logs, ['tentativa']);
  enviados[0].confirmar(true);
  assert.deepEqual(logs, ['tentativa', 'ultimo'], 'a confirmação tentou gravar e registrou a falha');
  assert.ok(estado.estoqueResumoAt[0] > 0, 'memória fica com o último envio mesmo com disco falhando');
  await ler(jogo, 'estado', 20000);
  assert.equal(enviados.length, 1, 'memória certa: não repete no mesmo uso');
});

test('estoque: seleção por conta — só a conta com destino pronto recebe o resumo', async () => {
  const pages = [fakePage(inGame()), fakePage(inGame())], enviados = [];
  const estado = novoEstadoResumo();
  const leitor = k => (lista, automacao) => ({ ativo: automacao[k], itens: lista[k] });
  const options = { alerts: true, notify: {}, memory: { enabled: true, limitMb: 500, hours: 0 }, votedAt: [0, 0, 0, 0],
    remote: { types: { estoqueResumo: true } } };
  const time = fakeTime();
  const monitor = createMonitor({ leitoresEstoque: { bolas: leitor(0), pocoes: leitor(1), revives: leitor(2) },
    accounts: () => pages.map((wc, id) => ({ id, wc })), label: i => `Conta ${i + 1}`, options: () => options,
    notify: () => {}, memory: () => new Map(), changed: () => {}, forward: e => enviados.push(e),
    now: time.now, every: time.every, at: time.at, stop: time.stop, cancel: time.cancel,
    estoqueResumo: contratoResumo(options.remote.types, estado, id => ({ destinoOk: () => id === 0 })) });
  pages.forEach((page, i) => { monitor.attach(i, page); page.open(); });
  const est = { balls: [{ id: 'sigilo', qtd: 10 }], items: [null, [{ id: 'sigilo', qtd: 30 }], [{ id: 'sigilo', qtd: 60 }]], automation: [true, true, true] };
  await time.tick(20000);
  for (const page of pages) page.frame({ t: 'welcome', estado: est });
  await monitor.probeAll();
  assert.equal(enviados.length, 1, 'só a conta com destino pronto entra na fila');
  assert.match(enviados[0].text, /^Conta 1: Estoque /);
  assert.ok(estado.estoqueResumoTentativaEm[0] > 0, 'a conta atendida marca a tentativa');
  assert.equal(estado.estoqueResumoTentativaEm[1], 0, 'a outra conta nem tentou');
  enviados[0].confirmar(true);
  assert.ok(estado.estoqueResumoAt[0] > 0, 'a confirmação grava o último envio da conta atendida');
  await time.tick(21600000 - 20000);
  for (const page of pages) page.frame({ t: 'estado', estado: est });
  await monitor.probeAll();
  assert.equal(enviados.length, 1, 'o período confirmado não repete antes de 6 h');
});

test('estoque: Não incomodar guarda o aviso marcado e o resumo nem tenta', async () => {
  const estado = novoEstadoResumo();
  const config = { notify: { estoque: true }, remote: { types: { estoque: true, estoqueResumo: true } } };
  const { ler, notes, enviados, recentes, options, estado: jogo } = estoqueSetup(config,
    { muted: (id, type) => id === 0 && (type === 'estoque' || type === 'estoqueResumo'),
      estoqueResumo: contratoResumo(config.remote.types, estado) });
  await ler(undefined, 'welcome');
  await ler({ ...jogo, balls: [[{ id: 'sigilo', qtd: 0 }]] }, 'estado', 21600000);
  assert.equal(recentes().length, 1, 'o aviso de estoque silenciado fica na Atividade');
  assert.ok(recentes()[0].silenced);
  assert.equal(recentes()[0].type, 'estoque');
  assert.deepEqual([...notes, ...enviados], []);
  assert.equal(estado.estoqueResumoTentativaEm[0], 0, 'o resumo em silêncio não cria pendência');
});

test('estoque: seleção, falha parcial, leitura velha e novo welcome não inventam transições', async () => {
  const { ler, painel, recentes, time, monitor, page } = estoqueSetup({ notify: { estoque: true } });
  await ler(undefined, 'welcome');
  await ler({ balls: [[{ id: 'outro', qtd: 1 }]] });
  assert.equal(painel().grupos.bolas.duracaoMs, null);
  await ler({ balls: [[{ id: 'outro', qtd: null }]] });
  assert.equal(painel().grupos.bolas.disponivel, false);
  assert.equal(painel().grupos.revives.disponivel, true);
  await time.tick(120001);
  page.frame({ t: 'batalha', ev: [] });
  assert.equal(painel().grupos.revives.disponivel, false);
  await ler({ automation: [false,false,false] }, 'welcome');
  assert.equal(painel().grupos.pocoes.disponivel, false);
  assert.deepEqual(recentes(), []);
  monitor.forget(0);
  assert.equal(painel(), undefined);
});

test('estoque: resumo não consulta canal nem silêncio com a opção desligada ou antes de vencer', async () => {
  const prefs = novoEstadoResumo();
  const resumo = createResumoEstoque({ prefs: prefs });
  let consultas = 0, silencios = 0;
  const contrato = id => ({ ligado: options.remote.types.estoqueResumo, destinoOk: () => { consultas++; return true; }, ...resumo.contrato(id) });
  const options = { alerts: true, notify: {}, memory: { enabled: true, limitMb: 500, hours: 0 }, votedAt: [0, 0, 0, 0],
    remote: { types: { estoqueResumo: false } } };
  const page = fakePage(inGame()), enviados = [];
  const leitor = k => (lista, automacao) => ({ ativo: automacao[k], itens: lista[k] });
  const time = fakeTime();
  const monitor = createMonitor({ leitoresEstoque: { bolas: leitor(0), pocoes: leitor(1), revives: leitor(2) },
    accounts: () => [{ id: 0, wc: page }], label: i => `Conta ${i + 1}`, options: () => options,
    notify: () => {}, memory: () => new Map(), changed: () => {}, forward: e => enviados.push(e),
    muted: (id, type) => { if (type === 'estoqueResumo') silencios++; return false; },
    now: time.now, every: time.every, at: time.at, stop: time.stop, cancel: time.cancel,
    estoqueResumo: contrato });
  monitor.attach(0, page); page.open();
  const est = { balls: [{ id: 'sigilo', qtd: 10 }], items: [null, [{ id: 'sigilo', qtd: 30 }], [{ id: 'sigilo', qtd: 60 }]], automation: [true, true, true] };
  const ler = async (delta = est, t = 'estado', ms = 20000) => { await time.tick(ms); page.frame({ t, estado: delta }); await monitor.probeAll(); };
  const resumos = () => enviados.filter(e => /Estoque — /.test(e.text));
  await ler(undefined, 'welcome');
  await ler({}, 'estado', 21600000);
  assert.deepEqual([consultas, silencios, resumos().length], [0, 0, 0], 'opção desligada: nem canal nem silêncio');
  options.remote.types.estoqueResumo = true;
  await ler({ balls: [], items: [], automation: null }, 'welcome', 1000);
  await ler({}, 'estado', 1000);
  assert.deepEqual([consultas, silencios, resumos().length], [0, 0, 0], 'sem dado fresco: não consulta nada');
  await ler(est, 'welcome', 1000);
  await ler(est, 'estado', 1);
  assert.deepEqual([consultas, silencios, resumos().length], [1, 1, 1], 'só quando pode sair consulta os dois');
  resumos()[0].confirmar(true);
  await ler(est, 'estado', 20000);
  assert.deepEqual([consultas, resumos().length], [1, 1], 'ainda dentro das 6 h: não consulta de novo');
  await ler(est, 'estado', 21600000);
  assert.deepEqual([consultas, resumos().length], [2, 2], 'vencidas as 6 h, consulta e sai de novo');
});

test('estoque: erro ao consultar o Não incomodar adia o resumo sem marcar pendência', async () => {
  const prefs = novoEstadoResumo();
  const resumo = createResumoEstoque({ prefs: prefs });
  let erro = true;
  const { ler, enviados, estado: jogo } = estoqueSetup({ remote: { types: { estoqueResumo: true } } },
    { estoqueResumo: id => ({ ligado: true, destinoOk: () => true, ...resumo.contrato(id) }),
      muted: (id, type) => { if (type === 'estoqueResumo' && erro) throw new Error('consulta quebrada'); return false; } });
  const resumos = () => enviados.filter(e => /Estoque — /.test(e.text));
  await ler(undefined, 'welcome');
  await ler(jogo, 'estado', 21600000);
  assert.equal(resumos().length, 0, 'sem saber se está em silêncio, nada sai');
  assert.equal(prefs.estoqueResumoTentativaEm[0], 0, 'sem pendência marcada');
  assert.equal(resumo.contrato(0).emVoo, false);
  erro = false;
  await ler(jogo, 'estado', 20000);
  assert.equal(resumos().length, 1, 'consulta normal de volta: o período vencido sai');
});

test('estoque: desligar a opção de verdade não perde a tentativa viva e a confirmação grava o último envio', async () => {
  const prefs = novoEstadoResumo();
  const resumo = createResumoEstoque({ prefs: prefs });
  const { ler, enviados, options, estado: jogo } = estoqueSetup({ remote: { types: { estoqueResumo: true } } },
    { estoqueResumo: id => ({ ligado: options.remote.types.estoqueResumo, destinoOk: () => true, ...resumo.contrato(id) }) });
  const resumos = () => enviados.filter(e => /Estoque — /.test(e.text));
  await ler(undefined, 'welcome');
  await ler(jogo, 'estado', 21600000);
  assert.equal(resumos().length, 1);
  // Desligar o tipo de verdade (o contrato lê a opção) e ler não derruba a tentativa viva.
  options.remote.types.estoqueResumo = false;
  await ler(jogo, 'estado', 20000);
  resumos()[0].confirmar(true);
  assert.ok(prefs.estoqueResumoAt[0] > 0, 'confirmação grava o último envio ainda com a opção desligada');
  assert.equal(prefs.estoqueResumoTentativaEm[0], 0, 'pendência limpa');
  // Religar e avançar além da espera de retentativa (10 min) não manda outra: o período já foi confirmado.
  options.remote.types.estoqueResumo = true;
  await ler(jogo, 'estado', 600001);
  assert.equal(resumos().length, 1, 'reativada, não duplica o período confirmado');
});

test('estoque: hibernar a conta (forget) não perde a confirmação em trânsito', async () => {
  const prefs = novoEstadoResumo();
  const resumo = createResumoEstoque({ prefs: prefs });
  const { ler, enviados, estado: jogo, monitor } = estoqueSetup({ remote: { types: { estoqueResumo: true } } },
    { estoqueResumo: id => ({ ligado: true, destinoOk: () => true, ...resumo.contrato(id) }) });
  const resumos = () => enviados.filter(e => /Estoque — /.test(e.text));
  await ler(undefined, 'welcome');
  await ler(jogo, 'estado', 21600000);
  assert.equal(resumos().length, 1);
  // A conta hiberna (forget): a confirmação que chega depois ainda grava o último envio.
  monitor.forget(0);
  resumos()[0].confirmar(true);
  assert.ok(prefs.estoqueResumoAt[0] > 0, 'confirmação gravada mesmo depois de forget');
  assert.equal(prefs.estoqueResumoTentativaEm[0], 0, 'pendência limpa');
});

test('quadros ignorados: totais por conta, filtros normais separados e avisos limitados sem payload', async () => {
  const pages = [fakePage(inGame()), fakePage(inGame())], log = [], info = [];
  const {createDiagnostics} = require('../src/diagnostics');
  const diag = createDiagnostics({warn: (_, s) => log.push(s), info: (_, s) => info.push(s)}, () => time.now());
  const {monitor,time} = setup({pages, discarded:diag.frames});
  pages.forEach((page, i) => { monitor.attach(i, page); page.open(); });
  const p = pages[0];
  p.frame({t:'chat', texto:'NickPrivado'});
  p.frame({t:'pong'});
  p.debugger.emit('message', {}, 'Network.webSocketFrameReceived', {requestId:'ws1', response:{opcode:1,payloadData:'{NickPrivado'}});
  p.frame({nick:'NickPrivado'});
  for (let i = 0; i < 100; i++) p.frame({t:'NickPrivado'});
  pages[1].frame({t:'NickPrivado'});
  assert.equal(log.length,2);
  assert.equal(info.length,1);
  assert.match(log[0], /JSON inválido: 1/);
  assert.match(log[1], /Conta 2: .*tipos desconhecidos: 1/);
  assert.deepEqual(monitor.accountState(0).stats, {frames:104, ignored:104, invalidJson:1, unknownTypes:100, captures:0, kills:0});
  await time.tick(300000);
  p.frame({t:'NickPrivado'});
  assert.equal(log.length,3);
  assert.match(log[2], /ignorados: 105; JSON inválido: 1; tipos desconhecidos: 101/);
  assert.doesNotMatch([...log,...info].join(' '), /NickPrivado/);
});

test('memória das Lives: Atividade sempre, Windows só com opt-in e sem silêncio, sem celular', () => {
  const sent = [];
  let quiet = false;
  const {monitor, options, notes} = setup({pages:[], forward:v=>sent.push(v), muted:()=>quiet});
  monitor.liveMemory('Uso alto');
  options.notify.lives = true;
  monitor.liveMemory('Recarga');
  quiet = true;
  monitor.liveMemory('Retido');
  quiet = false;
  options.alerts = false;
  monitor.liveMemory('Desligado');
  assert.deepEqual(notes.map(n=>n.body), ['Recarga']);
  assert.deepEqual(monitor.state().recent.map(r=>r.text), ['Desligado','Retido','Recarga','Uso alto']);
  assert.equal(monitor.state().recent[1].silenced, true);
  assert.deepEqual(sent, []);
});

test('celular: leitura pertence à conta, à view, ao documento e à conexão que iniciaram a consulta', async () => {
  let game, document = Symbol();
  const page = fakePage(inGame());
  const monitor = createMonitor({
    accounts: () => [{ id: 0, wc: page, document }], options: () => ({ alerts: false }),
    observe: (i, g) => { game = g; }, changed() {}, label: () => 'conta', notify() {}
  });
  monitor.attach(0, page);
  page.open();
  page.frame({ t: 'welcome', estado: { nick: 'Ash' } });
  const current = () => monitor.currentReading(0, page, document, game);
  await monitor.probeAll();
  assert.ok(current());
  assert.equal(monitor.currentReading(0, {}, document, game), false);
  const old = monitor.probeAll();
  document = Symbol();
  await old;
  assert.equal(current(), false);
  await monitor.probeAll();
  assert.ok(current());
  page.debugger.emit('message', {}, 'Network.webSocketCreated', { requestId: 'ws2', url: 'wss://pokeidle.io/ws' });
  assert.equal(current(), false);
  page.probe = null;
  await monitor.probeAll();
  assert.equal(current(), false);
  monitor.stopAll();
});
