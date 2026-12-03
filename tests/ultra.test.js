const { test } = require('node:test');
const assert = require('node:assert/strict');
const { pageAction, createUltra } = require('../src/ultra');

// Página falsa com os mesmos controles do jogo: #btn-config abre as Configurações, #cfg-ultra alterna a escolha
// (e só troca a tela se a conta estiver pronta), #ultra-sair volta ao jogo.
function fakeGame({ inGame = true, stored = null, ready = true } = {}) {
  const storage = new Map(stored === null ? [] : [['cfg-ultra', stored]]);
  const classes = new Set(stored === '1' && ready && inGame ? ['modo-ultra'] : []);
  const clicks = [];
  let modal = false;
  const page = {
    storage, classes, clicks,
    document: {
      documentElement: { classList: { contains: name => classes.has(name) } },
      querySelector(selector) {
        if (selector === '#app') return { classList: { contains: name => name === 'hidden' && !inGame } };
        if (selector === '#btn-config') return { offsetParent: inGame ? {} : null, click() { clicks.push('config'); modal = true; } };
        if (selector === '#cfg-ultra') return modal ? { click() {
          clicks.push('toggle');
          const on = storage.get('cfg-ultra') !== '1';
          storage.set('cfg-ultra', on ? '1' : '0');
          if (on && ready) classes.add('modo-ultra'); else classes.delete('modo-ultra');
          if (on) modal = false;
        } } : null;
        if (selector === '#ultra-sair') return classes.has('modo-ultra') ? { click() { clicks.push('sair'); storage.set('cfg-ultra', '0'); classes.delete('modo-ultra'); } } : null;
        return null;
      }
    },
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, String(value)) }
  };
  return page;
}
// Troca document/localStorage globais sem ler os originais: no Node 24, ler globalThis.localStorage emite um aviso.
async function inPage(page, fn) {
  const saved = ['document', 'localStorage'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  for (const [key] of saved) Object.defineProperty(globalThis, key, { value: page[key], configurable: true, writable: true });
  try { return await fn(); }
  finally { for (const [key, descriptor] of saved) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; } }
}

test('no jogo, liga pelo interruptor do próprio jogo', async () => {
  const page = fakeGame();
  assert.equal(await inPage(page, () => pageAction(true)), 'on');
  assert.deepEqual(page.clicks, ['config', 'toggle']);
  assert.equal(page.storage.get('cfg-ultra'), '1');
});
test('fora do jogo só deixa a escolha salva', async () => {
  const page = fakeGame({ inGame: false });
  assert.equal(await inPage(page, () => pageAction(true)), 'saved');
  assert.deepEqual(page.clicks, []);
  assert.equal(page.storage.get('cfg-ultra'), '1');
});
test('não clica de novo quando já está ligado ou já escolhido', async () => {
  const on = fakeGame({ stored: '1' });
  assert.equal(await inPage(on, () => pageAction(true)), 'on');
  const waiting = fakeGame({ stored: '1', ready: false });
  assert.equal(await inPage(waiting, () => pageAction(true)), 'saved');
  assert.deepEqual([...on.clicks, ...waiting.clicks], []); // clicar desligaria o interruptor
});
test('desliga pelo "Voltar ao jogo" e apaga a escolha pendente', async () => {
  const on = fakeGame({ stored: '1' });
  assert.equal(await inPage(on, () => pageAction(false)), 'off');
  assert.deepEqual(on.clicks, ['sair']);
  const pending = fakeGame({ stored: '1', inGame: false });
  assert.equal(await inPage(pending, () => pageAction(false)), 'off');
  assert.equal(pending.storage.get('cfg-ultra'), '0');
  const never = fakeGame();
  assert.equal(await inPage(never, () => pageAction(false)), 'off');
  assert.equal(never.storage.has('cfg-ultra'), false); // não cria escolha onde não havia
});

function fakeAccounts(configs) {
  const games = configs.map(fakeGame);
  const pages = games.map((game, id) => ({ id, wc: {
    isDestroyed: () => false,
    executeJavaScript: code => inPage(game, () => (0, eval)(code))
  } }));
  return { games, pages };
}
test('o botão liga em todas e, com todas ligadas, desliga em todas', async () => {
  const { games, pages } = fakeAccounts([{}, { inGame: false }, { stored: '1' }, {}]);
  let changes = 0;
  const ultra = createUltra({ pages: () => pages, changed: () => changes++, later: () => null });
  await ultra.refreshAll();
  assert.deepEqual(ultra.summary(), { total: 4, on: 1, saved: 0, busy: false });
  assert.deepEqual(await ultra.toggle(), { total: 4, on: 3, saved: 1, busy: false });
  assert.equal(ultra.stateOf(1), 'saved');
  assert.deepEqual(await ultra.toggle(), { total: 4, on: 0, saved: 0, busy: false });
  assert.ok(games.every(game => !game.classes.has('modo-ultra')));
  assert.ok(changes > 0);
});
test('conta que some da lista sai da contagem; página com erro não quebra', async () => {
  const { pages } = fakeAccounts([{ stored: '1' }, {}]);
  pages[1].wc.executeJavaScript = async () => { throw new Error('página fechada'); };
  let active = pages;
  const ultra = createUltra({ pages: () => active, changed: () => {}, later: () => null });
  await ultra.refreshAll();
  assert.deepEqual(ultra.summary(), { total: 2, on: 1, saved: 0, busy: false });
  active = [pages[0]];
  await ultra.refreshAll();
  assert.deepEqual(ultra.summary(), { total: 1, on: 1, saved: 0, busy: false });
});
