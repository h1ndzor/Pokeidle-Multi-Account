// O caminho de volta: o JS abre o que o Rust gravou. Não faz parte do `cargo test`.
//   DADOS_SAIDA=<pasta> cargo test -p dados --test compatibilidade
//   node rust/crates/dados/tests/conferir-js.cjs <pasta> [pasta-com-src-de-outra-versao]
process.env.TZ = 'UTC';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const [saida, fontes = path.join(__dirname, '../../../../src')] = process.argv.slice(2);
const carregar = nome => fs.existsSync(path.join(fontes, nome + '.js')) ? require(path.resolve(fontes, nome)) : null;
const ler = nome => fs.readFileSync(path.join(saida, nome), 'utf8');
const esperado = require('./fixtures/compatibilidade.json');

const periodos = carregar('period-summary'), historico = carregar('history');
for (const nome of ['period-stats.json', 'period-stats-do-legado.json', 'period-stats-da-1.3.json']) {
  const copia = path.join(saida, nome + '.js-leu');
  fs.copyFileSync(path.join(saida, nome), copia);
  const store = periodos.open(copia, fs);
  const lido = store.snapshot(); // lança se o arquivo tiver sido recusado
  assert.deepEqual(lido, JSON.parse(ler(nome)));
  assert.ok(Object.keys(lido.days).length > 0);
  // O JS continua gravando por cima do que o Rust deixou.
  store.record(0, 2, Date.UTC(2026, 11, 20)); store.flush();
  assert.equal(periodos.open(copia, fs).snapshot().days['2026-12-20'][0][2], 1);
  fs.rmSync(copia);
  console.log('ok ' + nome + ': ' + Object.keys(lido.days).length + ' dias');
}
assert.equal(ler('period-stats.json'), esperado.periodStats);
assert.equal(historico.csv(periodos.open(path.join(saida, 'period-stats.json'), fs).snapshot(),
  { now: new Date(Date.UTC(2026, 11, 11, 23, 59)), accountCount: 2 }), ler('historico.csv'));
console.log('ok historico.csv');

const estoque = carregar('estoque');
if (estoque) {
  const texto = ler('estoque.json');
  assert.equal(estoque.serializar(estoque.desserializar(texto)), texto);
  console.log('ok estoque.json');
}
const controle = carregar('estoque-resumo');
if (controle) {
  const prefs = JSON.parse(ler('preferences.json'));
  const c = controle.createResumoEstoque({ prefs });
  assert.deepEqual([c.ultimoDe(0), c.pendenteDe(0), c.ultimoDe(1), c.pendenteDe(1)],
    [Date.UTC(2026, 11, 10, 23, 59, 2), null, null, Date.UTC(2026, 11, 10, 23, 59, 1)]);
  console.log('ok preferences.json');
}
