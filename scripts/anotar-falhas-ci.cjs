// O resumo do reporter spec (Node 24) repete só as falhas, agora com o erro.
const { stripVTControlCharacters } = require('node:util');
const log = stripVTControlCharacters(require('node:fs').readFileSync(process.argv[2], 'utf8'));
const lines = log.split(/\r?\n/).map(line => line.trim());
const summary = lines.lastIndexOf('✖ failing tests:');
let count = 0;
for (let i = summary + 1; i < lines.length && count < 20; i++) {
  if (!lines[i].startsWith('✖ ')) continue;
  const location = (lines[i - 1] || '').replace(/^test at /, '');
  const name = lines[i].slice(2).replace(/ \([\d.]+ms\)$/, '');
  const error = summary >= 0 ? lines[i + 1] : '';
  const message = [summary >= 0 && location, name.slice(0, 190), error].filter(Boolean).join(' — ');
  console.log('::error::' + message.slice(0, 300)
    .replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A'));
  count++;
}
if (!count) console.log('::error::npm test falhou sem resumo de testes do Node 24.');
