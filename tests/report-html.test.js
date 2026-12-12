// A janela isolada mantém CSP, scripts locais e a ponte estrita também no modo mini.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = name => fs.readFileSync(path.join(__dirname, '../src', name), 'utf8');

test('HTML do relatório tem os dois modos, CSP intacta e nenhum código ou estilo inline', () => {
  const html = source('report.html');
  assert.match(html, /Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'"/);
  assert.match(html, /<button type="button" id="report-mode" aria-label="Relatório mini">Modo mini<\/button>/);
  assert.ok(html.indexOf('src="mini-report.js"') < html.indexOf('src="report-view.js"'));
  assert.ok(html.indexOf('src="report-view.js"') < html.indexOf('src="report-page.js"'));
  assert.doesNotMatch(html, /\sstyle=|\son\w+=|<script(?![^>]*\ssrc=)/);
});

test('página liga abrir, focar conta e alternar modo pela ponte, sempre tratando rejeição', () => {
  const js = source('report-page.js');
  assert.match(js, /miniReport: window\.PokeMiniReport/);
  assert.match(js, /onOpen: \(\) => window\.poke\.command\('report-open'\)\.catch\(\(\) => \{\}\)/);
  assert.match(js, /onMode: mini => window\.poke\.command\('report-mini', mini\)\.catch\(\(\) => \{\}\)/);
  assert.match(js, /onFocus: id => window\.poke\.command\('report-focus', id\)\.catch\(\(\) => \{\}\)/);
});

test('CSS fixa a faixa em 28 px e declara foco visível sem estilo inline', () => {
  const css = source('report.css');
  assert.match(css, /body\.mini\s*\{[^}]*height: 28px/);
  assert.match(css, /\.mini-open\s*\{[^}]*height: 28px/);
  assert.match(css, /button:focus-visible\s*\{[^}]*outline:/);
  assert.doesNotMatch(css, /expression\(|javascript:/i);
});
