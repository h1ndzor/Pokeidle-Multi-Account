// Gera tests/fixtures/permissions.json rodando o JS original. Entradas sinteticas.
const fs = require('node:fs');
const path = require('node:path');
const { allowsGameCopy } = require('../../../../src/permissions');
const NULO = '__undefined__'; // marca "undefined" no JSON; o teste Rust converte para ausente
const perms = ['clipboard-sanitized-write', 'clipboard-read', 'media', 'geolocation', 'midi', 'pointerLock', 'unknown-permission', null, 12, undefined, { x: 1 }];
const urls = [
  'https://pokeidle.io/', 'https://POKEIDLE.IO', 'https://www.pokeidle.io/x', 'https://beta.pokeidle.io',
  'https://pokeidle.io:443/', 'https://pokeidle.io:8443/', 'https://pokeidle.io:80/',
  'https://pokeidle.io./', 'https://pokeidle.io../', 'https://.pokeidle.io/', 'https://pok.eidle..io/',
  'http://pokeidle.io/', 'ftp://pokeidle.io/', 'ws://pokeidle.io/', 'file:///x',
  'https://user@pokeidle.io/', 'https://:pw@pokeidle.io/', 'https://:@pokeidle.io/', 'https://@pokeidle.io/',
  'https://pokeidle.io@evil.com/', 'https://evil.com/', 'https://pokeidle.io.evil.com/', 'https://evil.com/pokeidle.io',
  'https:https://evil.com/', 'https:/\\/pokeidle.io/', 'https:\\\\pokeidle.io', 'https:pokeidle.io',
  'https://pokeidle.io\\@evil.com', 'https://pokeidle.io#f', 'https://pokeidle.io?a=1',
  ' https://pokeidle.io ', 'https://po\nkeidle.io/', 'ht\ttps://pokeidle.io/', 'https://pokeidle.io\n.',
  String.fromCharCode(0) + 'https://pokeidle.io/', 'https://pokeidle.io/' + String.fromCharCode(0),
  'https://pok idle.io/', 'https://pokeidle_.io/',
  'https://pokeidle.io%20/', 'https://p\u00F6kidle.io/', 'https://pokeidle.io:/',
  'https://pokeidle.io:443abc/', 'https://pokeidle.io:65536/', 'https://pokeidle.io:65535/',
  'https://[::1]/', 'https://[::1]:443/', 'https://[::1]:61522/', 'https://%70okeidle.io/',
  'https://pokeidle.io%2Eio/', 'https://pokeidle.io%%2F', '', 'x', 'http://', 'https://', 'https://:443/',
  '://x', '1https://pokeidle.io', 'https;://x', 'javascript:alert(1)', 'mailto:x', 'pokeidle.io',
  'https://pokeidle.io/a b', 'HTTPS://POKEIDLE.IO', 'hTtPs://PoKeIdLe.iO/x', 'https://pokeidle.io.',
  null, 42, true, {}, [], undefined, ['https://pokeidle.io']
];
const cases = [];
for (const permission of perms) for (const url of urls) {
  const saida = allowsGameCopy(permission, url);
  cases.push({
    permission: permission === undefined ? NULO : permission,
    url: url === undefined ? NULO : url,
    saida
  });
}
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures/permissions.json'), JSON.stringify(cases) + '\n');
console.log(cases.length + ' casos');
