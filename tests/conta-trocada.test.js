// Resposta de uma página antiga (conta trocada ou desativada durante a espera): nunca é gravada na conta nova, nem faz a conta nova
// receber clique, no Passe e no ULTRA. As páginas são de mentira e o teste decide quando cada resposta chega.
const { test: run } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createPasse, QUERY } = require('../src/passe');
const { createUltra } = require('../src/ultra');

const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(resolve => setImmediate(resolve)); };
const test = (name, body) => run(name, { timeout: 5000 }, body); // Resposta que nunca chega vira falha, não espera sem fim.
const PRIZE = { status: 'ok', title: 'Dia 5!', prizes: ['300 coins'] };
function fakePage(name) {
  const page = { name, asked: [], waiting: [], isDestroyed: () => false,
    executeJavaScript(code) {
      page.asked.push(code === QUERY || code.startsWith('(() =>') ? 'consulta' : 'clique');
      return new Promise((resolve, reject) => page.waiting.push({ resolve, reject }));
    } };
  return page;
}
// Como o main.js: desativar chama forget e tira a página; ativar de novo põe outra página no mesmo número.
function world(count) {
  const slots = Array.from({ length: count }, (_, id) => fakePage('antiga ' + id)), notes = [], auto = new Set(), shown = [];
  let closing = false;
  const pages = () => closing ? [] : slots.map((wc, id) => ({ id, wc })).filter(page => page.wc);
  const passe = createPasse({ pages, changed: () => shown.push(passe.summary().busy), report: (id, text) => notes.push(['linha', id, text]), history: (id, text) => notes.push(['histórico', id, text]),
    auto: id => auto.has(id), now: () => Date.parse('2026-12-05T13:00:00Z') });
  const ultra = createUltra({ pages, changed() {}, later: () => null });
  const disable = id => { passe.forget(id); ultra.forget(id); slots[id] = null; };
  return { slots, notes, auto, shown, passe, ultra, disable, close: () => { closing = true; }, reopen: () => { closing = false; },
    swap(id) { disable(id); return (slots[id] = fakePage('nova ' + id)); } };
}
const answer = async (page, value) => { page.waiting.shift().resolve(value); await settle(); };

for (const [name, start] of [['uma conta', w => w.passe.claimOne(0)], ['todas as contas', w => w.passe.claimAll()]]) {
  test('Passe, botão de ' + name + ': o prêmio da página antiga não aparece na linha nem no histórico da conta nova', async () => {
    const w = world(1), old = w.slots[0], running = start(w);
    await settle();
    const fresh = w.swap(0);
    await answer(old, PRIZE);
    await answer(old, 'pronto').catch(() => {}); // Só existe se a página antiga ainda for consultada.
    for (const query of fresh.waiting.splice(0)) query.resolve('nada');
    const result = [await running].flat()[0];
    assert.deepEqual(w.notes, []);
    assert.equal(result.status, 'erro', 'quem pediu não recebe o prêmio da outra página como se fosse desta');
    assert.deepEqual(old.asked, ['clique'], 'a página antiga não é mais consultada');
    assert.ok(!fresh.asked.includes('clique'));
    assert.notEqual(w.passe.stateOf(0), 'pronto');
    assert.equal(w.passe.summary().busy, false, 'as outras contas voltam a poder pegar');
    assert.equal(w.shown.at(-1), false, 'e a tela fica sabendo');
  });
}

test('Passe sozinho: a troca durante o clique não anota nada na conta nova', async () => {
  const w = world(1), old = w.slots[0];
  w.auto.add(0);
  const running = w.passe.refreshAll();
  await answer(old, 'pronto');
  assert.deepEqual(old.asked, ['consulta', 'clique']);
  w.swap(0);
  await answer(old, PRIZE);
  assert.deepEqual(w.notes, []);
  assert.deepEqual(old.asked, ['consulta', 'clique']);
  await running;
  assert.equal(w.passe.stateOf(0), 'unknown');
});

test('Passe: a consulta antiga "pronto" não vira estado da conta nova nem faz ela receber o clique', async () => {
  const w = world(2), old = w.slots[0];
  w.auto.add(0);
  const running = w.passe.refreshAll();
  await settle();
  const fresh = w.swap(0);
  await answer(old, 'pronto');
  await answer(w.slots[1], 'nada');
  assert.equal(w.passe.stateOf(0), 'unknown');
  assert.deepEqual(fresh.asked, []);
  await running;
  assert.equal(w.passe.summary().ready, 0);
  assert.equal(w.passe.stateOf(1), 'nada', 'a conta que não mudou continua valendo');
});

test('Passe: a resposta antiga que chega por último não apaga a da conta nova', async () => {
  const w = world(1), old = w.slots[0], before = w.passe.refreshAll();
  await settle();
  const fresh = w.swap(0), after = w.passe.refreshAll();
  await answer(fresh, 'nada');
  await answer(old, 'pronto');
  await Promise.all([before, after]);
  assert.equal(w.passe.stateOf(0), 'nada');
});

test('Passe: conta só desativada também não recebe nada, e o que ficou não passa para a próxima página', async () => {
  const w = world(1), old = w.slots[0], running = w.passe.claimOne(0);
  await settle();
  w.disable(0);
  await answer(old, PRIZE);
  assert.deepEqual(w.notes, []);
  await running;
  w.slots[0] = fakePage('nova');
  assert.equal(w.passe.stateOf(0), 'unknown');
});

test('troca sem aviso (forget): o estado de uma página não vale para outra, no Passe e no ULTRA', async () => {
  const w = world(1), old = w.slots[0];
  const first = [w.passe.refreshAll(), w.ultra.refreshAll()];
  await settle();
  old.waiting.shift().resolve('pronto'); old.waiting.shift().resolve({ on: true, saved: true });
  await Promise.all(first);
  assert.deepEqual([w.passe.stateOf(0), w.ultra.stateOf(0)], ['pronto', 'on']);
  const fresh = w.slots[0] = fakePage('nova');
  w.auto.add(0);
  assert.deepEqual([w.passe.stateOf(0), w.ultra.stateOf(0), w.passe.summary().ready, w.ultra.summary().on], ['unknown', 'unknown', 0, 0]);
  const running = w.passe.refreshAll();
  await settle();
  fresh.waiting.shift().reject(new Error('carregando')); // A consulta da página nova falha: sem resposta dela, sem clique.
  await running;
  assert.deepEqual(fresh.asked, ['consulta']);
});

test('troca sem aviso (forget) no meio da espera: a resposta também é descartada', async () => {
  const w = world(1), old = w.slots[0], running = w.passe.claimOne(0);
  await settle();
  w.slots[0] = fakePage('nova');
  await answer(old, PRIZE);
  assert.deepEqual(w.notes, []);
  await running;
});

test('Passe: app fechando não é troca de conta; o prêmio pego nesse meio tempo continua anotado se o fechamento for cancelado', async () => {
  const w = world(1), page = w.slots[0], running = w.passe.claimOne(0);
  await settle();
  w.close();
  await answer(page, PRIZE);
  await answer(page, 'nada');
  await running;
  w.reopen();
  assert.deepEqual(w.notes.map(note => note.slice(0, 2)), [['linha', 0], ['histórico', 0]]);
  assert.equal(w.passe.stateOf(0), 'nada');
});

test('ULTRA: resposta da página antiga não marca a conta nova como ligada, e a página que saiu da fila não recebe clique', async () => {
  const w = world(2), [first, second] = w.slots, running = w.ultra.apply(true);
  await settle();
  const fresh = [w.swap(0), w.swap(1)];
  await answer(first, 'on');
  assert.deepEqual([w.ultra.stateOf(0), w.ultra.stateOf(1)], ['unknown', 'unknown']);
  assert.deepEqual(second.asked, [], 'a conta trocada antes da vez dela fica de fora');
  for (const page of fresh) { assert.ok(!page.asked.includes('clique')); for (const query of page.waiting.splice(0)) query.resolve({ on: false, saved: false }); }
  await running;
  assert.deepEqual(w.ultra.summary(), { total: 2, on: 0, saved: 0, busy: false });
});

test('ULTRA: o clique respondido tarde não apaga o estado da conta nova nem marca a conta desativada', async () => {
  const w = world(1), old = w.slots[0], running = w.ultra.apply(true);
  await settle();
  const fresh = w.swap(0), after = w.ultra.refreshAll();
  await answer(fresh, { on: false, saved: false });
  await after;
  await answer(old, 'on');
  assert.equal(w.ultra.stateOf(0), 'off');
  await answer(fresh, { on: false, saved: false });
  await running;
  const again = w.ultra.refreshAll();
  await settle();
  w.disable(0);
  await answer(fresh, { on: true, saved: true });
  await again;
  assert.equal(w.ultra.stateOf(0), 'unknown');
});

test('ULTRA: consulta antiga não vira estado da conta nova, mesmo chegando depois da resposta dela', async () => {
  const w = world(1), old = w.slots[0], before = w.ultra.refreshAll();
  await settle();
  const fresh = w.swap(0), after = w.ultra.refreshAll();
  await answer(fresh, { on: false, saved: false });
  await answer(old, { on: true, saved: true });
  await Promise.all([before, after]);
  assert.equal(w.ultra.stateOf(0), 'off');
});

test('no processo principal, desativar a conta avisa o Passe e o ULTRA antes de fechar a página', () => {
  const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
  const close = main.indexOf('old.view.webContents.close();'), block = main.slice(main.lastIndexOf('} else {', close), close);
  assert.ok(close > 0);
  assert.match(block, /ultra\.forget\(id\); passe\.forget\(id\);/);
});
