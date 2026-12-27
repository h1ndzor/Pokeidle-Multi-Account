// Gera fixtures/extension_check.json rodando src/extension-check.js sobre um disco em memória.
// As chaves públicas são de teste e ficam congeladas em fixtures/extension_chaves.json (só geradas se o arquivo faltar).
'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { sorteio, gravar } = require('./gerar-comum.cjs');
const { criarDisco } = require('./disco-falso.cjs');
const { read, identity, inspectTree, directory, local } = require('../../../../src/extension-check');
const r = sorteio(33), MiB = 1024 * 1024;
const passa = f => { try { f(); return true; } catch { return false; } };

// ---- local e directory ----
const nomes = ['a.js', 'sub/a.js', '', '/', '/a', 'a/', 'a//b', '.', '..', '../a', 'a/../b', 'a/./b', 'a.', 'a ', ' a', 'a. /b', 'a\\b', 'C:x', 'C:\\x', 'a%2e', '%', 'a\u0000', 'a\u001f', 'a\u007f', '*.js', 'ção.js', '...', 'a..b', '.a', 'http://x', 'a?b', '\n', null, 5, [], ['a']];
const locais = nomes.map(v => ({ v, sai: local(v) }));
const arvoreBase = [['/', { t: 'd' }], ['/r', { t: 'd' }], ['/r/e', { t: 'd' }], ['/r/link', { t: 'l' }], ['/r/link/e', { t: 'd' }], ['/r/arq', { t: 'f' }], ['/r/fifo', { t: 'o' }]];
const pastas = ['/', '/r', '/r/e', '/r/e/', '/r//e', '/r/./e', '/r/x/../e', '/r/link', '/r/link/e', '/r/arq', '/r/nada', '/r/fifo', '/r/arq/x'].map(p => ({ p, sai: passa(() => directory(p, criarDisco(arvoreBase, path).fs)) }));

// ---- árvore ----
const arvores = [];
const arvore = (nome, itens, falhas = []) => { const a = [['/', { t: 'd' }], ['/r', { t: 'd' }], ...itens]; arvores.push({ nome, a, falhas, sai: passa(() => inspectTree('/r', criarDisco(a, path, falhas).fs)) }); };
arvore('vazia', []);
arvore('simples', [['/r/a', { t: 'f' }], ['/r/s', { t: 'd' }], ['/r/s/b', { t: 'f', c: 'x' }]]);
arvore('link para arquivo', [['/r/a', { t: 'l' }]]);
arvore('link no fundo', [['/r/s', { t: 'd' }], ['/r/s/b', { t: 'l' }]]);
arvore('nome a mais no arquivo (hardlink)', [['/r/a', { t: 'f', n: 2 }]]);
arvore('sem contagem', [['/r/a', { t: 'f', n: 0 }]]);
arvore('dispositivo', [['/r/a', { t: 'o' }]]);
arvore('nome ruim', [['/r/a%2e', { t: 'f' }]]); arvore('nome com ponto', [['/r/a.', { t: 'f' }]]); arvore('nome com barra do Windows', [['/r/a\\b', { t: 'f' }]]); arvore('nome com fluxo', [['/r/a:b', { t: 'f' }]]);
arvore('32 MiB', [['/r/a', { t: 'f', z: 32 * MiB }]]); arvore('32 MiB + 1', [['/r/a', { t: 'f', z: 32 * MiB + 1 }]]);
arvore('128 MiB', [1, 2, 3, 4].map(i => ['/r/' + i, { t: 'f', z: 32 * MiB }])); arvore('128 MiB + 1', [...[1, 2, 3, 4].map(i => ['/r/' + i, { t: 'f', z: 32 * MiB }]), ['/r/5', { t: 'f', z: 1 }]]);
const fundo = n => Array.from({ length: n }, (_, i) => ['/r' + '/d'.repeat(i + 1), { t: 'd' }]);
arvore('16 níveis', fundo(16)); arvore('17 níveis', fundo(17));
const muitos = n => Array.from({ length: n }, (_, i) => ['/r/f' + i, { t: 'f' }]);
arvore('4096 itens', muitos(4096)); arvore('4097 itens', muitos(4097));
arvore('falha no lstat', [['/r/a', { t: 'f' }]], [{ op: 'lstat', p: '/r/a', n: 1 }]); arvore('falha no segundo lstat', [['/r/a', { t: 'f' }]], [{ op: 'lstat', p: '/r/a', n: 2 }]); arvore('falha ao listar', [], [{ op: 'readdir', p: '/r', n: 1 }]);
// As duas grandes vão como receita, não item a item.
for (const c of arvores) if (c.a.length > 1000) { c.muitos = c.a.length - 2; c.a = c.a.slice(0, 2); }

// ---- manifesto ----
const M = { manifest_version: 3, name: 'Extensão', version: '1.2.3' };
const manifestos = [];
const texto = (nome, no) => { const a = [['/', { t: 'd' }], ['/r', { t: 'd' }], ['/r/manifest.json', no]]; let m = null; try { m = read('/r', criarDisco(a, path).fs); } catch { /* recusado */ } manifestos.push({ nome, no, sai: m === null ? null : JSON.stringify(m) }); };
const man = (nome, extra) => texto(nome, { t: 'f', c: JSON.stringify({ ...M, ...extra }) });
man('mínimo', {});
for (const c of ['', '{', 'null', '[]', '5', '"x"', '{}', '{"a":1}{"b":2}', '// x\n{}']) texto('texto ' + c, { t: 'f', c });
const j = JSON.stringify(M);
texto('BOM', { t: 'f', c: '\ufeff' + j }); texto('dois BOM', { t: 'f', c: '\ufeff\ufeff' + j }); texto('chave repetida', { t: 'f', c: j.slice(0, -1) + ',"version":"9.9","name":"Outro"}' }); texto('__proto__', { t: 'f', c: j.slice(0, -1) + ',"__proto__":{"key":"x"}}' });
texto('UTF-8 inválido no nome', { t: 'f', b: Buffer.concat([Buffer.from('{"manifest_version":3,"version":"1","name":"a'), Buffer.from([0xff, 0xe2, 0x82]), Buffer.from('b"}')]).toString('base64') });
texto('link', { t: 'l' }); texto('pasta', { t: 'd' }); texto('hardlink', { t: 'f', c: j, n: 2 }); texto('1 MiB', { t: 'f', c: j, z: MiB }); texto('1 MiB + 1', { t: 'f', c: j, z: MiB + 1 });
for (const v of [1, 2, 3, 4, '3', 3.5, null, true]) man('mv ' + v, { manifest_version: v });
for (const v of ['', ' ', '\u00a0', 'x'.repeat(75), 'x'.repeat(76), '😀'.repeat(37), '😀'.repeat(38), 5, null, []]) man('nome', { name: v });
for (const v of ['1', '0', '0.0', '0.1', '1.2.3.4', '1.2.3.4.5', '01', '1.02', '65535', '65536', '99999', '100000', '1.', '.1', '1..2', '1a', ' 1', '1\n', '-1', '', 1, null, '1.0.0.65535', '٣']) man('versão ' + JSON.stringify(v), { version: v });
const V = [null, true, 0, 5, '', 'a.js', '../a', 'C:\\x', [], ['a'], ['../x'], [''], [5], {}, { a: 'b.js' }, { 16: 'i.png' }, { 16: '../i' }, { 16: 5 }, { default_popup: 'p.html' }, { default_popup: '/p' }, { default_popup: null }, { default_icon: 'i.png' }, { default_icon: { 1: 'http://x' } }, { default_icon: null }, { page: 'o.html' }, { page: '%2e' },
  { service_worker: 's.js' }, { service_worker: '..' }, { scripts: ['a.js'] }, { scripts: 'a.js' }, { scripts: ['a:b'] }, { scripts: null }, { pages: ['x.html'] }, { pages: ['x/'] }, { default_path: 'x' }, { default_path: 'x\\y' }, { newtab: 'n.html' }, { newtab: 'https://x' }, [{}], [null], [{ matches: ['a'] }], [{ matches: [], js: ['a.js'] }], [{ matches: ['a'], js: ['a.js'] }], [{ matches: ['a'], js: [], css: ['a.css'] }], [{ matches: ['a'], js: ['../a'] }],
  [{ matches: ['a'], js: null, css: ['a.css'] }], [{ matches: 'a', js: ['a.js'] }], [{ matches: [''], js: ['a.js'] }], [{ matches: ['a'], js: 'abc' }], [{ resources: ['a.js'] }], [{ resources: ['%2e%2e/x'] }], [{ resources: 'a' }], ['a.js', '/b'], ['a.js', 'b.js']];
for (const k of ['short_name', 'action', 'browser_action', 'page_action', 'options_ui', 'background', 'side_panel', 'sandbox', 'chrome_url_overrides', 'permissions', 'optional_permissions', 'host_permissions', 'optional_host_permissions', 'icons', 'options_page', 'devtools_page', 'content_scripts', 'web_accessible_resources'])
  for (const v of V) man(k, { [k]: v });
for (const v of V) man('war v2', { manifest_version: 2, web_accessible_resources: v });

// ---- identidade ----
const arq = path.join(__dirname, 'fixtures/extension_chaves.json');
if (!fs.existsSync(arq)) {
  const gera = (tipo, o) => crypto.generateKeyPairSync(tipo, o).publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const chaves = { rsa1024: gera('rsa', { modulusLength: 1024 }), rsa2048: gera('rsa', { modulusLength: 2048 }), rsa2048e3: gera('rsa', { modulusLength: 2048, publicExponent: 3 }), p256: gera('ec', { namedCurve: 'prime256v1' }), p384: gera('ec', { namedCurve: 'P-384' }), ed25519: gera('ed25519'), pss: gera('rsa-pss', { modulusLength: 1024 }) };
  fs.writeFileSync(arq, JSON.stringify(chaves, null, 1) + '\n'); console.log('chaves novas congeladas');
}
const chaves = JSON.parse(fs.readFileSync(arq, 'utf8'));
const idDe = b64 => crypto.createHash('sha256').update(Buffer.from(b64, 'base64')).digest('hex').slice(0, 32).replace(/./g, d => String.fromCharCode(97 + parseInt(d, 16)));
const rsa = Buffer.from(chaves.rsa1024, 'base64');
const len = n => n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255];
const tlv = (t, ...c) => { const b = Buffer.concat(c.map(x => Buffer.from(x))); return Buffer.concat([Buffer.from([t, ...len(b.length)]), b]); };
const OID = [0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01];
const montar = (n, e, { nulo = [5, 0], sobra = [], bits = 0, fim = [] } = {}) => tlv(0x30, tlv(0x30, OID, nulo), tlv(0x03, [bits], tlv(0x30, tlv(2, n), tlv(2, e), sobra)), fim).toString('base64');
const N = [0, ...crypto.createHash('sha512').update('n').digest()].map((b, i, a) => i === 1 ? b | 0x80 : i === a.length - 1 ? b | 1 : b), E = [1, 0, 1];
const formas = { ...Object.fromEntries(Object.entries(chaves)), montada: montar(N, E), n_par: montar([...N.slice(0, -1), 2], E), n_negativo: montar(N.slice(1), E), n_zero: montar([0], E), n_pequeno: montar([0, 0x8f], E), e_um: montar(N, [1]), e_par: montar(N, [2]), e_negativo: montar(N, [0x80]), e_zero: montar(N, [0]), e_grande: montar(N, [1, 2, 3, 4, 5]),
  n_zeros: montar([0, 0, ...N.slice(1)], E), sem_nulo: montar(N, E, { nulo: [] }), sobra_dentro: montar(N, E, { sobra: [2, 1, 1] }), bits_1: montar(N, E, { bits: 1 }), sobra_fora: montar(N, E, { fim: [0, 0] }), cortada: rsa.subarray(0, -1).toString('base64'), byte_a_mais: Buffer.concat([rsa, Buffer.from([0])]).toString('base64'),
  sem_preenchimento: chaves.rsa2048.replace(/=+$/, ''), preenchimento_demais: chaves.rsa1024.replace(/=+$/, '') + '======', url: chaves.rsa1024.replace(/\+/g, '-'), quebra: chaves.rsa1024 + '\n', meio: 'AB=CD', vazia: '', invalida: 'invalid', iguais: '==', longa: 'A'.repeat(8193), oid_trocado: Buffer.from(rsa.map((b, i) => i === 15 ? 9 : b)).toString('base64'), parametro_trocado: Buffer.from(rsa.map((b, i) => i === 16 ? 9 : b)).toString('base64') };
const identidades = [], A = 'a'.repeat(32), P = 'p'.repeat(32);
const ident = (nome, m, esperado, navegador) => identidades.push({ nome, m, esperado: esperado ?? null, navegador: navegador ?? null, sai: passa(() => identity(m, esperado, navegador)) });
for (const e of [undefined, '', A]) for (const b of [undefined, A, P, 'curto', 'q'.repeat(32), A + '\n']) for (const m of [{}, { id: A }, { id: P }, { id: 'x' }, { id: null }, { id: A.toUpperCase() }]) ident('ids', m, e, b);
for (const [nome, key] of Object.entries(formas)) { const d = idDe(key); ident(nome, { key }); ident(nome + ' com id certo', { key }, d, d); ident(nome + ' com id errado', { key }, A); ident(nome + ' com id próprio', { key, id: d }); ident(nome + ' com id próprio errado', { key, id: A }); }
for (const key of [null, 5, {}, []]) ident('chave de outro tipo', { key });
gravar(path.join(__dirname, 'fixtures'), 'extension_check', { locais, base: [arvoreBase], pastas, arvores, manifestos, identidades });
