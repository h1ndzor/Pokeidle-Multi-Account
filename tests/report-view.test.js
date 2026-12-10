// DOM estrito impede interpretação de marcação e estilos fora da cor permitida.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createReportView } = require('../src/report-view');
const format = require('../src/format');
function setup(extra = {}) {
  const node = tag => {
    const n = { tag, children: [], attrs: {}, textContent: '', className: '',
      append(...items) { this.children.push(...items); },
      replaceChildren(...items) { this.children = items; },
      setAttribute(key, value) { assert.notEqual(key, 'style'); this.attrs[key] = value; },
      style: { setProperty(key, value) { assert.equal(key, '--account-color'); this.color = value; } },
      insertAdjacentHTML() { throw Error('proibido'); } };
    for (const key of ['innerHTML', 'outerHTML']) Object.defineProperty(n, key, { set() { throw Error('proibido'); } });
    return n;
  };
  const root = node('main'), footer = node('footer'), calls = [];
  const document = { querySelector: sel => sel === '#report-accounts' ? root : footer, createElement: node };
  const view = createReportView({ document, format, onFocus: id => calls.push(id) });
  const card = { id: 2, name: 'Conta 3', color: '#aabbcc', pulse: 'ok', xpH: 123456,
    goldH: 98765, shinies: 2, drops: 3, memoryMb: 45, ...extra };
  view.render({ accounts: [card], totalMb: 200 });
  const button = root.children[0];
  return { root, footer, calls, view, button, cells: button.children };
}
test('nome malicioso permanece texto', () => {
  const name = '<img src=x onerror=alert(1)>';
  assert.equal(setup({ name }).cells[1].textContent, '03 · ' + name);
});
test('abrevia as taxas e deixa os números completos no título', () => {
  const { cells } = setup();
  for (const [i, label, n] of [[2, 'XP/h', 123456], [3, 'Gold/h', 98765]]) {
    assert.equal(cells[i].textContent, label + ' ' + format.compact(n));
    assert.equal(cells[i].title, format.full(n));
  }
});
test('botão nativo aceita teclado e envia só o id ao clicar', () => {
  const { button, calls } = setup();
  assert.equal(button.tag, 'button');
  assert.equal(button.type, 'button');
  button.onclick();
  assert.deepEqual(calls, [2]);
});
test('indicador usa a cor e descreve o pulso', () => {
  const { cells, button } = setup({ pulse: 'slow' });
  assert.equal(button.style.color, undefined);
  assert.equal(cells[0].attrs['aria-label'], 'Lenta');
});
test('mostra shinies, drops e memória por conta', () => {
  assert.deepEqual(setup().cells.slice(4).map(c => c.textContent), ['Shinies 2', 'Drops 3', '45 MB']);
});
test('mostra RAM total no rodapé', () => assert.equal(setup().footer.textContent, 'RAM do app: 200 MB'));
test('avisa quando a RAM do app está indisponível', () => {
  const { view, footer } = setup();
  view.render({ accounts: [], totalMb: null });
  assert.equal(footer.textContent, 'RAM do app: indisponível');
});
test('troca as linhas por mensagem quando a última conta desliga', () => {
  const { view, root } = setup();
  view.render({ accounts: [], totalMb: 0 });
  assert.deepEqual(root.children.map(n => n.textContent), ['Nenhuma conta ligada.']);
});
