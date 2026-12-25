const test = require('node:test');
const assert = require('node:assert/strict');
const { createPasse, describe, pageClaim, QUERY } = require('../src/passe');

// Imitação mínima da página do jogo: só os elementos que o pageClaim usa.
function fakeGame({ ready = true, inGame = true, modal = null, respond = true, vipAfter = false, level = true } = {}) {
  const game = { ready, modal, claims: 0, vipPending: vipAfter, abrir: null, closedBy: [] };
  const el = (props = {}) => ({ classList: { contains: c => (props.classes?.() ?? []).includes(c) }, ...props });
  const opener = el({ classes: () => (game.ready ? ['tem-premio'] : []), click: () => { game.modal = 'passe'; } });
  const claimable = () => game.modal === 'passe' && level && (game.ready || game.vipPending) && !game.busy;
  const abrirOk = el({ click: () => { game.abrir = null; } });
  const abrirBox = () => game.abrir && el({
    classes: () => [],
    querySelector: s => (s === '#ps-abrir-ok' ? abrirOk : s === '.ps-abrir-tit' ? { textContent: game.abrir.title } : null),
    querySelectorAll: s => (s === '.ps-abrir-pr b' ? game.abrir.prizes.map(textContent => ({ textContent })) : [])
  });
  const resgatar = el({ disabled: false, click: () => {
    game.busy = true;
    if (!respond) return;
    setTimeout(() => {
      game.busy = false; game.claims++;
      const vip = !game.ready && game.vipPending;
      game.ready = false; if (vip) game.vipPending = false;
      game.abrir = { title: `Dia ${4 + game.claims}!`, prizes: vip ? ['VIP: 5 diamantes'] : ['1.000 coins'] };
    }, 50);
  } });
  const doc = {
    querySelector(s) {
      if (s === '.menu-topo button[data-modal="passe"]') return inGame ? opener : null;
      if (s === '#btn-passe') return null;
      if (s === '#app') return el({ classes: () => (inGame ? [] : ['hidden']) });
      if (s === '#modal') return el({ classes: () => (game.modal ? [] : ['hidden']) });
      if (s === '#modal .modal-caixa') return { dataset: { modal: game.modal } };
      if (s === '#ps-resgatar') return claimable() ? resgatar : null;
      if (s === '.ps-resgatar') return game.modal === 'passe' ? { textContent: level ? 'Volte amanhã' : 'Nível mínimo 30' } : null;
      if (s === '#ps-abrir') return abrirBox() || el({ classes: () => ['hidden'], querySelector: () => null });
      if (s === '#modal-fechar') return { click: () => { game.closedBy.push(game.modal); game.modal = null; } };
      return null;
    }
  };
  return { game, doc };
}

async function claimIn(doc) {
  const previous = global.document;
  global.document = doc;
  try { return await pageClaim(); } finally { global.document = previous; }
}

test('pega o prêmio do dia e fecha o passe que abriu', async () => {
  const { game, doc } = fakeGame();
  const result = await claimIn(doc);
  assert.deepEqual(result, { status: 'ok', title: 'Dia 5!', prizes: ['1.000 coins'] });
  assert.equal(game.claims, 1);
  assert.equal(game.modal, null);
  assert.deepEqual(game.closedBy, ['passe']);
  assert.equal(game.abrir, null);
});

test('pega também o prêmio VIP pendente do dia', async () => {
  const { game, doc } = fakeGame({ vipAfter: true });
  const result = await claimIn(doc);
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.prizes, ['1.000 coins', 'VIP: 5 diamantes']);
  assert.equal(game.claims, 2);
});

test('não abre nada sem prêmio, fora do jogo ou com outra janela do jogo aberta', async () => {
  const none = fakeGame({ ready: false });
  assert.deepEqual(await claimIn(none.doc), { status: 'nada' });
  assert.equal(none.game.modal, null);
  assert.deepEqual(await claimIn(fakeGame({ inGame: false }).doc), { status: 'fora' });
  const busy = fakeGame({ modal: 'mercado' });
  assert.deepEqual(await claimIn(busy.doc), { status: 'ocupada', modal: 'mercado' });
  assert.equal(busy.game.modal, 'mercado');
  assert.equal(busy.game.claims, 0);
});

test('passe já aberto pela pessoa continua aberto depois de pegar', async () => {
  const { game, doc } = fakeGame({ modal: 'passe' });
  const result = await claimIn(doc);
  assert.equal(result.status, 'ok');
  assert.equal(game.modal, 'passe');
});

test('informa quando o servidor não responde ou o nível não deixa', { timeout: 15000 }, async () => {
  const silent = fakeGame({ respond: false });
  const result = await claimIn(silent.doc);
  assert.equal(result.status, 'falhou');
  assert.equal(silent.game.modal, null);
  const low = fakeGame({ level: false });
  assert.deepEqual(await claimIn(low.doc), { status: 'falhou', note: 'Nível mínimo 30' });
  assert.equal(low.game.modal, null);
});

test('descreve o resultado para a barra da conta', () => {
  assert.equal(describe({ status: 'ok', title: 'Dia 7!', prizes: ['Boost de XP 2h', '3 diamantes'] }), '🎟 Dia 7: Boost de XP 2h + 3 diamantes');
  assert.equal(describe({ status: 'ok', prizes: [] }), '🎟 Passe pego');
  assert.equal(describe({ status: 'nada' }), '🎟 Passe: nada para pegar agora');
  assert.equal(describe({ status: 'falhou', note: 'Nível mínimo 30' }), '🎟 Passe não foi pego (Nível mínimo 30)');
  assert.equal(describe(null), '🎟 Passe: a página não respondeu');
});

test('conta prêmios prontos e pega em todas as contas de uma vez', async () => {
  const replies = { 0: 'pronto', 1: 'nada', 2: 'pronto', 3: 'fora' };
  const claimed = [];
  const wc = id => ({
    isDestroyed: () => false,
    executeJavaScript: async code => {
      if (code === QUERY) return replies[id];
      claimed.push(id);
      replies[id] = 'nada';
      return id === 1 ? { status: 'nada' } : { status: 'ok', title: 'Dia 3!', prizes: ['500 coins'] };
    }
  });
  const pages = [0, 1, 2, 3].map(id => ({ id, wc: wc(id) }));
  const reports = [];
  let changes = 0;
  const passe = createPasse({ pages: () => pages, changed: () => { changes++; }, report: (id, text) => reports.push([id, text]) });
  await passe.refreshAll();
  assert.deepEqual(passe.summary(), { total: 4, ready: 2, busy: false });
  assert.equal(passe.stateOf(3), 'fora');
  const running = passe.claimAll();
  assert.equal(passe.summary().busy, true);
  await assert.rejects(passe.claimAll(), /Aguarde/);
  const results = await running;
  assert.deepEqual(claimed.sort(), [0, 1, 2, 3]);
  assert.equal(results.find(r => r.id === 0).text, '🎟 Dia 3: 500 coins');
  assert.equal(results.find(r => r.id === 1).status, 'nada');
  assert.equal(reports.length, 4);
  assert.deepEqual(passe.summary(), { total: 4, ready: 0, busy: false });
  assert.ok(changes >= 3);
});

test('ignora páginas fechadas e respostas estranhas', async () => {
  const pages = [{ id: 0, wc: { isDestroyed: () => true } }, { id: 1, wc: { isDestroyed: () => false, executeJavaScript: async () => { throw new Error('x'); } } }];
  const reports = [];
  const passe = createPasse({ pages: () => pages, changed: () => {}, report: (id, text) => reports.push([id, text]) });
  await passe.refreshAll();
  assert.deepEqual(passe.summary(), { total: 2, ready: 0, busy: false });
  const results = await passe.claimAll();
  assert.deepEqual(results.map(r => r.status), ['erro', 'erro']);
  assert.deepEqual(reports.map(r => r[1]), ['🎟 Passe: a página não respondeu', '🎟 Passe: a página não respondeu']);
});

function fakePages(replies, claimResult = () => ({ status: 'ok', title: 'Dia 2!', prizes: ['200 coins'] })) {
  const claimed = [];
  const pages = Object.keys(replies).map(Number).map(id => ({ id, wc: {
    isDestroyed: () => false,
    executeJavaScript: async code => {
      if (code === QUERY) return replies[id];
      claimed.push(id);
      const result = claimResult(id);
      if (result.status === 'ok') replies[id] = 'nada';
      return result;
    }
  } }));
  return { pages, claimed };
}

test('pega sozinho só nas contas ligadas e fora da conta ampliada, e tenta de novo depois de 5 min', async () => {
  const replies = { 0: 'pronto', 1: 'pronto', 2: 'pronto', 3: 'nada' };
  let busyResult = true;
  const { pages, claimed } = fakePages(replies, id => (id === 2 && busyResult ? { status: 'ocupada', modal: 'mercado' } : { status: 'ok', title: 'Dia 2!', prizes: ['200 coins'] }));
  let clock = Date.parse('2026-12-05T13:00:00Z'); // 10:00 em Brasília
  const reports = [], history = [];
  let zoomed = 1;
  const passe = createPasse({ pages: () => pages, changed: () => {}, report: (id, text) => reports.push([id, text]), history: (id, text) => history.push([id, text]),
    auto: id => id !== 3, skip: id => id === zoomed, now: () => clock });
  await passe.refreshAll();
  assert.deepEqual(claimed, [0, 2]); // a 1 está ampliada; a 2 estava com o mercado aberto
  assert.deepEqual(reports, [[0, '🎟 Dia 2: 200 coins']]);
  assert.deepEqual(history, [[0, '🎟 Dia 2: 200 coins (sozinho).']]);
  assert.equal(passe.stateOf(0), 'nada');
  zoomed = null; busyResult = false;
  await passe.refreshAll();
  assert.deepEqual(claimed, [0, 2, 1]); // a 2 só volta a tentar depois de 5 min
  clock += 5 * 60000;
  await passe.refreshAll();
  assert.deepEqual(claimed, [0, 2, 1, 2]);
  assert.equal(passe.summary().ready, 0);
});

test('lembra às 21h das contas com o Passe de hoje parado, uma vez por dia', async () => {
  const replies = { 0: 'pronto', 1: 'nada', 2: 'pronto' };
  const { pages } = fakePages(replies);
  let clock = Date.parse('2026-12-05T23:59:00Z'); // 20:59 em Brasília
  const reminders = [];
  const passe = createPasse({ pages: () => pages, changed: () => {}, remind: ids => reminders.push(ids), now: () => clock });
  await passe.refreshAll();
  assert.deepEqual(reminders, []);
  clock += 60000; // 21:00
  await passe.refreshAll();
  assert.deepEqual(reminders, [[0, 2]]);
  await passe.refreshAll();
  assert.equal(reminders.length, 1);
  clock = Date.parse('2026-12-07T00:30:00Z'); // 21:30 do dia seguinte, tudo pego
  replies[0] = 'nada'; replies[2] = 'nada';
  await passe.refreshAll();
  assert.equal(reminders.length, 1);
});

test('pega o Passe de uma conta só (lista de diárias)', async () => {
  const replies = { 0: 'pronto', 1: 'pronto' };
  const { pages, claimed } = fakePages(replies);
  const reports = [], history = [];
  const passe = createPasse({ pages: () => pages, changed: () => {}, report: (id, text) => reports.push([id, text]), history: (id, text) => history.push([id, text]) });
  await passe.refreshAll();
  const result = await passe.claimOne(1);
  assert.deepEqual(claimed, [1]);
  assert.deepEqual(result, { id: 1, status: 'ok', text: '🎟 Dia 2: 200 coins' });
  assert.equal(passe.stateOf(1), 'nada');
  assert.equal(passe.stateOf(0), 'pronto');
  assert.deepEqual(history, [[1, '🎟 Dia 2: 200 coins.']]);
  await assert.rejects(passe.claimOne(7), /Conta fechada/);
});

// Duas contas com o prêmio do dia ficando pronto; a conta 0 demora para ser atendida (porta controlada
// pelo teste) e a 1 só seria clicada depois — é nessa espera que a pessoa muda as opções ou o app fecha.
function slowPair() {
  const replies = { 0: 'nada', 1: 'nada' };
  const claimed = [];
  let release, reachedResolve;
  const reached = new Promise(resolve => { reachedResolve = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const pages = [0, 1].map(id => ({ id, wc: {
    isDestroyed: () => false,
    executeJavaScript: async code => {
      if (code === QUERY) return replies[id];
      claimed.push(id);
      if (id === 0) { reachedResolve(); await gate; }
      const result = { status: 'ok', title: 'Dia 2!', prizes: ['200 coins'] };
      replies[id] = 'nada';
      return result;
    }
  } }));
  return { replies, pages, claimed, reached, release };
}

test('desiste da conta que ficou com o pegar sozinho desligado enquanto a anterior era atendida', async () => {
  const { replies, pages, claimed, reached, release } = slowPair();
  const autoOn = new Set([0, 1]);
  const reports = [], history = [];
  const passe = createPasse({ pages: () => pages, changed: () => {}, report: (id, text) => reports.push([id, text]),
    history: (id, text) => history.push([id, text]), auto: id => autoOn.has(id), skip: () => false });
  await passe.refreshAll();
  replies[0] = 'pronto'; replies[1] = 'pronto'; // o prêmio do dia aparece nas duas
  const running = passe.refreshAll(); // a fila sai com as duas; a 0 trava na espera
  await reached;
  autoOn.delete(1); // a pessoa desliga o pegar sozinho da 1 durante a espera
  release();
  await running;
  assert.deepEqual(claimed, [0]);
  assert.deepEqual(reports, [[0, '🎟 Dia 2: 200 coins']]);
  assert.deepEqual(history, [[0, '🎟 Dia 2: 200 coins (sozinho).']]);
  assert.equal(passe.stateOf(0), 'nada');
  assert.equal(passe.stateOf(1), 'pronto'); // ficou de fora e continua pendente
});

test('desiste da conta que ficou ampliada na hora da vez dela', async () => {
  const { replies, pages, claimed, reached, release } = slowPair();
  let zoomed = null;
  const passe = createPasse({ pages: () => pages, changed: () => {}, auto: () => true, skip: id => id === zoomed });
  await passe.refreshAll();
  replies[0] = 'pronto'; replies[1] = 'pronto';
  const running = passe.refreshAll();
  await reached;
  zoomed = 1; // a pessoa amplia a conta 1 durante a espera
  release();
  await running;
  assert.deepEqual(claimed, [0]);
  assert.equal(passe.stateOf(1), 'pronto');
});

test('desiste da conta desativada na hora da vez dela', async () => {
  const { replies, pages, claimed, reached, release } = slowPair();
  const alive = new Set([0, 1]);
  const reports = [], history = [];
  const passe = createPasse({ pages: () => pages.filter(p => alive.has(p.id)), changed: () => {},
    report: (id, text) => reports.push([id, text]), history: (id, text) => history.push([id, text]),
    auto: id => alive.has(id), skip: () => false });
  await passe.refreshAll();
  replies[0] = 'pronto'; replies[1] = 'pronto';
  const running = passe.refreshAll();
  await reached;
  alive.delete(1); // a conta 1 é desativada durante a espera: opção desliga e a página sai da lista
  release();
  await running;
  assert.deepEqual(claimed, [0]);
  assert.deepEqual(reports, [[0, '🎟 Dia 2: 200 coins']]);
  assert.deepEqual(history, [[0, '🎟 Dia 2: 200 coins (sozinho).']]);
});

test('desiste da conta quando o app começa a fechar na hora da vez dela', async () => {
  const { replies, pages, claimed, reached, release } = slowPair();
  let closing = false;
  const reports = [];
  const passe = createPasse({ pages: () => (closing ? [] : pages), changed: () => {}, report: (id, text) => reports.push([id, text]),
    history: () => {}, auto: () => true, skip: () => false });
  await passe.refreshAll();
  replies[0] = 'pronto'; replies[1] = 'pronto';
  const running = passe.refreshAll();
  await reached;
  closing = true; // o fechamento esvazia a fila de páginas durante a espera
  release();
  await running;
  assert.deepEqual(claimed, [0]);
  assert.deepEqual(reports, [[0, '🎟 Dia 2: 200 coins']]);
});