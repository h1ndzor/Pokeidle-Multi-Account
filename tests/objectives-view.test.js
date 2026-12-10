// Verifica objetivos com DOM que rejeita HTML e estilos inline.
const test = require('node:test');
const assert = require('node:assert/strict');
const { nextResets } = require('../src/objectives');
const { countdown, createObjectivesView } = require('../src/objectives-view');
for (const [ms, expected] of [[-1, 'agora'], [0, 'agora'], [1, 'menos de 1 min'], [59999, 'menos de 1 min'], [60000, '1 min'], [720000, '12 min'], [11100000, '3 h 05 min'], [187200000, '2 d 4 h']]) test(`contagem em ${ms} milissegundos`, () => assert.equal(countdown(ms), expected));
function setup(items = []) {
  class Element {
    constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this.value = ''; this.style = { setProperty() { throw Error('proibido'); } }; }
    set innerHTML(_) { throw Error('proibido'); }
    set outerHTML(_) { throw Error('proibido'); }
    insertAdjacentHTML() { throw Error('proibido'); }
    setAttribute(key, value) { if (key === 'style') throw Error('proibido'); this.attrs[key] = value; }
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = nodes; }
  }
  const document = { createElement: tag => new Element(tag) };
  const root = document.createElement('div'), calls = [];
  const view = createObjectivesView({ document, icons: { createIcon: () => document.createElement('svg') }, onAdd: (...args) => calls.push(args), onToggle: (...args) => calls.push(args), onRemove: (...args) => calls.push(args) });
  view.render({ root, view: { items, done: 1, total: items.length }, period: 'diaria' });
  const all = node => [node, ...node.children.flatMap(all)];
  return { root, calls, view, nodes: () => all(root), find: tag => all(root).find(n => n.tag === tag) };
}
const own = { id: 'a', text: '<img src=x onerror=alert(1)>', own: true, done: true };
test('checkbox reflete conclusão', () => assert.equal(setup([own]).find('input').checked, true));
test('alternar envia identificador e estado', () => { const s = setup([own]); const c = s.find('input'); c.checked = false; c.onchange(); assert.deepEqual(s.calls, [['a', false]]); });
test('remover envia identificador com nome acessível', () => { const s = setup([own]); const b = s.find('button'); assert.equal(b.attrs['aria-label'], 'Remover objetivo: ' + own.text); b.onclick(); assert.deepEqual(s.calls, [['a']]); });
test('texto malicioso permanece texto', () => assert.ok(setup([own]).nodes().some(n => n.textContent === own.text)));
test('automático completo não oferece checkbox', () => { const s = setup([{ id: 'torre', text: 'Torre', done: 2, total: 2, complete: true }]); assert.equal(s.find('li').className, 'objectives-item complete'); assert.equal(s.nodes().filter(n => n.type === 'checkbox').length, 0); assert.ok(s.nodes().some(n => n.textContent === '2/2')); });
test('progresso possui valor e máximo', () => { const s = setup([own, own]); assert.equal(s.find('progress').attrs.value, '1'); assert.equal(s.find('progress').attrs.max, '2'); });
test('máximo vazio nunca é zero', () => assert.equal(setup().find('progress').attrs.max, '1'));
test('vazio orienta inclusão', () => assert.ok(setup().nodes().some(n => n.textContent === 'Nenhum objetivo ainda. Adicione o primeiro abaixo.')));
for (const trigger of ['Enter', 'clique']) test(`formulário por ${trigger} apara e limpa texto`, () => { const s = setup(); const input = s.find('input'); input.value = '  tarefa  '; assert.equal(s.find('button').type, 'submit'); s.find('form').onsubmit({ preventDefault() {} }); assert.deepEqual(s.calls, [['tarefa', 'diaria']]); assert.equal(input.value, ''); assert.equal(input.attrs.maxlength, '80'); });
test('formulário ignora espaços', () => { const s = setup(); s.find('input').value = ' '; s.find('form').onsubmit({ preventDefault() {} }); assert.deepEqual(s.calls, []); });
test('reinícios exibem domingo à meia-noite e contagem semanal em Brasília', () => {
  const s = setup(); const now = Date.parse('2026-12-05T23:00:00-03:00');
  s.view.renderResets({ root: s.root, resets: nextResets(now), now });
  const nodes = s.nodes();
  assert.deepEqual(nodes.filter(n => n.tag === 'time').map(n => n.textContent), ['dom., 00:00', 'dom., 00:00', 'dom., 18:00']);
  assert.deepEqual(nodes.filter(n => n.tag === 'small').map(n => n.textContent), ['(horário da virada semanal a confirmar no jogo)']);
  const weeklyRow = nodes.find(n => n.tag === 'li' && n.children[0].textContent === 'Virada semanal');
  assert.equal(weeklyRow.children[1].textContent, '1 h 00 min');
});

test('tarefas próprias e automáticas ocupam listas distintas', () => { const s = setup([own, { text: 'Torre', done: 0, total: 2 }]); const lists = s.nodes().filter(n => n.tag === 'ul'); assert.deepEqual(lists.map(n => n.children.length), [1, 1]); assert.equal(lists[1].children[0].children[0].tag, 'label'); });
