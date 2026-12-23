'use strict';
// Robustez do extension-check: manifesto corrompido, falha de disco simulada,
// caminhos hostis e limites numéricos. Sondas confirmaram cada expectativa;
// nada aqui usa git nem histórico, fixtures nascem em pasta temporária nova.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { read, identity, inspectTree, directory, local } = require('../src/extension-check');

// Par fixado (chave pública SPKI P-256 e o id Chromium derivado dela).
const KEY = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEdDBDl8fN4UzyDpWhtAbhSTotatWBKIhALKjey3fxoN8WxmvjZ4/j6QMWkWxntvX2dt9NjCGe1XRquO0pfZ84Jg==';
const ID = 'nnoeojljlodpbbgofbgldcjfpblkciih';
const ERRO = /Extensão inválida:/; // sem âncora: assert.throws confere String(erro) = 'Error: ...'

const man = (extra = {}) => JSON.stringify({ manifest_version: 3, name: 'Rotom Sniper - Assistente PokeIdle', version: '1.2.3', ...extra });

function comCaso(t, nome, manifesto) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'ext-check-'));
  t.after(() => fs.rmSync(raiz, { recursive: true, force: true }));
  const dir = path.join(raiz, nome);
  fs.mkdirSync(dir);
  if (manifesto !== undefined) fs.writeFileSync(path.join(dir, 'manifest.json'), manifesto);
  return dir;
}

test('manifesto mínimo válido passa e tolera BOM', t => {
  assert.equal(read(comCaso(t, 'ok', man()), fs).version, '1.2.3');
  assert.equal(read(comCaso(t, 'bom', '\uFEFF' + man()), fs).version, '1.2.3');
});

test('manifesto corrompido ou vazio recusa sem meia-resposta', t => {
  assert.throws(() => read(comCaso(t, 'quebrado', '{manifest_version:3'), fs), SyntaxError);
  assert.throws(() => read(comCaso(t, 'vazio', ''), fs), SyntaxError);
  assert.throws(() => read(comCaso(t, 'lista', '[1]'), fs), ERRO);
  assert.throws(() => read(comCaso(t, 'nulo', 'null'), fs), ERRO);
});

test('limites numéricos do manifesto: versão e nome', t => {
  for (const versao of ['0', '0.0', '01.0', '1.65536', '1.2.3.4.5', '1..2']) {
    assert.throws(() => read(comCaso(t, 'v' + versao, man({ version: versao })), fs), ERRO, 'versão ' + versao);
  }
  assert.equal(read(comCaso(t, 'vteto', man({ version: '65535.65535.65535.65535' })), fs).version, '65535.65535.65535.65535');
  assert.throws(() => read(comCaso(t, 'n76', man({ name: 'R'.repeat(76) })), fs), ERRO);
  assert.equal(read(comCaso(t, 'n75', man({ name: 'R'.repeat(75) })), fs).name.length, 75);
  assert.throws(() => read(comCaso(t, 'nbranco', man({ name: '   ' })), fs), ERRO);
});

test('arquivo gigante, ausente ou symlink recusa sem ler conteúdo', t => {
  const dirGrande = comCaso(t, 'grande');
  fs.writeFileSync(path.join(dirGrande, 'manifest.json'), 'x'.repeat(1024 * 1024 + 1));
  assert.throws(() => read(dirGrande, fs), ERRO);
  assert.throws(() => read(comCaso(t, 'ausente'), fs), /ENOENT/);
  const dirLink = comCaso(t, 'link');
  fs.symlinkSync(path.join(path.dirname(dirLink), 'grande', 'manifest.json'), path.join(dirLink, 'manifest.json'));
  assert.throws(() => read(dirLink, fs), ERRO);
});

test('falha de disco na leitura propaga o erro original, não vira aceite', t => {
  const disco = {
    lstatSync: () => ({ isFile: () => true, isDirectory: () => true, isSymbolicLink: () => false, nlink: 1, size: 10 }),
    readFileSync: () => { const e = new Error('input/output error'); e.code = 'EIO'; throw e; },
  };
  assert.throws(() => read('/fake/ext', disco), e => e.code === 'EIO');
});

test('caminhos hostis: local()', () => {
  for (const bom of ['popup.html', 'a/b/c.js', 'x.png', 'a/b .js']) assert.equal(local(bom), true, bom);
  for (const ruim of ['', '../x', 'a/../b.js', 'a//b.js', 'a/b.js.', 'a/b ', 'a\\b.js', 'a:', 'a\u0000b', '/abs', 0, null, {}]) {
    assert.equal(local(ruim), false, String(ruim));
  }
});

test('directory recusa .. sem tocar no disco e propaga falhas reais', t => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'ext-dir-'));
  t.after(() => fs.rmSync(raiz, { recursive: true, force: true }));
  assert.throws(() => directory(raiz + '/irmao/../x'), ERRO); // '..' na string recusa antes de tocar o disco
  assert.throws(() => directory(raiz + '/sub/../../fim'), ERRO);
  directory(raiz, fs);
  assert.throws(() => directory(path.join(raiz, 'sumiu'), fs), /ENOENT/);
  const arquivo = path.join(raiz, 'f.txt');
  fs.writeFileSync(arquivo, 'x');
  assert.throws(() => directory(arquivo, fs), ERRO);
  const link = path.join(raiz, 'atalho');
  fs.symlinkSync(raiz, link);
  assert.throws(() => directory(link, fs), ERRO);
});

function discoSimulado(entradas, falhas = {}) {
  return {
    lstatSync(p) {
      if (falhas.lstat) { const e = new Error('input/output error'); e.code = 'EIO'; throw e; }
      const e = entradas.get(p) ?? (p === '/fake' || p === '/' ? { dir: true } : undefined); // pais da raiz simulada
      if (!e) { const err = new Error('ENOENT'); err.code = 'ENOENT'; throw err; }
      return { isDirectory: () => !!e.dir, isSymbolicLink: () => !!e.link, isFile: () => !e.dir, nlink: e.nlink ?? 1, size: e.size ?? 1 };
    },
    readdirSync(p) {
      if (falhas.readdir) { const e = new Error('input/output error'); e.code = 'EIO'; throw e; }
      const fora = [];
      for (const k of entradas.keys()) {
        const rel = path.relative(p, k);
        if (rel && k.startsWith(p + path.sep)) fora.push(rel.split(path.sep)[0]); // nome hostil listado de propósito
      }
      return [...new Set(fora)].sort();
    },
  };
}

test('árvore: profundidade 16 passa, 17 recusa', () => {
  const arvore = prof => {
    const m = new Map([['/fake/ext', { dir: true }]]);
    let p = '';
    for (let i = 0; i < prof; i++) { p = path.join(p, 'd' + i); m.set(path.join('/fake/ext', p), { dir: true }); }
    m.set(path.join('/fake/ext', p, 'f.js'), { size: 1 });
    return discoSimulado(m);
  };
  inspectTree('/fake/ext', arvore(16));
  assert.throws(() => inspectTree('/fake/ext', arvore(17)), ERRO);
});

test('árvore: limites de tamanho por arquivo e no total', () => {
  const um = new Map([['/fake/ext', { dir: true }], ['/fake/ext/a.js', { size: 32 * 1024 * 1024 }]]);
  inspectTree('/fake/ext', discoSimulado(um));
  um.set('/fake/ext/a.js', { size: 33 * 1024 * 1024 });
  assert.throws(() => inspectTree('/fake/ext', discoSimulado(um)), ERRO);
  const cinco = new Map([['/fake/ext', { dir: true }]]);
  for (let i = 0; i < 5; i++) cinco.set('/fake/ext/f' + i + '.js', { size: 30 * 1024 * 1024 });
  assert.throws(() => inspectTree('/fake/ext', discoSimulado(cinco)), ERRO); // 150 MiB > 128
});

test('árvore: link físico, symlink e nome hostil recusam', () => {
  const duro = new Map([['/fake/ext', { dir: true }], ['/fake/ext/h.js', { nlink: 2 }]]);
  assert.throws(() => inspectTree('/fake/ext', discoSimulado(duro)), ERRO);
  const atalho = new Map([['/fake/ext', { dir: true }], ['/fake/ext/s', { dir: true, link: true }]]);
  assert.throws(() => inspectTree('/fake/ext', discoSimulado(atalho)), ERRO);
  const subir = new Map([['/fake/ext', { dir: true }], ['/fake/ext/..', { dir: true }]]); // '..' como nome listado
  assert.throws(() => inspectTree('/fake/ext', discoSimulado(subir)), ERRO);
  const nulo = new Map([['/fake/ext', { dir: true }], ['/fake/ext/\u0000x.js', { size: 1 }]]); // caractere de controle no nome
  assert.throws(() => inspectTree('/fake/ext', discoSimulado(nulo)), ERRO);
  assert.throws(() => inspectTree('/fake/../ext', discoSimulado(new Map([['/fake/ext', { dir: true }]]))), ERRO);
});

test('árvore: falha de disco na listagem propaga o código original', () => {
  const m = new Map([['/fake/ext', { dir: true }]]);
  const disco = discoSimulado(m, { readdir: true });
  assert.throws(() => inspectTree('/fake/ext', disco), e => e.code === 'EIO');
});

test('identity: chave fixada deriva o id esperado', () => {
  identity({ key: KEY }, ID);
  identity({ key: KEY }, ID, ID);
  identity({ id: ID }, ID);
  identity({}, undefined, undefined); // nada a conferir não lança
  identity({ id: 'a'.repeat(32) }); // id válido sem fonte de comparação
});

test('identity: ids inválidos e divergentes recusam', () => {
  for (const ruim of ['ABC', 'A'.repeat(32), 'a'.repeat(31), 'q'.repeat(32), 'a'.repeat(32) + 'x', 7, null]) {
    assert.throws(() => identity({}, undefined, ruim), ERRO, 'browserId ' + String(ruim).slice(0, 10));
  }
  assert.throws(() => identity({}, 'b'.repeat(32), ID), ERRO); // browserId ≠ esperado
  assert.throws(() => identity({ key: KEY, id: 'a'.repeat(32) }, ID), ERRO); // id ≠ derivado
  assert.throws(() => identity({ key: KEY }, 'b'.repeat(32)), ERRO); // esperado ≠ derivado
});

test('identity: chave malformada recusa; DER inválida propaga erro de cripto', () => {
  assert.throws(() => identity({ key: 'A'.repeat(8193) }), ERRO); // acima do limite
  assert.throws(() => identity({ key: 'a!b'.padEnd(100, 'a') }), ERRO); // caracteres fora do base64
  assert.throws(() => identity({ key: '////' + KEY.slice(4) }), /asymmetric key/);
});
