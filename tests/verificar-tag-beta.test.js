const test = require('node:test');
const assert = require('node:assert/strict');
const { verificarTag, notas } = require('../scripts/verificar-tag-beta');

test('publicação aceita a tag exata de uma beta 1.x', () => {
  verificarTag('v1.0.0-beta.8', '1.0.0-beta.8');
});

test('publicação rejeita estável e outros canais', () => {
  for (const v of ['1.0.0', '1.0.0-alpha.1', '2.0.0-beta.1']) {
    assert.throws(() => verificarTag('v' + v, v), /Esperada versão/);
  }
});

test('publicação exige correspondência da tag com package.json', () => {
  for (const tag of ['v1.0.0-beta.9', '1.0.0-beta.8', 'v1.0.0-beta.8\n']) {
    assert.throws(() => verificarTag(tag, '1.0.0-beta.8'), /Tag diferente/);
  }
});

test('publicação rejeita formatos ambíguos e sufixos', () => {
  for (const n of ['08', '7.1', '8+build', 'x', '8;echo', '']) {
    const v = '1.0.0-beta.' + n;
    assert.throws(() => verificarTag('v' + v, v), /Esperada versão/);
  }
});

test('notas isolam a seção exata ou usam o aviso padrão', () => {
  const texto = '## 1.0.0-beta.80\nA\n## 1.0.0-beta.8 — teste\r\n\r\n- B\r\n## 1.0.0-beta.7\nC';
  assert.equal(notas(texto, '1.0.0-beta.8'), '- B');
  assert.equal(notas(texto, '1.0.0-beta.9'), 'Pré-lançamento de teste (beta). Não é a versão estável.');
});
