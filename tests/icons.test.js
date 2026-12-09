// Valida os ícones locais com um DOM que rejeita operações inseguras.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ICONS, createIcon } = require('../src/icons');
const document = {
  createElementNS(ns, tag) {
    assert.equal(ns, 'http://www.w3.org/2000/svg');
    return {
      tag, attrs: {}, children: [],
      set innerHTML(value) { throw new Error('HTML proibido'); },
      set outerHTML(value) { throw new Error('HTML proibido'); },
      insertAdjacentHTML() { throw new Error('HTML proibido'); },
      setAttribute(key, value) {
        if (key === 'style') throw new Error('Estilo proibido');
        this.attrs[key] = value;
      },
      appendChild(child) { this.children.push(child); }
    };
  }
};
test('os 24 nomes possuem elementos', () => {
  const names = 'grade raio ingresso diarias video atualizar engrenagem som mudo mira recarregar menos mais inicio sino alvo cpu memoria atividade relogio tarefas colunas foco bandeja'.split(' ');
  assert.deepEqual(Object.keys(ICONS), names);
  for (const name of names) assert.ok(ICONS[name].length > 0);
});
test('caminhos e pontos só contêm geometria', () => {
  for (const nodes of Object.values(ICONS)) for (const [, attrs] of nodes) {
    for (const key of ['d', 'points']) if (key in attrs) assert.match(attrs[key], /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s-]+$/);
  }
});
test('tags e atributos pertencem às listas permitidas', () => {
  const tags = 'path circle rect line polyline ellipse polygon'.split(' ');
  const keys = 'd cx cy r rx ry x y x1 y1 x2 y2 width height points'.split(' ');
  for (const nodes of Object.values(ICONS)) for (const [tag, attrs] of nodes) {
    assert.ok(tags.includes(tag));
    for (const key of Object.keys(attrs)) assert.ok(keys.includes(key));
  }
});
test('SVG tem todos os atributos esperados e tamanho padrão', () => {
  const svg = createIcon({ document, name: 'grade' });
  assert.equal(svg.tag, 'svg');
  assert.deepEqual(svg.attrs, {
    viewBox: '0 0 24 24', width: '16', height: '16', fill: 'none',
    stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round',
    'stroke-linejoin': 'round', class: 'icon', 'aria-hidden': 'true'
  });
});
test('respeita tamanho informado', () => {
  const svg = createIcon({ document, name: 'raio', size: 32 });
  assert.equal(svg.attrs.width, '32');
  assert.equal(svg.attrs.height, '32');
});
test('nomes desconhecidos e herdados devolvem SVG vazio', () => {
  for (const name of ['inexistente', 'toString', '__proto__']) {
    const svg = createIcon({ document, name });
    assert.equal(svg.tag, 'svg');
    assert.equal(svg.attrs.width, '16');
    assert.equal(svg.children.length, 0);
  }
});
test('tamanhos inválidos voltam ao padrão', () => {
  for (const size of [NaN, -1, '24', 0, Infinity, null]) {
    assert.equal(createIcon({ document, name: 'grade', size }).attrs.width, '16');
  }
});
test('todos os ícones são montados sem operações inseguras', () => {
  for (const name of Object.keys(ICONS)) {
    const svg = createIcon({ document, name });
    assert.equal(svg.children.length, ICONS[name].length);
    svg.children.forEach((child, i) => {
      assert.equal(child.tag, ICONS[name][i][0]);
      assert.deepEqual(child.attrs, ICONS[name][i][1]);
    });
  }
});
test('licença local contém ISC', () => {
  assert.match(fs.readFileSync(path.join(__dirname, '../src/assets/licenses/LUCIDE-LICENSE.txt'), 'utf8'), /ISC/);
});
test('expõe a API na página sem require', () => {
  const context = { window: {} };
  require('node:vm').runInNewContext(fs.readFileSync(require.resolve('../src/icons'), 'utf8'), context);
  assert.equal(context.window.PokeIcons.createIcon({ document, name: 'raio' }).children.length, ICONS.raio.length);
});
