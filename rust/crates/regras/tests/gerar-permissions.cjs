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
  // Percentual malformado e residual no host (o JS lança; regressão do bloqueador de 24/12).
  'https://%.pokeidle.io/', 'https://%01.pokeidle.io/', 'https://%z.pokeidle.io/', 'https://%0.pokeidle.io/',
  'https://a%.pokeidle.io/', 'https://pokeidle.io%%2F', 'https://pokeidle.io%25', 'https://%2525pokeidle.io/',
  // Controles decodificados no host (o JS lança).
  'https://\u0001.pokeidle.io/', 'https://%1F.pokeidle.io/', 'https://%7F.pokeidle.io/', 'https://%0A.pokeidle.io/',
  'https://%00pokeidle.io/', 'https://pokeid\u0000le.io/',
  // Byte que não é UTF-8 no host (o JS lança).
  'https://%FFpokeidle.io/', 'https://%80.pokeidle.io/',
  // Percent-decode legítimo e IDNA (o JS lê; hostname igual nos dois lados).
  'https://%2E.pokeidle.io/', 'https://%C3%BC.pokeidle.io/', 'https://bücher.pokeidle.io/',
  'https://BÜCHER.pokeidle.io/', 'https://pokeidle。io/', 'https://｡pokeidle.io/', 'https://ⅳ.pokeidle.io/',
  'https://xn--bcher-kva.pokeidle.io/', 'https://xn--80ak6aa92e.pokeidle.io/',
  // IPv4/IPv6 com a mesma conta do JS.
  'https://0x7f.1/', 'https://2130706433/', 'https://0x7f000001/', 'https://999.1/', 'https://pokeidle.io.1/',
  // Espaço nas pontas é podado; espaço no meio do host é proibido.
  'https:// pokeidle.io/', 'https://pokeidle.io /',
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
