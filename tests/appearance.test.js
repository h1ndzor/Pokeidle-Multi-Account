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
test('cada preferência exige valor e origem válidos e preserva as demais', () => {
  const { setAppearance } = require('../src/appearance'), { allowed } = require('../src/command-guard');
  const config = { appearance: appearanceOf({ palette: 'brasa' }) };
  for (const [key,value] of Object.entries({density:'compact', text:'large', motion:'off'})) {
    assert.ok(allowed('ui','set-'+key,value));
    assert.ok(!allowed('rail','set-'+key,value));
    assert.ok(!allowed('ui','set-'+key,{}));
    assert.throws(() => setAppearance(config,key,value,() => {throw Error('disco')}));
    assert.notEqual(config.appearance[key],value);
    setAppearance(config,key,value,()=>{});
  }
  assert.equal(config.appearance.palette,'brasa');
});
