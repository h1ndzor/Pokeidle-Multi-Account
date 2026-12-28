// Resposta de uma página antiga (conta trocada ou desativada durante a espera): nunca é gravada na conta nova.
// As páginas são de mentira e o teste decide quando cada resposta chega.
const { test: run } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createPasse, QUERY } = require('../src/passe');

const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(resolve => setImmediate(resolve)); };
const test = (name, body) => run(name, { timeout: 5000 }, body); // Resposta que nunca chega vira falha, não espera sem fim.
function fakePage(name) {
  const page = { name, asked: [], waiting: [], isDestroyed: () => false,
    executeJavaScript(code) { page.asked.push(code); return new Promise((resolve, reject) => page.waiting.push({ resolve, reject })); } };
  return page;
}
// Como o main.js: desativar chama forget e tira a página; ativar de novo põe outra página no mesmo número.
function world(count) {
  const slots = Array.from({ length: count }, (_, id) => fakePage('antiga ' + id));
  const pages = () => slots.map((wc, id) => ({ id, wc })).filter(page => page.wc);
  const passe = createPasse({ pages, changed() {}, now: () => Date.parse('2026-12-05T13:00:00Z') });
  const disable = id => { passe.forget(id); slots[id] = null; };
  return { slots, passe, disable, swap(id) { disable(id); return (slots[id] = fakePage('nova ' + id)); } };
}
const answer = async (page, value) => { page.waiting.shift().resolve(value); await settle(); };

test('a consulta antiga não vira estado da conta nova; a conta que não mudou continua valendo', async () => {
  const w = world(2), old = w.slots[0], running = w.passe.refreshAll();
  await settle();
  const fresh = w.swap(0);
  await answer(old, 'pronto'); await answer(w.slots[1], 'nada');
  await running;
  assert.deepEqual([w.passe.stateOf(0), w.passe.stateOf(1), fresh.asked], ['unknown', 'nada', []]);
});

test('a resposta antiga que chega por último não apaga a da conta nova', async () => {
  const w = world(1), old = w.slots[0], before = w.passe.refreshAll();
  await settle();
  const fresh = w.swap(0), after = w.passe.refreshAll();
  await answer(fresh, 'nada'); await answer(old, 'pronto');
  await Promise.all([before, after]);
  assert.equal(w.passe.stateOf(0), 'nada');
});

test('troca sem aviso (forget): o estado de uma página não vale para outra, e só a leitura é pedida', async () => {
  const w = world(1), first = w.passe.refreshAll();
  await settle();
  await answer(w.slots[0], 'pronto'); await first;
  assert.equal(w.passe.stateOf(0), 'pronto');
  const old = w.slots[0], fresh = w.slots[0] = fakePage('nova');
  assert.equal(w.passe.stateOf(0), 'unknown');
  const running = w.passe.refreshAll();
  await settle();
  fresh.waiting.shift().reject(new Error('carregando'));
  await running;
  assert.deepEqual([old.asked, fresh.asked], [[QUERY], [QUERY]]);
});

test('no processo principal, desativar a conta avisa o Passe e a Torre do dia antes de fechar a página', () => {
  const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
  const close = main.indexOf('old.view.webContents.close();'), block = main.slice(main.lastIndexOf('} else {', close), close);
  assert.ok(close > 0);
  assert.match(block, /passe\.forget\(id\); monitor\.forget\(id\); torreDia\.forget\(id\);/);
});
