// Garante dependências locais e a política de segurança da página.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { ICONS } = require('../src/icons');
const html = fs.readFileSync(require('node:path').join(__dirname, '../src/index.html'), 'utf8');
test('ícones declarados existem na tabela fechada', () => {
  for (const match of html.matchAll(/data-icon="([^"]+)"/g)) assert.ok(Object.hasOwn(ICONS, match[1]));
});
test('dependências carregam em ordem antes do renderer', () => {
  const names = [...html.matchAll(/<script src="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(names, ['format.js', 'pulse.js', 'icons.js', 'bar.js', 'renderer.js']);
});
test('CSP permanece exata e não há código inline', () => {
  assert.equal(html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1], "default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'");
  assert.doesNotMatch(html, /style="|onclick=/i);
});
