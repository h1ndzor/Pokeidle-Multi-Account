// Gera tests/fixtures/rare_tracker.json rodando o JS original. Entradas sinteticas.
const fs = require('node:fs');
const path = require('node:path');
const js = require('../../../../src/rare-tracker');
const MAX = 2251799813685247; // Math.floor(Number.MAX_SAFE_INTEGER / 4); o módulo não exporta MAX
const valides = [[[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], [[1, 2, 3], [4, 5, 6], [7, 8, 9], [10, 11, 12]],
  [[MAX, 0, 1], [0, MAX, 1], [0, 0, MAX], [1, 1, 1]], [[9007199254740991, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]],
  [[-1, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], [[0.5, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]],
  [[0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], [[], [0, 0, 0], [0, 0, 0], [0, 0, 0]], [], [[0, 0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]],
  [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], [[9007199254740993, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], null, 42, 'x'];
const validCases = valides.map(r => ({ rows: r === undefined ? '__undefined__' : r, saida: js.valid(r) }));
const describeCases = [[[0, 0, 0], 'vazio'], [[1, 0, 0], 'so shiny'], [[0, 1, 0], 'so lendario'], [[0, 0, 1], 'so abate'],
  [[10, 4, 40], 'razao 4'], [[3, 0, 1], 'terco'], [[7, 0, 2], 'sete meios'], [[1, 1, 1000000], 'milhao'],
  [[MAX, 1, MAX], 'tudo maximo'], [[2, 0, 5], 'dois quintos'], [[1234567, 890, 2345678], 'grandes'], [[1000000, 0, 3000000], 'tres milhoes']].map(([r]) => ({ rows: r, saida: js.summary([r])[0] }));
const addCases = [];
for (const [id, key] of [[0, 0], [3, 2], [4, 0], [-1, 0], [1.5, 0], [0, 3], [0, -1], [0, 1.5], ['0', 0], [0, '0']]) {
  const rows = js.empty();
  const base = JSON.parse(JSON.stringify(rows));
  js.add(rows, id, key);
  addCases.push({ id, key, base, rows });
}
const rowsTeto = [[MAX, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
const baseTeto = JSON.parse(JSON.stringify(rowsTeto));
js.add(rowsTeto, 0, 0);
addCases.push({ id: 0, key: 0, base: baseTeto, rows: rowsTeto });

// open com fs falso
function fakeFs(conteudo, tamanho, enoent) {
  return {
    statSync: () => { if (enoent) { const e = new Error('nope'); e.code = 'ENOENT'; throw e; } return { size: tamanho }; },
    readFileSync: () => { if (enoent) { const e = new Error('nope'); e.code = 'ENOENT'; throw e; } return conteudo; },
    writeFileSync: (file, texto) => { gravados.push({ file, texto }); },
    renameSync: (de, para) => { renomeados.push([de, para]); }
  };
}
const gravados = [], renomeados = [];
const opens = [
  { nome: 'ausente', make: () => fakeFs('', 0, true) },
  { nome: 'grande', conteudo: '[]', tamanho: 1025 },
  { nome: 'borda1024', conteudo: JSON.stringify([[1, 2, 3], [4, 5, 6], [7, 8, 9], [10, 11, 12]]), tamanho: 1024 },
  { nome: 'json-quebrado', conteudo: '{', tamanho: 10 },
  { nome: 'linhas-invalidas', conteudo: '[[0,0,0]]', tamanho: 10 },
  { nome: 'validas', conteudo: JSON.stringify([[1, 0, 0], [0, 2, 0], [0, 0, 3], [4, 5, 6]]), tamanho: 60 }
];
const openCases = opens.map(o => {
  gravados.length = renomeados.length = 0;
  const fsEscolhido = o.make ? o.make() : fakeFs(o.conteudo, o.tamanho, false);
  const inst = js.open('/arquivo', fsEscolhido);
  const entrada = { tamanho: o.tamanho || 0, conteudo: o.conteudo === undefined ? null : o.conteudo, ausente: Boolean(o.make) };
  const linhas0 = inst.lines();
  inst.record(0, 0);
  inst.record(1, 1);
  inst.record(4, 0);
  inst.record(0, 3);
  const antesFlush = gravados.length;
  inst.flush();
  const gravadoFlush = gravados.slice();
  inst.flush();
  inst.reset();
  const gravadoReset = gravados.slice();
  const linhasFim = inst.lines();
  return { nome: o.nome, entrada, linhas0, antesFlush, gravadoFlush, gravadoReset, linhasFim };
});
// bloqueado: record nao conta, reset destrava
{
  gravados.length = renomeados.length = 0;
  const inst = js.open('/x', fakeFs('lixo', 10, false));
  const bloqueado = inst.lines();
  inst.record(0, 0);
  inst.flush();
  const gravadoBloqueado = gravados.slice();
  inst.reset();
  const linhasPos = inst.lines();
  openCases.push({ nome: 'bloqueado-reset', bloqueado, gravadoBloqueado, linhasPos });
}
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures/rare_tracker.json'), JSON.stringify({ valid: validCases, describe: describeCases, add: addCases, open: openCases }) + '\n');
console.log(validCases.length + describeCases.length + addCases.length + openCases.length + ' casos');
