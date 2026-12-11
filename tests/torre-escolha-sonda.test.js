const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { nextPanel, probePanels } = require('../src/torre-escolha-sonda');

test('sonda distingue arte nova da raiz reutilizada e espera o loot sem clicar', async () => {
  let visible = false, art, changed;
  const make = () => ({ classList: { contains: c => c.endsWith('comum') }, querySelectorAll: () => [] });
  const root = { matches: () => visible, querySelector: s => s.includes('prazo') ? { textContent: 'Pick an option and confirm. You have 12 s; private' } : art };
  const ctx = vm.createContext({ location: { origin: 'https://pokeidle.io' }, document: { querySelector: () => root },
    MutationObserver: class { constructor(cb) { changed = cb; } observe() {} disconnect() {} } });
  const next = () => vm.runInContext('(' + nextPanel + ')()', ctx);
  const first = next();
  visible = true; art = make(); changed();
  assert.equal((await first).segundos, 12);
  const second = next(); changed(); art = make(); changed(); assert.equal((await second).tipo, 'comum');
});

test('registro usa somente tipos permitidos e presença booleana', async () => {
  const entries = [];
  await probePanels({ current: () => !entries.length, fields: () => ({ andar: true, ate: 'privado' }),
    read: () => ({ tipo: 'privado', cartoes: 'privado', alvos: 2 }), log: (...args) => entries.push(args) });
  assert.equal(entries.length, 1);
  assert.doesNotMatch(entries[0][1], /privado/);
  assert.match(entries[0][1], /andar=true ate=false.*alvos=2; segundos=\?/);
});
