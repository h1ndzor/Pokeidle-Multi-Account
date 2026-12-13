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
      focus() { document.activeElement = this; },
      style: { setProperty(key, value) { assert.equal(key, '--account-color'); this.color = value; } },
      insertAdjacentHTML() { throw Error('proibido'); } };
    for (const key of ['innerHTML', 'outerHTML']) Object.defineProperty(n, key, { set() { throw Error('proibido'); } });
    return n;
  };
  const root = node('main'), footer = node('footer'), calls = [];
  const modeButton = node('button'), body = node('body');
  const nodes = { '#report-accounts': root, '#report-total': footer, '#report-mode': modeButton };
  const document = { body, activeElement: null, querySelector: sel => nodes[sel], createElement: node };
  const view = createReportView({ document, format, miniReport: require('../src/mini-report'),
    onFocus: id => calls.push(['focus', id]), onOpen: () => calls.push(['open']), onMode: mini => calls.push(['mode', mini]) });
  const card = { id: 2, name: 'Conta 3', color: '#aabbcc', pulse: 'ok', xpH: 123456,
    goldH: 98765, shinies: 2, drops: 3, memoryMb: 45, ...extra };
  view.render({ accounts: [card], totalMb: 200 });
  const button = root.children[0];
  return { root, footer, calls, view, button, cells: button.children, modeButton, body, document, card };
}
const text = node => [node.textContent, ...node.children.map(text)].join(' ');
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
  assert.deepEqual(calls, [['focus', 2]]);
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

test('botão do próprio relatório alterna para mini e devolve ao normal', () => {
  const { modeButton, calls, view, body } = setup();
  assert.equal(modeButton.textContent, 'Modo mini');
  modeButton.onclick();
  assert.deepEqual(calls, [['mode', true]]);
  view.render({ accounts: [], totalMb: null, mini: true });
  assert.equal(body.className, 'mini');
  assert.equal(modeButton.attrs['aria-label'], 'Relatório normal');
  modeButton.onclick();
  assert.deepEqual(calls.at(-1), ['mode', false]);
});

test('mini mostra só número, pulso com texto acessível, taxas abreviadas e RAM total', () => {
  const { view, root, card } = setup();
  view.render({ accounts: [card], totalMb: 200, mini: true });
  const band = root.children[0], account = band.children[0];
  assert.equal(band.id, 'report-mini-open');
  assert.equal(account.children[1].textContent, '03');
  assert.equal(account.children[0].attrs['aria-label'], 'Conta 03: Em caça');
  assert.equal(account.children[0].title, 'Em caça');
  assert.equal(account.children[2].textContent, 'XP ' + format.compact(card.xpH));
  assert.equal(account.children[2].title, 'XP/h: ' + format.full(card.xpH));
  assert.equal(account.children[3].textContent, 'G ' + format.compact(card.goldH));
  assert.equal(band.children.at(-1).textContent, 'RAM 200 MB');
  assert.ok(!text(band).includes(card.name));
  assert.ok(!/NaN|Infinity/.test(text(band)));
});

test('mini usa travessão para cada ausência e nunca deixa métrica vazia', () => {
  const { view, root, card } = setup();
  view.render({ accounts: [{ ...card, xpH: undefined, goldH: NaN, pulse: 'desconhecido' }], totalMb: null, mini: true });
  const band = root.children[0], account = band.children[0];
  assert.equal(account.children[0].attrs['aria-label'], 'Conta 03: Aguardando dados');
  assert.equal(account.children[2].textContent, 'XP —');
  assert.equal(account.children[3].textContent, 'G —');
  assert.equal(band.children.at(-1).textContent, 'RAM —');
  assert.ok(!/NaN|Infinity/.test(text(band)));
});

test('privacidade na mini deixa somente XP, Gold e RAM totais', () => {
  const { view, root, card } = setup();
  view.render({ accounts: [card, { ...card, id: 0, xpH: 44, goldH: null }], totalMb: 321, mini: true, privateAlerts: true });
  const band = root.children[0];
  assert.equal(band.children.length, 3);
  assert.equal(band.children[0].textContent, 'XP/h ' + format.compact(123500));
  assert.equal(band.children[1].textContent, 'Gold/h ' + format.compact(98765));
  assert.equal(band.children[2].textContent, 'RAM 321 MB');
  assert.ok(!/Conta 3|Conta 1|Nome|Nick/.test(text(band)));
  assert.match(band.attrs['aria-label'], /Modo privacidade/);
});

test('clique na faixa abre ou foca o app, sem valor e sem perder o foco na atualização', () => {
  const { view, root, calls, document, card } = setup();
  view.render({ accounts: [card], totalMb: 200, mini: true });
  root.children[0].focus();
  view.render({ accounts: [card], totalMb: 201, mini: true });
  assert.equal(document.activeElement, root.children[0]);
  root.children[0].onclick();
  assert.deepEqual(calls, [['open']]);
  assert.equal(root.children.length, 1);
});
