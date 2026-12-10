// A troca de paleta preserva as preferências quando o disco falha.
const test = require('node:test'), assert = require('node:assert/strict');
const { appearanceOf, setPalette } = require('../src/appearance');
test('valida paletas e recupera a aparência anterior se não salvar', () => {
  const config = { appearance: appearanceOf({ palette: 'inválida' }) };
  assert.equal(config.appearance.palette, 'gelo');
  setPalette(config, 'brasa', () => {});
  assert.throws(() => setPalette(config, 'nevoa', () => { throw Error('disco'); }));
  assert.throws(() => setPalette(config, {}, () => {}));
  assert.equal(config.appearance.palette, 'brasa');
});
