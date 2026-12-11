const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { script } = require('../src/torre-escolha-dom');

// Cada seletor implementado aponta para objetos com identidade estável, inclusive o OK reutilizado.
function fixture(boss = false) {
  const nodes = new Map(), events = {}, clicks = [];
  const node = name => {
    const map = new Map();
    const e = { map, classList: { contains: () => false }, getClientRects: () => [{}],
      getBoundingClientRect: () => ({ x: nodes.size, y: 0, width: 2, height: 2 }), contains: t => t === e,
      querySelectorAll: s => map.get(s) || [], querySelector: s => e.querySelectorAll(s)[0] ?? null };
    const n = nodes.size; e.getBoundingClientRect = () => ({ x: n, y: 0, width: 2, height: 2 }); nodes.set(n, e); return e;
  };
  const put = (el, s, ...v) => el.map.set(s, v);
  const document = node(), root = node(), art = node(), ok = node(), lead = node(), prazo = node();
  const selector = '#recompensa.rc-torre-escolha[aria-hidden="false"]:not(.hidden)';
  const show = () => put(document, selector, root);
  let hit = true;
  document.elementFromPoint = x => hit ? nodes.get(x - 1) : null;
  document.addEventListener = (n, fn) => events[n] = fn;
  root.matches = () => document.querySelector(selector) === root;
  put(document, '#recompensa', root); put(root, '#rc-arte .trr-esc', art); put(root, 'button#rc-ok', ok);
  lead.textContent = boss ? 'Chefe derrotado! Andar 10 limpo' : 'Floor 10 cleared';
  prazo.textContent = 'Você tem 10 s; sem confirmar, fica: dano.';
  put(root, '#rc-lead', lead); put(root, '.trr-esc-prazo', prazo);
  art.classList.contains = c => c === (boss ? 'trr-esc-chefe' : 'trr-esc-comum');
  const cards = {};
  for (const op of (boss ? ['cura','aoe','reviver'] : ['dano','defesa'])) {
    const c = node(), btn = node();
    cards[op] = { c, btn };
    put(art, '.trr-esc-op[data-op="' + op + '"]', c);
    const targeted = ['aoe','reviver'].includes(op);
    const sel = targeted ? 'button.trr-esc-pk[data-pk="11"]' : 'button.trr-esc-bt';
    put(c, sel, btn);
    if (targeted) { const other = node(); btn.title = other.title = 'Mesmo nome'; put(c, 'button.trr-esc-pk[data-pk="12"]', other); }
    const mark = () => {
      put(art, '.trr-esc-op.sel', c); put(art, 'button[aria-pressed="true"]', btn);
      if (targeted) put(art, '.trr-esc-pk.sel', btn);
    };
    btn.click = () => { clicks.push(op); mark(); };
    if (op === (boss ? 'cura' : 'dano')) mark();
  }
  ok.click = () => clicks.push('ok');
  const ctx = vm.createContext({ document, location: { origin: 'https://pokeidle.io', pathname: '/app' }, window: {},
    MutationObserver: class { observe() {} disconnect() {} }, getComputedStyle: () => ({ visibility: 'visible' }),
    setTimeout, clearTimeout, Date: { now: () => 1000 } });
  const call = (m, p) => vm.runInContext(script(m, p), ctx);
  call('instalar'); show();
  const args = { token: 3, tipo: boss ? 'chefe' : 'comum', andar: 10, ate: 11000, offset: 0, sent: 1000, error: 200, op: boss ? 'aoe' : 'defesa', id: 11 };
  return { hold: () => call('esperar', { token: 3, timeout: 10 }), act: p => call('agir', { ...args, ...p }), clicks, lead, prazo,
    cards, art, root, human: () => events.pointerdown({ isTrusted: true }), cover: () => { hit = false; }, put };
}
test('ação síncrona: alvo por ID apesar dos homônimos; padrão só confirma', async () => {
  const a = fixture(true); await a.hold(); assert.equal(a.act(), 'ok'); assert.deepEqual(a.clicks, ['aoe','ok']);
  const b = fixture(); await b.hold(); assert.equal(b.act({ op: 'dano' }), 'ok'); assert.deepEqual(b.clicks, ['ok']);
});
test('impressão digital, alvo, seleção, topo e interação humana falham antes de marcar', async () => {
  for (const mutate of [a => { a.lead.textContent = 'Floor 11 cleared'; }, a => { a.prazo.textContent = 'restam 2 s;'; },
    a => a.human(), a => a.cover(), a => a.put(a.art, '.trr-esc-op.sel', a.cards.aoe.c),
    a => a.put(a.cards.aoe.c, 'button.trr-esc-pk[data-pk="11"]', a.cards.aoe.btn, a.cards.aoe.btn)]) {
    const a = fixture(true); await a.hold(); mutate(a); assert.notEqual(a.act(), 'ok'); assert.deepEqual(a.clicks, []);
  }
  for (const p of [{ tipo: 'chefe' }, { ate: 2000 }, { op: 'inexistente' }]) {
    const a = fixture(); await a.hold(); assert.notEqual(a.act(p), 'ok'); assert.deepEqual(a.clicks, []);
  }
});
test('troca de arte dentro do handler não confirma, não desfaz e não repete', async () => {
  const a = fixture(); await a.hold(); const btn = a.cards.defesa.btn, mark = btn.click;
  btn.click = () => { mark(); a.put(a.root, '#rc-arte .trr-esc', {}); };
  assert.equal(a.act(), 'incerta'); assert.notEqual(a.act(), 'ok'); assert.deepEqual(a.clicks, ['defesa']);
});
