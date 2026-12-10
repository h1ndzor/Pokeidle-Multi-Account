const test = require('node:test');
const assert = require('node:assert/strict');
const { frame } = require('../src/ui-layout');

for (const width of [620, 1099, 1100, 1263, 1921]) for (const collapsed of [false, true]) {
  test(`janela de ${width}px, preferência recolhida ${collapsed}: superfícies fecham sem lacunas`, () => {
    const args = { width, height: 803, collapsed };
    const { rail, status, bar, content, ui } = frame(args);
    assert.deepEqual(rail, { x: 0, y: 0, width: collapsed || width < 1100 ? 56 : 208, height: 803 });
    assert.deepEqual(ui, bar);
    for (const rect of [bar, content, status]) {
      assert.equal(rect.x, rail.width);
      assert.equal(rect.x + rect.width, width);
    }
    assert.equal(bar.y, 0);
    assert.equal(content.y, bar.height);
    assert.equal(status.y, content.y + content.height);
    assert.equal(status.height, 26);
    assert.equal(status.y + status.height, args.height);
    const open = frame({ ...args, settingsOpen: true });
    assert.deepEqual(open.content, content);
    assert.deepEqual(open.ui, { ...bar, height: status.y });
    for (const count of [3, 4]) for (const mode of ['colunas', 'grid']) {
      for (let index = 0; index < count; index++) {
        const slot = { mode, count, index, width: content.width, height: content.height, top: content.y };
        const original = slotRect(slot);
        assert.deepEqual(slotRect({ ...slot, left: content.x }), { ...original, x: original.x + content.x });
      }
    }
  });
}
test('ocultar o cabeçalho libera a janela inteira mesmo com painel aberto', () => {
  const result = frame({ width: 621, height: 481, headerHidden: true, settingsOpen: true });
  assert.deepEqual(result, { rail: null, status: null, bar: null, ui: null, overlay: false,
    content: { x: 0, y: 0, width: 621, height: 481 } });
});
test('altura muito pequena não produz dimensões negativas', () => {
  assert.equal(frame({ width: 620, height: 20 }).content.height, 0);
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
test('barra mede a largura local incluindo o limite compacto', () => {
  for (const [right, expected] of [[1099,74],[1100,74],[1101,49]]) assert.equal(frame({width:right+56,height:900,collapsed:true}).bar.height,expected);
});
test('coluna ocupa um quinto ou 28px e preserva o jogo em dimensões ímpares', () => {
  const {focusRects}=require('../src/ui-layout');
  for(const count of [3,4]) for(const width of [901,1441]) for(const collapsed of [true,false]){
    const {content,bar}=frame({width,height:901,accountCount:count});
    assert.equal(bar.height,width===901?74:49);
    const {game,column}=focusRects(content,collapsed);
    assert.equal(column.width,collapsed?28:Math.round(content.width/5));
    assert.equal(game.x+game.width,column.x);assert.equal(column.x+column.width,width);
    assert.equal(game.y,column.y);assert.equal(game.height,content.height);
  }
});
