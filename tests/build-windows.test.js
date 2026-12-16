const test = require('node:test');
const assert = require('node:assert/strict');
const { scripts } = require('../package.json');
const installer = require('../electron-builder.config.cjs');
const portable = require('../electron-builder.portatil.cjs');

test('o portátil não altera o instalador NSIS nem o provedor de atualizações', () => {
  assert.equal(scripts.dist, 'electron-builder --config electron-builder.config.cjs --win nsis --x64 --publish never');
  assert.equal(installer.win.target, 'nsis');
  assert.equal(installer.directories.output, 'dist');
  assert.equal(installer.artifactName, undefined);
  assert.equal(installer.win.artifactName, undefined);
  assert.equal(installer.nsis.artifactName, undefined);
  assert.deepEqual(installer.publish, [
    { provider: 'github', owner: 'h1ndzor', repo: 'Pokeidle-Multi-Account', releaseType: 'release' }
  ]);
});

test('o portátil é gerado sozinho, com nome e diretório próprios, sem publicação', () => {
  assert.equal(scripts['dist:portatil'], 'electron-builder --config electron-builder.portatil.cjs --win portable --x64 --publish never');
  assert.equal(portable.win.target, 'portable');
  assert.equal(portable.directories.output, 'dist/portatil');
  assert.equal(portable.portable.artifactName, '${productName} Portable ${version}.${ext}');
});
