// Gera tests/fixtures/sanitize.json rodando o JS original. Entradas sintéticas.
// Conferência pesada (não congelada): CASOS=200000 SEMENTE=7 SAIDA=/tmp/x node gerar-sanitize.cjs
const path = require('node:path');
const { sorteio, gravar } = require('./gerar-comum.cjs');
const { sanitize } = require('../../../../src/app-log');

const r = sorteio(Number(process.env.SEMENTE || 24122026));
const PECAS = ['https://', 'http://', 'wss://', 'HTTPS://', 'a+b.c-d://', '://', ':/', '//', 'user:pass@', '?q=', '#f', '/', '\\', 'C:\\Users\\',
  'c:/users/', 'D:\\USERS\\', 'Users', 'users', 'token', 'Token', 'TOKEN', 'key', 'secret', 'senha', 'password', 'passwd', 'pwd', 'session', 'sid', 'sig', 'jwt',
  'auth', 'Authorization', 'authorization', 'Cookie', 'cookie', 'Set-Cookie', 'set-', ':', '=', ' ', ' ', ' ', '"', "'", ',', ';', '&', 'Bearer', 'basic',
  'BASIC', 'enc:', 'ENC:', '@', '.', '.', '-', '_', '+', 'abc123', 'abcdefgh', 'ABCDEF_GHIJ', 'ERR_NAME_NOT_RESOLVED', 'a1b2c3d4e5f6a7b8c9d0',
  'abcdefghijklmnopqrstuvwxyzabcdef', 'ab/cd', 'mail', 'com', 'x', 'y', '1', '7', 'é', 'ſ', '\u212a', 'ı', 'İ', 'ß', '👑', '\n', '\t', '\r', '\u00a0', '\u0085',
  '\ufeff', '\u200b', '\u2028', '\u3000', '\u180e', '\u00ad', '\u0000', '\u009f', '\u007f', '(', ')', '[', ']', '{', '}', '<', '>', '|', '*', '?', '!', '`', '…',
  '.,', '))', ']]', 'pokeidle.io', 'ntfy.sh', '<oculto>'];
const sopa = max => { let s = ''; for (let i = r.inteiro(0, max); i > 0; i--) s += r.um(PECAS); return s; };
// Letra a letra, num alfabeto pequeno: estressa as bordas de cada expressão.
const LETRAS = ['aaabceikostuy', ':/\\@.-_+=', '  "\',;&?#()[]{}<>|*!', 'AZ019', 'éſ\u00a0\ufeff\u200b\n👑'].flatMap(g => [...g]);
const MOLDES = ['', 'http://', 'token', 'sid=', 'enc:', 'bearer ', 'cookie:', 'c:\\users\\', 'a@b.', 'auth "'];
const letras = () => { let s = ''; for (let i = r.inteiro(1, 4); i > 0; i--) { s += r.um(MOLDES); for (let j = r.inteiro(0, 30); j > 0; j--) s += r.um(LETRAS); } return s; };
const caso = (texto, limite) => limite === undefined ? { t: texto, s: sanitize(texto) } : { t: texto, l: limite, s: sanitize(texto, limite) };

const fixos = ['', ' ', 'token=abc', 'senha: "a b" fim', "key='x'", 'token="sem fim', 'a.token=1', ' .token=1', '-sid: 2', 'tokens = ;', 'token" : "x"', 'token\u00a0=\u00a0x',
  'Authorization: Bearer abc', 'set-cookie x', 'xcookie: 1', 'Cookie= a; b', 'Bearer abcdefg', 'Bearer abcdefgh', 'Bearerabcdefgh', 'xenc:AAA', 'enc:',
  'a@b.c', 'a@b', 'a@b..c', '@b.com', 'a.+-_@x-y.z.w.', 'C:\\Users\\Fulano de Tal\\AppData', 'C:\\Users\\Fulano', 'c:/users//x', 'C:\\Users\\a:b?c',
  'http://a', 'http://', 'a://!!', 'a://.', 'a://)', '1http://x/y', '_http://x/y', 'éhttp://x/y', 'x+http://h/p', 'veja (https://x.io/a_(b)).', 'https://x.io/a)]}',
  'https://u@v@h/p?x', 'https://h?x@y', 'https://h#x', 'A'.repeat(19), 'A'.repeat(20), 'A'.repeat(32), 'A_'.repeat(20), 'a/'.repeat(20), 'a/1'.repeat(10),
  'CODIGO_DE_ERRO_LONGO_DEMAIS_123', 'palavra ' + 'é'.repeat(600), '👑'.repeat(501), '👑'.repeat(500), 'x '.repeat(2100),
  'y'.repeat(3990) + ' token=segredo123456', 'z '.repeat(1995) + 'token=segredo123456', 'q'.repeat(4001), ('ab ' .repeat(1333)) + 'fim-cortado'];
const casos = fixos.map(t => caso(t));
for (const limite of [0, 1, 2, 5, 20, 2000]) for (const t of ['', 'ab', 'abcdef ghij', '👑👑👑', 'token=abc e mais texto']) casos.push(caso(t, limite));
const total = Number(process.env.CASOS || 3000);
for (let i = 0; i < total; i++) casos.push(caso(sopa(r.chance(0.02) ? 120 : 18), r.chance(0.05) ? r.inteiro(0, 30) : undefined));
for (let i = 0; i < total / 2; i++) casos.push(caso(letras()));
if (!process.env.SAIDA) for (let i = 0; i < 6; i++) casos.push(caso(sopa(5) + ' ab'.repeat(1320 + i) + sopa(30)));
gravar(process.env.SAIDA || path.join(__dirname, 'fixtures'), 'sanitize', { casos });
