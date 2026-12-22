'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { resolve } = require('../src/update-channel');
const pkg = require('../package.json');
const lock = require('../package-lock.json');

const configs = [
  ['instalador', require('../electron-builder.config.cjs')],
  ['portátil', require('../electron-builder.portatil.cjs')]
];
const root = path.join(__dirname, '..');

for (const [name, config] of configs) {
  test(`empacotamento móvel no asar: ${name}`, () => {
    const web = [
      'index.html', 'app.js', 'client.js', 'styles.css', 'manifest.webmanifest',
      'icon.svg', 'icon-192.png', 'icon-512.png',
      ...fs.readdirSync(path.join(root, 'src/mobile-web'), { recursive: true, withFileTypes: true })
        .filter(entry => entry.isFile())
        .map(entry => path.relative(path.join(root, 'src/mobile-web'), path.join(entry.parentPath, entry.name))
          .split(path.sep).join('/'))
    ];
    const files = [
      ...new Set(web.map(file => `src/mobile-web/${file}`)),
      'src/mobile-server.js', 'src/mobile-species.json', 'src/mobile-species.LICENSE'
    ];
    assert.notEqual(config.asar, false);
    for (const file of files) {
      assert.ok(fs.statSync(path.join(root, file)).isFile(), file);
      assert.ok(config.files.some(glob => !glob.startsWith('!') && path.matchesGlob(file, glob)), file);
      assert.ok(!config.files.some(glob => glob.startsWith('!') && path.matchesGlob(file, glob.slice(1))), file);
    }
  });
}

test('a 1.3.0-beta.1 resolve para beta e o lockfile acompanha a versão empacotada', () => {
  assert.equal(resolve(undefined, '1.3.0-beta.1'), 'beta');
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[''].version, pkg.version);
});
