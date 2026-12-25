// Gera fixtures/apoio.json: String(valor) e new URL() do Node, para os dois arquivos de apoio.
'use strict';
const { sorteio, tentar, gravar } = require('./gerar-comum.cjs');

const valores = [null, true, false, 0, -0, 1.5, 1e21, 1e-7, '', 'á😀', [], [null], [1, [2, null, 'x']], {}, { a: 1 },
  { toString: 1 }, { valueOf: 1 }, { toString: null, valueOf: 2 }, [{ toString: 'x' }], [[{}]], { toString: 'https://kick.com/a' }];
const textos = valores.map(v => ({ v, ...tentar(() => String(v)) }));

const alvos = ['https://kick.com', 'https://kick.com/', 'HTTPS://KICK.com:443/A', 'https://u:p@kick.com:8443/a?b#c', 'https://u@kick.com', 'https://:p@kick.com/',
  'https:kick.com/a', 'https:\\\\kick.com\\a\\..\\b', 'https:////kick.com//a//', ' https://kick.com/a b ', 'https://kick.com/a\tb\nc', 'https://kick.com/%2E%2e/a/%2e',
  'https://kick.com/a/../../b/./c/..', 'https://kick.com/%zz%', 'https://kick.com/é😀?é\'#é`', 'https://kick.com?x', 'https://kick.com#x', 'https://kick.com/?#',
  'https://kick.com/a?b?c#d#e', 'foo:/kick/status', 'foo:kick', 'foo://h/a/../b', 'foo:///x', 'foo://h', 'foo://h\\a', 'mailto:x', 'https://', 'https://%/', 'kick.com', '',
  'https://[::1]/a', 'https://1.2/a', 'https://kick.com:99999/', 'https://kick.com/^|{}"<>', 'data:text/html,x', 'ws://a/b/..', 'https://kick.com/.../..a/a..', 'https://kick.com/a\x7fb?\x7f#\x7f~'];
const relativos = ['/', '', '*', '/kick/status', 'kick/status', '//evil/kick/status', '///evil/kick/status', '\\\\evil\\kick\\status', '/\\evil/kick/status',
  'http:kick/status', 'http:/kick/status', 'HTTP://127.0.0.1:1/kick/status?x', 'https:kick/status', 'https://a/kick/status', 'foo:/kick/status', '/a:b/c', 'a:b', '1a:b', ':x', '//',
  '//%/x', '/kick/../kick/./status', '/kick/%73tatus', '/kick/status/', '/kick//status', '/kick/status?a#b', '?a', '#a', '/ kick/status', '/kick/status ', '/ki\tck/status', '/s/abc%20d/x', '/é'];
const r = sorteio(7);
const pedacos = ['/', '/', '\\', '..', '.', '%2e', '%2E', 'a', 'B', '?', '#', ' ', '\t', "'", '"', '`', '^', '|', '{', 'é', '%', ':', '@', 'kick', '~', '<'];
for (let i = 0; i < 1500; i++) {
  let s = '';
  for (let k = r.inteiro(1, 9); k; k--) s += r.um(pedacos);
  alvos.push(r.um(['https://kick.com/', 'https://kick.com', 'http://a.b:80/', 'foo://h/', 'foo:/']) + s);
  relativos.push(r.um(['', '/', '//h/', 'http:']) + s);
}
const ler = (s, base) => tentar(() => { const u = new URL(s, base); return { protocol: u.protocol, hostname: u.hostname, pathname: u.pathname, href: u.href }; });
gravar('apoio', { textos, enderecos: alvos.map(s => ({ s, ...ler(s) })), relativos: relativos.map(s => ({ s, ...ler(s, 'http://127.0.0.1:38617') })) });
