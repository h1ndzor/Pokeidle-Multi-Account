// Apoio aos geradores: sorteio com semente fixa, espera das promessas e gravação congelada.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

function sorteio(semente) {
  let s = semente >>> 0;
  const proximo = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const inteiro = (min, max) => min + Math.floor(proximo() * (max - min + 1));
  return { proximo, inteiro, um: lista => lista[Math.floor(proximo() * lista.length)], chance: p => proximo() < p };
}

const assentar = () => new Promise(resolve => setImmediate(resolve));
const copia = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
// O resultado do original ou a mensagem do erro que ele lança.
function tentar(f) {
  try { return { saida: copia(f()) }; } catch (e) { return { erro: String(e?.message ?? e) }; }
}

// Um caso por linha, para o diff continuar legível. Campo ausente = `undefined`.
function gravar(nome, dados) {
  const pasta = path.join(__dirname, 'fixtures');
  fs.mkdirSync(pasta, { recursive: true });
  const texto = '{\n' + Object.entries(dados).map(([chave, valor]) => JSON.stringify(chave) + ':' +
    (Array.isArray(valor) ? '[\n' + valor.map(v => JSON.stringify(v)).join(',\n') + '\n]' : JSON.stringify(valor))).join(',\n') + '\n}\n';
  fs.writeFileSync(path.join(pasta, nome + '.json'), texto);
  console.log(nome + ': ' + Object.entries(dados).map(([k, v]) => k + '=' + (Array.isArray(v) ? v.length : 1)).join(' ') +
    ' (' + Buffer.byteLength(texto) + ' bytes)');
}

module.exports = { sorteio, assentar, copia, tentar, gravar };
