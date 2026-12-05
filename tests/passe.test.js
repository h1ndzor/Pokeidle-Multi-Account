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
