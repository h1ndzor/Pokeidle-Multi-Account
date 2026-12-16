// Empacote separadamente para não reutilizar o app-update.yml do NSIS.
const base = require('./electron-builder.config.cjs');

module.exports = {
  ...base,
  directories: { ...base.directories, output: 'dist/portatil' },
  win: { ...base.win, target: 'portable' },
  portable: { artifactName: '${productName} Portable ${version}.${ext}' }
};
