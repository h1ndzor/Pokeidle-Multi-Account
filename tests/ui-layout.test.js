const test = require('node:test');
const assert = require('node:assert/strict');
const { frame } = require('../src/ui-layout');

test('fechada, a interface ocupa só a barra e as contas começam logo abaixo', () => {
  assert.deepEqual(frame({ width: 1360, height: 900, headerHidden: false, settingsOpen: false }),
    { bar: 44, top: 44, ui: { x: 0, y: 0, width: 1360, height: 44 }, overlay: false });
});

test('aberta, a interface cobre a janela e as contas não mudam de lugar', () => {
  const open = frame({ width: 1360, height: 900, headerHidden: false, settingsOpen: true });
  assert.deepEqual(open.ui, { x: 0, y: 0, width: 1360, height: 900 });
  assert.equal(open.top, 44);
  assert.equal(open.overlay, true);
});

test('janela estreita usa a barra de duas linhas', () => {
  assert.equal(frame({ width: 1100, height: 900, headerHidden: false, settingsOpen: false }).bar, 74);
  assert.equal(frame({ width: 1101, height: 900, headerHidden: false, settingsOpen: false }).bar, 44);
  assert.deepEqual(frame({ width: 620, height: 480, headerHidden: false, settingsOpen: true }).ui, { x: 0, y: 0, width: 620, height: 480 });
});

test('com a barra oculta não há interface e as contas usam a janela toda', () => {
  assert.deepEqual(frame({ width: 1360, height: 900, headerHidden: true, settingsOpen: true }),
    { bar: 44, top: 0, ui: null, overlay: false });
});

test('altura menor que a barra não gera área negativa', () => {
  assert.equal(frame({ width: 1360, height: 20, headerHidden: false, settingsOpen: true }).ui.height, 44);
});

const { VIEW_MODES, normalizeViewMode, slotRect } = require('../src/ui-layout');
const widths = [620, 1100, 1101, 1366, 1919, 1920, 2560, 3001];
const heights = [300, 599, 721, 1080];

// Fórmulas anteriores copiadas do layout das contas, sem depender da função nova.
function oldRect(count, i, width, top, available) {
  if (count === 3) {
    const left = Math.floor(i * width / 3);
    const right = Math.floor((i + 1) * width / 3);
    return { x: left, y: top, width: right - left, height: available };
  }
  const left = Math.floor(width / 2);
  const upper = Math.floor(available / 2);
  return { x: i % 2 ? left : 0, y: top + (i > 1 ? upper : 0),
    width: i % 2 ? width - left : left, height: i > 1 ? available - upper : upper };
}

for (const count of [3, 4]) {
  test(`grid com ${count} contas reproduz exatamente as fórmulas antigas`, () => {
    for (const width of widths) for (const height of heights) for (const top of [0, 44, 74]) {
      for (let index = 0; index < count; index++) {
        assert.deepEqual(slotRect({ mode: 'grid', count, index, width, top, height }), oldRect(count, index, width, top, height));
      }
    }
  });

  test(`${count} colunas são contíguas e cobrem toda a largura sem sobreposição`, () => {
    for (const width of widths) for (const height of heights) {
      let edge = 0;
      for (let index = 0; index < count; index++) {
        const rect = slotRect({ mode: 'colunas', count, index, width, top: 74, height });
        assert.equal(rect.x, edge);
        assert.equal(rect.y, 74);
        assert.equal(rect.height, height);
        edge += rect.width;
      }
      assert.equal(edge, width);
    }
  });
}

test('grade dois por dois cobre a área inteira sem lacunas', () => {
  for (const width of widths) for (const height of heights) {
    const rects = Array.from({ length: 4 }, (_, index) => slotRect({ mode: 'grid', count: 4, index, width, top: 44, height }));
    const [a, b, c, d] = rects;
    assert.equal(a.x, 0);
    assert.equal(c.x, 0);
    assert.equal(a.x + a.width, b.x);
    assert.equal(c.x + c.width, d.x);
    assert.equal(b.x + b.width, width);
    assert.equal(d.x + d.width, width);
    assert.equal(a.y, 44);
    assert.equal(b.y, 44);
    assert.equal(a.y + a.height, c.y);
    assert.equal(b.y + b.height, d.y);
    assert.equal(c.y + c.height, 44 + height);
    assert.equal(d.y + d.height, 44 + height);
    assert.equal(rects.reduce((sum, r) => sum + r.width * r.height, 0), width * height);
  }
});

test('modos persistidos são apenas grid e colunas', () => {
  assert.deepEqual(VIEW_MODES, ['grid', 'colunas']);
});
test('normalização preserva colunas e grid', () => {
  for (const mode of VIEW_MODES) assert.equal(normalizeViewMode(mode), mode);
});
test('normalização rejeita valores estranhos e foco', () => {
  for (const value of [undefined, null, false, true, 3, {}, [], ['colunas'], 'Colunas', 'foco', '', ' colunas']) {
    assert.equal(normalizeViewMode(value), 'grid');
  }
});
test('quantidades inválidas lançam RangeError', () => {
  for (const count of [0, 1, 2, 5, -1, 3.5, '3', null, undefined, NaN]) {
    assert.throws(() => slotRect({ mode: 'grid', count, index: 0, width: 620, top: 44, height: 300 }), RangeError);
  }
});
test('índices inválidos lançam RangeError nos dois modos', () => {
  for (const mode of VIEW_MODES) for (const count of [3, 4]) {
    for (const index of [-1, count, count + 1, 0.5, '0', null, undefined, NaN, Infinity]) {
      assert.throws(() => slotRect({ mode, count, index, width: 620, top: 44, height: 300 }), RangeError);
    }
  }
});
