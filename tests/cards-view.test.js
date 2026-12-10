// DOM estrito impede interpretação de marcação e estilos fora da cor permitida.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createCardView } = require('../src/cards-view');
const format = require('../src/format');
function setup(extra = {}) {
  const node = tag => {
    const n = { tag, children: [], attrs: {}, textContent: '', className: '',
      append(...items) { this.children.push(...items); },
      replaceChildren(...items) { this.children = items; },
      setAttribute(key, value) { assert.notEqual(key, 'style'); this.attrs[key] = value; },
      style: { setProperty(key) { assert.equal(key, '--account-color'); } },
      insertAdjacentHTML() { throw Error('proibido'); } };
    for (const key of ['innerHTML', 'outerHTML']) Object.defineProperty(n, key, { set() { throw Error('proibido'); } });
    return n;
  };
  const root = node('main'), calls = [];
  const document = { querySelector: () => root, createElement: node, createElementNS: (_, tag) => node(tag) };
  const view = createCardView({ document, format, onFocus: id => calls.push(id) });
  const card = { id: 7, name: 'Ash', color: '#123456', pulse: 'ok', xpH: 123456, goldH: 98765, kills: 5, captures: 4, shinies: 3, drops: 2, memoryMb: 50, memoryPct: 25, ...extra };
  view.render([card]);
  const all = () => {
    const walk = n => [n, ...n.children.flatMap(walk)];
    return walk(root);
  };
  const find = cls => all().find(n => n.className === cls);
  return { root, calls, view, card, all, find };
}
test('nome malicioso permanece texto literal', () => {
  const name = '<img src=x onerror=alert(1)>';
  const s = setup({ name, problem: name });
  assert.equal(s.find('card-name').textContent, '08 · ' + name);
  assert.equal(s.find('problem').textContent, name);
  assert.equal(s.all().some(n => n.tag === 'img'), false);
});
for (const pulse of ['ok', 'slow', 'problem', 'busy', 'waiting']) test('classe de pulso ' + pulse, () => {
  assert.equal(setup({ pulse }).root.children[0].className, 'card pulse-' + pulse);
});
test('heróis abreviam e mantêm título completo', () => {
  const numbers = setup().all().filter(n => n.className === 'number');
  assert.equal(numbers[0].textContent, format.compact(123456));
  assert.equal(numbers[0].attrs.title, format.full(123456));
  assert.equal(numbers[1].attrs.title, format.full(98765));
});
test('botão nativo chama foco com id', () => {
  const s = setup();
  assert.equal(s.root.children[0].tag, 'button');
  assert.equal(s.root.children[0].type, 'button');
  s.root.children[0].onclick();
  assert.deepEqual(s.calls, [7]);
});
test('espera mostra somente nome e mensagem', () => {
  const s = setup({ pulse: 'waiting' });
  assert.equal(s.find('waiting-text').textContent, 'Aguardando dados…');
  assert.equal(s.find('heroes'), undefined);
  assert.equal(s.find('card-footer'), undefined);
});
test('faixa só aparece com problema', () => {
  assert.equal(setup().find('problem'), undefined);
  assert.equal(setup({ problem: 'Erro' }).find('problem').textContent, 'Erro');
});
test('voto aparece apenas quando disponível', () => {
  assert.equal(setup().find('vote'), undefined);
  assert.equal(setup({ vote: true }).find('vote').textContent, 'Voto disponível');
});
test('memória usa atributos SVG e informa indisponibilidade', () => {
  for (const pct of [0, 25, 100, null]) {
    const s = setup({ memoryPct: pct });
    const svg = s.all().find(n => n.attrs.class === 'memory-ring');
    assert.equal(svg.children[1].attrs['stroke-dasharray'], (pct ?? 0) + ' 100');
    assert.equal(s.find('memory-text').textContent, pct === null ? 'indisponível' : '50 MB');
  }
});
test('render substitui cartões sem acumular', () => {
  const s = setup();
  s.view.render([s.card, s.card]);
  assert.equal(s.root.children.length, 2);
  s.view.render([]);
  assert.equal(s.root.children.length, 0);
});
