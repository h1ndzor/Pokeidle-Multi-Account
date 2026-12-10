// Valida a paleta Pulso, contraste e recursos locais sem carregar o Electron.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const src = path.join(__dirname, '../src');
const read = file => fs.readFileSync(path.join(src, file), 'utf8');
const parse = css => Object.fromEntries([...css.matchAll(/--([\w-]+):\s*(#[\da-f]{6})/gi)].map(match => [match[1], match[2]]));
const css = read('tokens.css'), base = parse(css.split('}')[0]);
for (const palette of ['gelo', 'brasa', 'nevoa']) {
const colors = { ...base, ...(palette === 'gelo' ? {} : parse(css.split('data-palette="' + palette + '"] {')[1].split('}')[0])) };
colors.ok = colors.signal;
const luminance = hex => hex.slice(1).match(/../g).map(value => {
  const channel = parseInt(value, 16) / 255;
  return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
}).reduce((sum, value, i) => sum + value * [.2126, .7152, .0722][i], 0);
test('todos os tokens de cor esperados existem', () => {
  for (const name of 'ink-950 ink-900 ink-850 ink-800 ink-700 ink-600 text text-dim signal signal-ink warn warn-ink danger danger-text danger-ink line control offline ok'.split(' ')) {
    assert.match(colors[name] || '', /^#[\da-f]{6}$/i, name);
  }
});
test(palette + ': texto e estados atendem ao contraste WCAG AA', t => {
  // Fundos sólidos dos textos, inclusive herança em painéis e estados de hover.
  const dark = ['ink-950', 'ink-900', 'ink-850', 'ink-800', 'ink-700', 'ink-600'];
  const pairs = dark.flatMap(bg => ['text', 'text-dim', 'signal', 'warn', 'ok', 'danger-text'].map(fg => [fg, bg]));
  pairs.push(...['danger-ink', ...dark.slice(0, -1)].map(bg => ['danger', bg]));
  pairs.push(
    ['signal', 'signal-ink'], ['signal-ink', 'signal'], ['ok', 'signal-ink'],
    ['text', 'signal-ink'], ['warn', 'warn-ink'], ['text', 'warn-ink'], ['text', 'danger-ink'],
    ['#ddd0ff', '#33215c'], ['#fbcfe8', '#4a1d3a']
  );
  for (const [fg, bg] of pairs) {
    const a = luminance(colors[fg] ?? fg), b = luminance(colors[bg] ?? bg);
    const ratio = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
    t.diagnostic(`${fg} / ${bg}: ${ratio.toFixed(3)}:1`);
    assert.ok(ratio >= 4.5, `${fg} / ${bg}: ${ratio}`);
  }
});
}
test('fontes usam arquivos relativos existentes dentro de src', () => {
  const urls = [...read('fonts.css').matchAll(/url\(['"]?([^'")]+)['"]?\)/g)];
  assert.equal(urls.length, 3);
  for (const [, url] of urls) {
    assert.ok(!/^(?:[a-z]+:|\/)/i.test(url), url);
    const file = path.resolve(src, url);
    assert.ok(file.startsWith(src + path.sep), url);
    assert.ok(fs.statSync(file).isFile(), url);
  }
});
test('CSS e HTML não carregam recursos externos', () => {
  // Examina somente link, script src, url() e @import; âncoras e ajuda textual não carregam recursos.
  for (const file of fs.readdirSync(src).filter(name => /\.(css|html)$/.test(name))) {
    const content = read(file).replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, '');
    const resources = content.match(/<link\b[^>]*>|<script\b[^>]*\bsrc\s*=[^>]*>|url\([^)]*\)|@import\s+[^;]+/gi) || [];
    for (const resource of resources) {
      assert.ok(!/(?:https?:)?\/\//i.test(resource), `${file}: ${resource}`);
    }
  }
});

test('folhas que estilizam botões declaram foco visível', () => {
  const files = fs.readdirSync(src).filter(name => name.endsWith('.css'));
  for (const file of files) {
    const css = read(file).replace(/\/\*[\s\S]*?\*\//g, '');
    const selectors = [...css.matchAll(/([^{}]+)\{/g)].map(match => match[1]);
    if (!selectors.some(selector => /(?<![\w-])button(?![\w-])/.test(selector))) continue;
    assert.ok(selectors.some(selector => /(?<![\w-])button(?![\w-])[^,]*:focus-visible\b/.test(selector)), file);
  }
});
