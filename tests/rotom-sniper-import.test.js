'use strict';
// Recuperação do IMPORTADOR da extensão (src/rotom-sniper.js, copyExtension):
// manifesto corrompido na origem não começa nada pela metade; manifesto
// alterado durante a cópia não troca o destino; rename que falha na troca faz
// rollback e o que já funcionava continua no lugar, com a cópia refeita na
// tentativa seguinte. Fixtures fictícias em pasta temporária nova; nada usa
// git, rede nem dados reais.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { copyExtension } = require('../src/rotom-sniper');

const man = (extra = {}) => JSON.stringify({ manifest_version: 3, name: 'Rotom Sniper - Assistente PokeIdle', version: '1.2.3', ...extra });

function comExtensao(t, nome, manifesto) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'rotom-import-'));
  t.after(() => fs.rmSync(raiz, { recursive: true, force: true }));
  const dir = path.join(raiz, nome);
  fs.mkdirSync(path.join(dir, 'js'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'manifest.json'), manifesto === undefined ? man() : manifesto);
  fs.writeFileSync(path.join(dir, 'popup.html'), '<html></html>');
  fs.writeFileSync(path.join(dir, 'js', 'a.js'), '// content script fictício');
  return { raiz, dir };
}

test('manifesto corrompido na origem: nada é iniciado e o destino continua intacto', t => {
  const { raiz, dir } = comExtensao(t, 'fonte', '{manifest_version:3');
  const destino = path.join(raiz, 'destino');
  fs.mkdirSync(destino);
  fs.writeFileSync(path.join(destino, 'marcador.txt'), 'antes');
  assert.throws(() => copyExtension(dir, destino), SyntaxError);
  assert.equal(fs.readFileSync(path.join(destino, 'marcador.txt'), 'utf8'), 'antes'); // o que funcionava segue
  assert.deepEqual(fs.readdirSync(destino).sort(), ['marcador.txt']); // nenhum arquivo novo no destino
  assert.equal(fs.existsSync(destino + '.novo'), false); // área de troca nem chegou a ser criada
  assert.equal(fs.existsSync(destino + '.antigo'), false);
});

test('manifesto alterado durante a cópia: destino não é trocado e a tentativa seguinte funciona', t => {
  const { raiz, dir } = comExtensao(t, 'fonte');
  const destino = path.join(raiz, 'destino');
  fs.mkdirSync(destino);
  fs.writeFileSync(path.join(destino, 'marcador.txt'), 'antes');
  const fresh = destino + '.novo';
  const fsTroca = {
    ...fs,
    readFileSync: (p, ...resto) => (String(p).startsWith(fresh + path.sep) && String(p).endsWith('manifest.json'))
      ? man({ version: '9.9.9' }) // leitura do staged adulterada no meio da cópia
      : fs.readFileSync(p, ...resto),
  };
  assert.throws(() => copyExtension(dir, destino, fsTroca), /Manifesto alterado durante a cópia\./);
  assert.equal(fs.readFileSync(path.join(destino, 'marcador.txt'), 'utf8'), 'antes'); // destino intacto
  assert.ok(fs.existsSync(fresh)); // área de troca fica para a próxima tentativa limpar (comportamento atual)
  const copiado = copyExtension(dir, destino); // tentativa seguinte, fs normal
  assert.equal(copiado.version, '1.2.3');
  assert.equal(fs.readFileSync(path.join(destino, 'manifest.json'), 'utf8'), man());
  assert.equal(fs.readFileSync(path.join(destino, 'popup.html'), 'utf8'), '<html></html>');
});

test('rename que falha na troca: rollback devolve o destino antigo e a cópia pode ser refeita', t => {
  const { raiz, dir } = comExtensao(t, 'fonte');
  const destino = path.join(raiz, 'destino');
  fs.mkdirSync(destino);
  fs.writeFileSync(path.join(destino, 'manifest.json'), man({ version: '0.9.0' })); // cópia antiga em uso
  fs.writeFileSync(path.join(destino, 'popup.html'), '<html>antiga</html>');
  let renames = 0;
  const fsFalha = {
    ...fs,
    renameSync: (a, b) => {
      renames++;
      if (renames === 2) { const e = new Error('EBUSY simulado na troca'); e.code = 'EBUSY'; throw e; } // destino→antigo ok; novo→destino falha
      return fs.renameSync(a, b);
    },
  };
  assert.throws(() => copyExtension(dir, destino, fsFalha), e => e.code === 'EBUSY');
  assert.equal(fs.readFileSync(path.join(destino, 'manifest.json'), 'utf8'), man({ version: '0.9.0' })); // rollback: versão antiga de volta
  assert.equal(fs.readFileSync(path.join(destino, 'popup.html'), 'utf8'), '<html>antiga</html>');
  const deNovo = copyExtension(dir, destino); // refaz sem o fs quebrado
  assert.equal(deNovo.version, '1.2.3');
  assert.equal(fs.readFileSync(path.join(destino, 'manifest.json'), 'utf8'), man());
});
