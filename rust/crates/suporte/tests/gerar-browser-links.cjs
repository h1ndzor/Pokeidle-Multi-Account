// Gera fixtures/browser_links.json rodando src/browser-links.js. Nada é aberto: openExternal, launch e exists são falsos.
// ESTILO=win32 troca o node:path do módulo (as pastas são do Windows).
'use strict';
const path = require('node:path');
const Module = require('node:module');
const { EventEmitter } = require('node:events');
const { sorteio, gravar } = require('./gerar-comum.cjs');
const original = Module._load;
Module._load = function (nome, ...resto) { return nome === 'node:path' ? path.win32 : original.call(this, nome, ...resto); };
const { webURL, isTwitchURL, detectBrowsers, openBrowserLink, browserIds } = require('../../../../src/browser-links');
Module._load = original;
const r = sorteio(80);

const FIXOS = ['file:///C:/Windows', 'javascript:alert(1)', 'data:text/html,x', '--flag', 'https://user:pass@example.com', 'https://user@example.com', 'https://@example.com/x', 'https://:@example.com', '', ' ', 'https://', 'https:', 'https:example.com/a',
  'https:/example.com', 'https:\\\\example.com\\a\\..\\b', 'HTTPS://EXAMPLE.com:443/A', 'http://example.com:80', 'http://example.com:443', 'https://example.com:0', 'https://example.com:65536', 'https://twitch.tv.evil.example', 'https://www.twitch.tv/canal',
  'https://twitch.tv', 'https://xtwitch.tv', 'https://TWITCH.TV./', 'https://example.com" --no-sandbox', 'https://example.com/" --no-sandbox "', 'https://example.com/a b|c^d&calc', "https://example.com/?q='x'&y=\"z\"", 'https://example.com/?', 'https://example.com/#',
  'https://example.com?#', 'https://127.1/x', 'https://[::1]:8443/x', 'https://ex ample.com', 'https://bücher.example/x', 'https://example.com/%zz%2F%2e%2E/x', 'ftp://example.com', 'ws://example.com', 'blob:https://example.com/x', 'about:blank', '//example.com', '/x', 'https://example.com\u0000/x',
  'https://example.com/ç😀?ç😀#ç😀', '\u0001\u0002 https://example.com/x \u001f', 'ht\ntps://exa\tmple.com/a\r\nb', 'https://example.com/\u007f\u0080', 'https://example.com/a/./b/%2e/c/.%2E/d/..', 'https://example.com/../../..', 'https://example.com//a//..//b', 'https://example.com/C:/../x', 'https://example.com/a/.', 'https://example.com/...'];
const pedaco = ['a', 'B', '..', '.', '%2e', '%2E%2e', '/', '\\', '?', '#', ' ', '"', "'", '<', '>', '`', '{', '}', '^', '|', '%', '%41', 'ç', '\t', '\n', '&', '=', '+', ';', ':', '@', '[', ']', '~', '!', '$', '*', '(', ')', ',', '\u0007', '\u00a0', '😀'];
const enderecos = FIXOS.slice();
for (let i = 0; i < 900; i++) enderecos.push(r.um(['https://example.com', 'http://a.b:8080', 'https:\\\\Www.Twitch.tv', 'https:/x.y', 'https:///x.y']) + r.um(['/', '\\', '?', '#', '/a/']) + Array.from({ length: r.inteiro(0, 9) }, () => r.um(pedaco)).join(''));
const casos = enderecos.map(u => { let href = null; try { href = webURL(u).href; } catch { /* recusado */ } return { u, href, twitch: isTwitchURL(u) }; });

const deteccoes = [];
for (let i = 0; i < 60; i++) {
  const env = {}; for (const k of ['ProgramFiles', 'ProgramFiles(x86)', 'LOCALAPPDATA']) if (r.chance(0.8)) env[k] = r.um(['C:\\Program Files', 'C:\\Program Files (x86)\\', 'D:/Local', '']);
  const todos = Object.values(env).filter(Boolean).flatMap(p => ['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe', 'Mozilla Firefox/firefox.exe'].map(x => path.win32.join(p, x)));
  const existem = todos.filter(() => r.chance(0.4));
  deteccoes.push({ env, existem, sai: detectBrowsers(env, f => existem.includes(f)).map(b => [b.id, b.name, b.executable]) });
}
(async () => {
  const aberturas = [], navegadores = [{ id: 'chrome', executable: 'C:\\x y\\chrome.exe' }, { id: 'edge', executable: null }, { id: 'firefox', executable: 'C:\\ff.exe' }];
  const longo = n => 'https://example.com/' + 'a'.repeat(n - 20);
  for (const u of [...FIXOS, longo(2081), longo(2082), 'https://example.com/' + 'ç'.repeat(400)]) for (const b of ['default', 'internal', 'chrome', 'edge', 'firefox', '__proto__']) for (const falha of [false, true]) {
    const chamadas = []; let erro = null;
    try {
      await openBrowserLink(u, b, { browsers: navegadores, openExternal: async url => { chamadas.push(['padrao', url]); if (falha) throw Error('PadraoFalhou'); },
        launch: (exe, args, o) => { chamadas.push([exe, ...args, o]); const c = new EventEmitter(); c.unref = () => {}; process.nextTick(() => c.emit(falha ? 'error' : 'spawn')); return c; } });
    } catch (e) { erro = e.message; }
    aberturas.push({ u, b, falha, chamadas, erro });
  }
  gravar(path.join(__dirname, 'fixtures'), 'browser_links', { ids: browserIds, casos, deteccoes, aberturas });
})();
