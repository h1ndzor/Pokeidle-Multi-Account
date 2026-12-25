// Ligação do Passe no main.js: enquanto o app está fechando, a lista de páginas esvazia, para o clique
// automático não sair depois de o fechamento começar. Antes, closing só olhava auto/skip na montagem da fila.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');

function passeWiring() {
  const start = main.indexOf('const passe = createPasse({');
  const marker = '});';
  const end = main.indexOf(marker, start) + marker.length; // inclui o fechamento da chamada
  assert.ok(start > 0 && end > start, 'ligação do Passe encontrada no main.js');
  const captured = [];
  const context = {
    createPasse: args => captured.push(args),
    closing: true,
    accounts: [0, 1].map(i => ({ view: { webContents: { isDestroyed: () => false, id: i } } }))
  };
  vm.runInNewContext(main.slice(start, end), context);
  assert.equal(captured.length, 1);
  return { args: captured[0], context };
}

test('com o app fechando, a fila de páginas do Passe esvazia', () => {
  const { args, context } = passeWiring();
  assert.equal(args.pages().length, 0); // array vem do contexto do vm: compara pelo tamanho
  context.closing = false;
  assert.deepEqual(args.pages().map(p => p.id), [0, 1]);
  context.accounts[1].view.webContents.isDestroyed = () => true;
  assert.deepEqual(args.pages().map(p => p.id), [0]);
});
