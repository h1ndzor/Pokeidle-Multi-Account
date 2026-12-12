// Testa o histórico e impede APIs inseguras no DOM de mentira.
const test = require('node:test');
const assert = require('node:assert/strict');
const a = require('../src/activity');
const item = (at, type = 'shiny') => ({ at, type, text: 'aviso', account: 0 });
test('junta em ordem decrescente', () => assert.deepEqual(a.merge([item(1)], [item(2)]).map(x => x.at), [2, 1]));
test('descarta entradas inválidas', () => assert.equal(a.merge([null, {}, { at: '1', text: '' }, { at: Infinity, text: '' }, { at: 1 }, item(0)]).length, 1));
test('limita aos 150 mais novos', () => { const result = a.merge(Array.from({ length: 200 }, (_, i) => item(i))); assert.equal(result.length, 150); assert.equal(result[149].at, 50); });
const all = ['shiny', 'p5', 'drop', 'sniper', 'quedas', 'lenta', 'memoria', 'reminders', 'lives', 'kick', 'desconhecido'].map((type, i) => item(i, type));
for (const [id, n] of Object.entries({ todos: 11, jogo: 4, contas: 3, app: 2, farming: 2, desconhecido: 11 })) test(`filtra ${id}`, () => assert.equal(a.filterItems(all, id).length, n));
test('conta por filtro', () => assert.deepEqual(a.counts(all), { todos: 11, jogo: 4, contas: 3, app: 2, farming: 2 }));
test('agrupa hoje ontem e data antiga', () => {
  const now = Date.parse('2026-12-09T12:00:00Z');
  assert.deepEqual(a.groupByDay([item(now), item(now - 86400000), item(now - 172800000)], { now, timeZone: 'UTC' }).map(g => g.label), ['Hoje', 'Ontem', '07/12']);
});
test('respeita meia-noite de São Paulo', () => {
  const now = Date.parse('2026-12-09T03:01:00Z');
  assert.deepEqual(a.groupByDay([item(now), item(now - 120000)], { now, timeZone: 'America/Sao_Paulo' }).map(g => g.label), ['Hoje', 'Ontem']);
});
test('novidades são estritamente posteriores', () => assert.equal(a.newCount([item(1), item(2), item(3)], 2), 1));
function setup() {
  const props = [];
  class Element {
    constructor(tag) { this.tag = tag; this.children = []; this.style = { setProperty: (key, value) => { assert.equal(key, '--account-color'); props.push(value); } }; }
    set innerHTML(_) { throw Error('proibido'); }
    set outerHTML(_) { throw Error('proibido'); }
    insertAdjacentHTML() { throw Error('proibido'); }
    setAttribute(key) { if (key === 'style') throw Error('proibido'); }
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = nodes; }
  }
  const document = { createElement: tag => new Element(tag) };
  const root = document.createElement('div');
  const view = a.createActivityView({ document, icons: { createIcon: () => document.createElement('svg') } });
  const texts = node => [node.textContent, ...node.children.flatMap(texts)].filter(x => x !== undefined);
  return { root, props, texts, render: options => view.render({ root, items: [], ...options }) };
}
test('texto malicioso permanece texto', () => { const v = setup(); const text = '<img src=x onerror=alert(1)>'; v.render({ items: [{ ...item(1), text }] }); assert.ok(v.texts(v.root).includes(text)); });
test('cor inválida não é aplicada', () => { const v = setup(); v.render({ items: [item(1)], colors: ['red; background:url(x)'] }); assert.deepEqual(v.props, []); });
test('cor antiga da conta não é aplicada', () => { const v = setup(); v.render({ items: [item(1)], colors: ['#aAbBcC'] }); assert.deepEqual(v.props, []); });
test('estado vazio orienta o usuário', () => { const v = setup(); v.render({}); assert.deepEqual(v.texts(v.root), ['Nenhum aviso ainda. Eles aparecem aqui quando uma conta capturar um shiny, cair ou pegar um drop raro.']); });
test('conta nula mostra Todas', () => { const v = setup(); v.render({ items: [{ ...item(1), account: null }] }); assert.ok(v.texts(v.root).includes('Todas')); });

test('filtrar uma categoria vazia orienta voltar a Tudo', () => { const v = setup(); v.render({ items: [item(1)], filter: 'app' }); assert.match(v.texts(v.root)[0], /Selecione Tudo/); });

test('aviso que o "Não incomodar" segurou recebe a marca, como texto, depois do aviso; os outros ficam sem', () => {
  const v = setup();
  v.render({ items: [{ ...item(4), silenced: true }, { ...item(3), silenced: 'sim' }, { ...item(2), silenced: false }, item(1)] });
  const rows = v.root.children[1].children;
  const content = row => row.children[1].children.map(node => [node.tag, node.className, node.textContent]);
  assert.deepEqual(content(rows[0]), [['strong', 'activity-account', 'Conta 1'], ['span', 'activity-message', 'aviso'], ['span', 'activity-silenced', '🔕 silenciado']],
    'a marca é um texto seguro depois do aviso, dentro da mesma linha');
  for (const row of rows.slice(1)) assert.deepEqual(content(row), [['strong', 'activity-account', 'Conta 1'], ['span', 'activity-message', 'aviso']]);
  assert.deepEqual([rows[0].children.length, v.texts(v.root).filter(text => text === '🔕 silenciado').length], [3, 1]);
});
