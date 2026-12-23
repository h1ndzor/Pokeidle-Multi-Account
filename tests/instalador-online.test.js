'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'installer', 'OnlineInstaller.cs'), 'utf8');
const readme = fs.readFileSync(path.join(root, 'installer', 'README.md'), 'utf8');
const between = (start, end) => {
  const a = source.indexOf(start), b = source.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, start);
  return source.slice(a, b);
};
const selectAsset = between('internal static Asset SelectAsset(Release release) {', 'internal static void Verify(');
const selfTest = between('static void SelfTest() {', 'static void ExpectFailure(');

test('a seleção confere tag, nome e URL da mesma versão', () => {
  assert.ok(source.includes('@"^v(\\d+)\\.(\\d+)\\.(\\d+)$"'), 'tag vX.Y.Z');
  assert.ok(source.includes('@"^PokeIdle-Multi-Setup-(\\d+)\\.(\\d+)\\.(\\d+)\\.exe$"'), 'nome do asset com versão');
  assert.ok(selectAsset.includes('string tagVersion = TagVersion(release.tag_name);'));
  assert.ok(selectAsset.includes('if (nameVersion != tagVersion)'));
  assert.ok(selectAsset.includes('"/releases/download/" + release.tag_name + "/" + found.name'));
  assert.ok(selectAsset.includes('url.AbsolutePath != expected'));
});

test('o autoteste usa fixture coerente e cobre as divergências de tag, nome e URL', () => {
  assert.ok(selfTest.includes('var release = new Release { tag_name = "v0.1.1"'), 'tag no caso feliz');
  assert.ok(selfTest.includes('"/releases/download/v0.1.1/PokeIdle-Multi-Setup-0.1.1.exe"'), 'URL coerente no caso feliz');
  assert.ok(selfTest.includes('release.tag_name = null; ExpectFailure'));
  assert.ok(selfTest.includes('release.tag_name = ""; ExpectFailure'));
  assert.ok(selfTest.includes('release.tag_name = "1.0.1"; ExpectFailure'));
  assert.ok(selfTest.includes('release.tag_name = "v1.3.0-beta.1"; ExpectFailure'));
  assert.ok(selfTest.includes('release.tag_name = "v1.3.0"; ExpectFailure'));
  assert.ok(selfTest.includes('PokeIdle-Multi-Setup-0.1.2.exe"; ExpectFailure'));
  assert.ok(selfTest.includes('PokeIdle-Multi-Setup-1.3.0-beta.1.exe"; ExpectFailure'));
  assert.ok(selfTest.includes('release.tag_name = "v1.3.0"; asset.name = "PokeIdle-Multi-Setup-1.2.0.exe"; ExpectFailure'));
  assert.ok(selfTest.includes('/releases/download/v0.1.1/test.exe"; ExpectFailure'));
  assert.ok(selfTest.includes('/releases/download/v0.1.0/PokeIdle-Multi-Setup-0.1.1.exe"; ExpectFailure'));
  assert.ok(selfTest.includes('release.draft = true; ExpectFailure'));
  assert.ok(selfTest.includes('release.assets = null; ExpectFailure'));
  assert.ok(selfTest.includes('TagVersion(target.tag_name) != "1.3.0"'));
  assert.ok(selfTest.includes('SelectAsset(target)'));
});

test('o instalador mostra a versão alvo e avisa antes de voltar para a estável', () => {
  assert.ok(source.includes('report("Versão alvo: " + version + ". Baixando o instalador…", 0)'));
  assert.ok(source.includes('status.Text = "Versão " + result.version + ": siga as instruções'));
  assert.ok(source.includes('se o app já está numa versão mais nova, isto volta para a estável'));
  assert.ok(readme.includes('tag da release (`vX.Y.Z`), o nome do arquivo e o último trecho da URL'));
  assert.ok(readme.includes('não consulta a versão instalada'));
});
