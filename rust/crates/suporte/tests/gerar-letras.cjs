// Gera src/letras.rs: as faixas de /[\p{L}\p{N}_]/u do Node. Tabela inteira, para não depender do Unicode do compilador
// (`char::is_alphanumeric` usa outra propriedade e outra versão). Gera também fixtures/letras.json, conferida ponto a ponto.
'use strict';
const fs = require('node:fs'), path = require('node:path');
const { gravar } = require('./gerar-comum.cjs');
const pontos = function* () { for (let c = 0; c < 0x110000; c++) if (c < 0xD800 || c > 0xDFFF) yield c; };
const faixas = teste => { const f = []; for (const c of pontos()) if (teste(String.fromCodePoint(c))) { if (f.at(-1)?.[1] === c - 1) f.at(-1)[1] = c; else f.push([c, c]); } return f; };
const L = /^[\p{L}\p{N}_]$/u;
const sobra = faixas(s => L.test(s));
const hex = n => '0x' + n.toString(16);
let linhas = [], linha = '   ';
for (const [a, b] of sobra) { const item = ` (${hex(a)}, ${hex(b)}),`; if (linha.length + item.length > 150) { linhas.push(linha); linha = '   '; } linha += item; }
linhas.push(linha);
fs.writeFileSync(path.join(__dirname, '../src/letras.rs'), `//! GERADO por tests/gerar-letras.cjs (Unicode ${process.versions.unicode}). Não editar à mão.
//! Faixas de \`/[\\p{L}\\p{N}_]/u\`.
const FAIXAS: [(u32, u32); ${sobra.length}] = [
${linhas.join('\n')}
];

/// \`/[\\p{L}\\p{N}_]/u\`.
pub fn palavra(c: char) -> bool {
    let n = c as u32;
    let i = FAIXAS.partition_point(|f| f.1 < n);
    FAIXAS.get(i).is_some_and(|f| n >= f.0)
}

/// Dobra simples de maiúsculas (o \`i\` com \`u\`). Junta também I, i e ı: apaga a mais, nunca a menos.
pub fn dobra(c: char) -> char {
    fn um(mut i: impl Iterator<Item = char>, c: char) -> char {
        match (i.next(), i.next()) {
            (Some(x), None) => x,
            _ => c,
        }
    }
    let grande = um(c.to_uppercase(), c);
    um(grande.to_lowercase(), grande)
}
`);
// Pares que o /iu do JS considera iguais: cada ponto com as suas variantes de caixa.
const pares = [];
for (const c of pontos()) {
  const s = String.fromCodePoint(c), re = /[\\^$.*+?()[\]{}|\/]/.test(s) ? null : new RegExp('^' + s + '$', 'iu');
  if (!re) continue;
  for (const v of new Set([s.toLowerCase(), s.toUpperCase(), s.toLowerCase().toUpperCase(), s.toUpperCase().toLowerCase(), s === 'ẞ' ? 'ß' : s]))
    if (v !== s && [...v].length === 1 && re.test(v)) pares.push([c, v.codePointAt(0)]);
}
gravar(path.join(__dirname, 'fixtures'), 'letras', { palavra: [faixas(s => L.test(s)).flat()], iguais: [pares.flat()] });
