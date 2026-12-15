const fs = require('node:fs');

function verificarTag(tag, versao) {
  if (typeof versao !== 'string' || !/^1\.(0|[1-9]\d*)\.(0|[1-9]\d*)-beta\.(0|[1-9]\d*)$/.test(versao)) {
    throw Error('Esperada versão 1.X.Y-beta.N no package.json.');
  }
  if (tag !== 'v' + versao) throw Error('Tag diferente da versão do package.json.');
}

function notas(texto, versao) {
  const trecho = texto.split(/^##[ \t]+/m).slice(1)
    .find(secao => secao.split(/\s/, 1)[0] === versao);
  return trecho?.split('\n').slice(1).join('\n').trim() ||
    'Pré-lançamento de teste (beta). Não é a versão estável.';
}

if (require.main === module) {
  const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  verificarTag(process.argv[2], version);
  const texto = fs.existsSync('ATUALIZACOES.md') ? fs.readFileSync('ATUALIZACOES.md', 'utf8') : '';
  console.log(notas(texto, version));
}

module.exports = { verificarTag, notas };
