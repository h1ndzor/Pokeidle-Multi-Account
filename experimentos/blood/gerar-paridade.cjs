'use strict';
// Gerador dos casos de paridade do piloto Blood (experimentos/blood).
// Roda o módulo ORIGINAL (src/hunt-ranking.js) com dados sintéticos
// determinísticos e emite:
//   fixturas.blood       - entradas em JSON embutidas (const strings)
//   paridade_tests.blood - testes Blood que afirmam a saída que o JS produziu
// Rodar com: node experimentos/blood/gerar-paridade.cjs
// As saídas esperadas vêm SEMPRE do JS original; nada aqui é estimado à mão.
const path = require('node:path');
const fs = require('node:fs');
const { normalizarRanking, melhorPor, melhorOutland, CAMPOS } = require(path.join(__dirname, '..', '..', 'src', 'hunt-ranking.js'));

// ---------- helpers de emissão ----------

function esc(s) {
  // para literais de texto em Blood (saídas já são limpas: sem controles)
  return s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
    .replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t');
}

function fmtF64(n) {
  if (Object.is(n, -0)) n = 0;
  if (!Number.isFinite(n)) throw new Error('taxa não finita na fixtura: ' + n);
  let s = String(n);
  if (/e/i.test(s)) throw new Error('notação exponencial não suportada na fixtura: ' + s);
  if (!s.includes('.')) s += '.0';
  return s;
}

function jsonDe(entrada) {
  const texto = JSON.stringify(entrada);
  if (texto.includes('"#')) throw new Error('entrada contém a sequência que fecha raw string: ' + JSON.stringify(texto.slice(0, 40)));
  return texto;
}

const CAMPOS_BLOOD = {
  regiao: 'regiao', nome: 'nome', slug: 'slug', nivel: 'nivel',
  xpH: 'xp_h', ouroH: 'ouro_h', abatesH: 'abates_h', shinyH: 'shiny_h',
  liberada: 'liberada', inviavel: 'inviavel', outland: 'outland',
};

function assercoesDeLinha(indent, nome, linha) {
  const a = [];
  a.push(indent + 'assert ' + nome + '.regiao == "' + esc(linha.regiao) + '"');
  a.push(indent + 'assert ' + nome + '.nome == "' + esc(linha.nome) + '"');
  a.push(indent + 'assert ' + nome + '.slug == "' + esc(linha.slug) + '"');
  if (!Number.isInteger(linha.nivel)) throw new Error('nível não é inteiro: ' + linha.nivel);
  a.push(indent + 'assert ' + nome + '.nivel == ' + linha.nivel);
  a.push(indent + 'assert ' + nome + '.xp_h == ' + fmtF64(linha.xpH));
  a.push(indent + 'assert ' + nome + '.ouro_h == ' + fmtF64(linha.ouroH));
  a.push(indent + 'assert ' + nome + '.abates_h == ' + fmtF64(linha.abatesH));
  a.push(indent + 'assert ' + nome + '.shiny_h == ' + fmtF64(linha.shinyH));
  a.push(indent + 'assert ' + nome + '.outland == ' + (linha.outland === null ? '.None' : '.Some(' + linha.outland + ')'));
  a.push(indent + 'assert ' + nome + '.liberada');
  a.push(indent + 'assert !' + nome + '.inviavel');
  return a;
}

// ---------- casos ----------

const CASOS = [];
function caso(titulo, entrada, extra) {
  CASOS.push(Object.assign({ titulo, entrada }, extra || {}));
}

const linha = (extra) => Object.assign({
  regiao: 'outland', nome: 'Rota 1', slug: 'rota-1', nivel: 10,
  xpH: 1000, ouroH: 100, abatesH: 50, shinyH: 0, liberada: true, inviavel: false,
}, extra);

// 01: linha válida básica
caso('linha valida basica', [linha()], {});
// 02: apelidos alternativos
caso('apelidos alternativos e regiao com espaco e maiuscula', [{
  regiao: 'Outland 5', name: 'Área 5', id: 'area-5', level: 20,
  xpTreinadorH: 2000, goldH: 5, kph: 80, shinyPorHora: 2,
  liberado: 'true', blocked: 0, numeroOutland: 5,
}], {});
// 03: slugs inválidos no meio de uma válida
caso('slugs invalidos sao descartados', [
  linha(),
  linha({ slug: 'ROTA-4' }),
  linha({ slug: 'rota_5' }),
  linha({ slug: 'rota 6' }),
  linha({ slug: 'a'.repeat(41) }),
  linha({ slug: null }),
  linha({ slug: 1 }),
  linha({ slug: {} }),
], {});
// 04: região inválida vs maiúscula válida
caso('regiao invalida cai e maiuscula ascii passa', [
  linha({ regiao: 'região!', slug: 'r-1' }),
  linha({ regiao: 'OUTLAND 9', slug: 'r-2' }),
], {});
// 05: níveis
caso('niveis invalidos caem e validos passam', [
  linha({ slug: 'n-ok', nivel: 10 }),
  linha({ slug: 'n-neg', nivel: -1 }),
  linha({ slug: 'n-nulo', nivel: null }),
  linha({ slug: 'n-frac', nivel: '10.5' }),
  linha({ slug: 'n-exp', nivel: '1e2' }),
  linha({ slug: 'n-alto', nivel: 100001 }),
  linha({ slug: 'n-limite', nivel: 100000 }),
  linha({ slug: 'n-texto', nivel: '42' }),
], {});
// 06: taxas inválidas derrubam; nula vira zero
caso('taxas invalidas derrubam a linha e nula vira zero', [
  linha({ slug: 't-neg', xpH: -5 }),
  linha({ slug: 't-abc', xpH: 'abc' }),
  linha({ slug: 't-inf', xpH: '1e999' }),
  linha({ slug: 't-bool', xpH: true }),
  linha({ slug: 't-obj', xpH: {} }),
  linha({ slug: 't-nula', xpH: null }),
  linha({ slug: 't-ausente' }),
], {});
// 07: taxas por texto e tetos
caso('taxas por texto e tetos', [
  linha({ slug: 'x-virgula', xpH: '1,5' }),
  linha({ slug: 'x-espacos', xpH: ' 42 ' }),
  linha({ slug: 'x-mais', xpH: '+7' }),
  linha({ slug: 'x-zeros', xpH: '007' }),
  linha({ slug: 'x-fracao', xpH: '0,25' }),
  linha({ slug: 'x-alto', xpH: '10000000000' }),
  linha({ slug: 'x-gigante', xpH: 1e308 }),
  linha({ slug: 'x-decimal', xpH: '10.0' }),
], {});
// 08: liberada aceita só true/1/'true'/'1'
caso('liberada aceita apenas true 1 true e 1', [
  linha({ slug: 'l-true', liberada: true }),
  linha({ slug: 'l-1', liberada: 1 }),
  linha({ slug: 'l-str', liberada: 'true' }),
  linha({ slug: 'l-str1', liberada: '1' }),
  linha({ slug: 'l-false', liberada: false }),
  linha({ slug: 'l-0', liberada: 0 }),
  linha({ slug: 'l-false-str', liberada: 'false' }),
  linha({ slug: 'l-sim', liberada: 'sim' }),
  linha({ slug: 'l-nula', liberada: null }),
  linha({ slug: 'l-obj', liberada: {} }),
  linha({ slug: 'l-arr', liberada: [] }),
], {});
// 09: inviável descarta
caso('inviavel descarta e valores falsos nao', [
  linha({ slug: 'i-true', inviavel: true, liberada: true }),
  linha({ slug: 'i-str', inviavel: 'true', liberada: true }),
  linha({ slug: 'i-1', inviavel: 1, liberada: true }),
  linha({ slug: 'i-false', inviavel: false, liberada: true }),
  linha({ slug: 'i-nula', inviavel: null, liberada: true }),
  linha({ slug: 'i-0str', inviavel: '0', liberada: true }),
], {});
// 10: nomes
caso('nomes com controles colapsados fallback e corte', [
  linha({ slug: 'm-ctrl', nome: 'Rota\t7 \n X' }),
  linha({ slug: 'm-sem-nome', nome: undefined }),
  linha({ slug: 'm-num', nome: 42 }),
  linha({ slug: 'm-longo', nome: 'a'.repeat(65) }),
  linha({ slug: 'm-acentos', nome: 'Área Nº5' }),
  linha({ slug: 'm-trailing', nome: 'x'.repeat(58) + '  y' }),
  linha({ slug: 'm-espacos', nome: 'A   B' }),
], {});
// 11: outland direto e sufixo
caso('outland direto teto e sufixo', [
  linha({ slug: 'o-dir', outland: 7 }),
  linha({ slug: 'o-dir-str', outland: '12' }),
  linha({ slug: 'o-dir-alto', outland: 20000 }),
  linha({ slug: 'o-dir-x', regiao: 'outland-3', outland: 'x' }),
  linha({ slug: 'o-sem-sufixo', regiao: 'outland' }),
  linha({ slug: 'o-longo', regiao: 'outland-12345' }),
  linha({ slug: 'o-traco', regiao: 'outland-' }),
  linha({ slug: 'o-zeros', regiao: 'outland-007' }),
  linha({ slug: 'o-neg', regiao: 'outland-8', outland: -1 }),
], {});
// 12: duplicadas
caso('slug duplicado mantem a primeira', [
  linha({ xpH: 1 }),
  linha({ xpH: 2 }),
  linha({ slug: 'outra', xpH: 3 }),
], {});
// 13: wrappers
caso('linhas vence itens no objeto do topo', { linhas: [linha()], itens: [linha({ slug: 'de-itens' })] }, { melhor: ['xp'] });
// 14: entradas que não são lista
caso('entradas que nao sao lista dao vazio', [null, 'x', 42, true, {}], {});
// 15: lixo dentro da lista
caso('lixo dentro da lista e ignorado', [null, 42, 'x', [], {}, linha()], {});
// 16: corte em 500
caso('lista gigante e cortada em 500', Array.from({ length: 600 }, (_, i) => linha({ slug: 's-' + i })), { amostra: [0, 499] });
// 17: campos personalizados (xpEspecial)
caso('campos personalizados com xpEspecial', [{
  regiao: 'outland', slug: 'x-1', nivel: 1, xpEspecial: 777, liberada: true,
}], { camposJs: { xpH: ['xpEspecial'] }, camposBlood: 'Campos { xp_h: ["xpEspecial"], ..campos_padrao() }' });
// 18: campos personalizados (slug/nível)
caso('campos personalizados com cod e nv', [{
  regiao: 'outland', cod: 'cod-9', nv: '30', liberada: 1,
}], { camposJs: { slug: ['cod'], nivel: ['nv'] }, camposBlood: 'Campos { slug: ["cod"], nivel: ["nv"], ..campos_padrao() }' });
// 19: cadeia de nulos nos apelidos
caso('nulos na cadeia de apelidos pulam para o proximo', [
  { regiao: null, regiaoNome: 'Outland 7', slug: 'c-1', nivel: 1, liberada: true },
  { regiao: null, regiaoNome: null, region: 'outland', slug: 'c-2', nivel: 1, liberada: true },
  { regiao: null, regiaoNome: null, region: null, slug: 'c-3', nivel: 1, liberada: true },
], {});
// 20: whitespace unicode na região
caso('espacos unicode na regiao viram traco', [
  linha({ regiao: 'Outland\n5', slug: 'w-1' }),
  linha({ regiao: 'Outland\u00a09', slug: 'w-2' }),
  linha({ regiao: '\u3000outland\u3000', slug: 'w-3' }),
  linha({ regiao: 'outland \u2003 5', slug: 'w-4' }),
], {});
// 21: limites de tamanho da região
caso('regiao no limite de trinta', [
  linha({ regiao: 'a'.repeat(30), slug: 'r-30' }),
  linha({ regiao: 'a'.repeat(31), slug: 'r-31' }),
], {});
// 22: empates do melhorPor (e objetivos inválidos)
caso('melhorPor empates objetivos e entradas vazias', [
  linha({ slug: 'a', xpH: 100, ouroH: 900, abatesH: 10, shinyH: 0 }),
  linha({ slug: 'b', xpH: 300, ouroH: 500, abatesH: 10, shinyH: 5 }),
  linha({ slug: 'c', xpH: 300, ouroH: 100, abatesH: 80, shinyH: 2 }),
], {
  melhor: ['xp', 'ouro', 'abates', 'shiny', 'gold', 'XP', ''],
  melhorVazio: [[], null, 'x', { linhas: [] }, { linhas: null }, { linhas: 'x' }, [linha({ slug: 'bad', liberada: false })]],
});
// 23: empate total do melhorPor fica com a primeira
caso('melhorPor empate total fica com a primeira', [
  linha({ slug: 't1', xpH: 300 }),
  linha({ slug: 't2', xpH: 300 }),
], { melhor: ['xp'] });
// 24: melhorOutland clássico
caso('melhorOutland escolhe numero mais alto e desempata por xp', [
  linha({ regiao: 'outland-2', slug: 'o2', outland: 2, abatesH: 999, xpH: 10 }),
  linha({ regiao: 'outland-5', slug: 'o5a', outland: 5, abatesH: 20, xpH: 10 }),
  linha({ regiao: 'outland-5', slug: 'o5b', outland: 5, abatesH: 60, xpH: 10 }),
  linha({ regiao: 'outland-5', slug: 'o5c', outland: 5, abatesH: 60, xpH: 99 }),
  linha({ regiao: 'kanto-1', slug: 'k', outland: 9, abatesH: 5000, xpH: 5000 }),
], { outland: true });
// 25: melhorOutland desempates dentro do número mais alto
caso('melhorOutland desempate por abates depois xp', [
  linha({ regiao: 'outland-4', slug: 'm1', abatesH: 50, xpH: 10 }),
  linha({ regiao: 'outland-4', slug: 'm2', abatesH: 50, xpH: 20 }),
  linha({ regiao: 'outland-4', slug: 'm3', abatesH: 50, xpH: 20 }),
  linha({ regiao: 'outland-4', slug: 'm4', abatesH: 10, xpH: 900 }),
], { outland: true });
// 26: melhorOutland empate total
caso('melhorOutland empate total fica com a primeira', [
  linha({ regiao: 'outland-4', slug: 'p1', abatesH: 10, xpH: 10 }),
  linha({ regiao: 'outland-4', slug: 'p2', abatesH: 10, xpH: 10 }),
], { outland: true });
// 27: melhorOutland sem número em nenhuma
caso('melhorOutland sem numero em nenhuma linha', [
  linha({ regiao: 'outland', slug: 'x', abatesH: 10 }),
  linha({ regiao: 'outland', slug: 'y', abatesH: 30 }),
  linha({ regiao: 'outland', slug: 'z', abatesH: 30, xpH: 5 }),
  linha({ regiao: 'kanto', slug: 'k', abatesH: 100 }),
], { outland: true });
// 28: melhorOutland vazio
caso('melhorOutland sem outland valida', [
  [linha({ regiao: 'kanto', slug: 'k' })],
  [],
  [linha({ slug: 'bad', liberada: false })],
  null,
], { outlandVazio: true });
// 29: duplicatas com corte (1200 alternadas)
caso('duplicadas em massa com corte', (() => {
  const rows = [];
  for (let i = 0; i < 1200; i++) {
    rows.push(i % 2 === 0 ? linha({ slug: 'dup', xpH: 9 }) : linha({ slug: 's-' + i, xpH: 1 }));
  }
  return rows;
})(), { amostra: [0, 250] });

// ---------- cálculo das expectativas (SEMPRE pelo JS original) ----------

const BLOCOS = [];
for (const c of CASOS) {
  const camposJs = c.camposJs;
  const saida = normalizarRanking(c.entrada, camposJs);
  const num = String(BLOCOS.length + 1).padStart(2, '0');
  const l = [];
  l.push('test "caso ' + num + ' - ' + c.titulo + '" {');
  l.push('    let entrada = std.json.Value.parse(C' + num + ')?');
  l.push('    let campos = ' + (c.camposBlood || 'campos_padrao()'));
  l.push('    let saida = normalizar_ranking(entrada, campos)');
  l.push('    assert saida.len() == ' + saida.length);
  const indices = c.amostra || saida.map((_, i) => i);
  for (const i of indices) {
    if (i >= saida.length) throw new Error('amostra fora da saída no caso ' + num);
    // `?` não propaga Option (só falha de Result) e fora de função que
    // devolve o mesmo enum é recusado; o padrão aceito é `is .Some`.
    l.push('    if saida.get_cloned(' + i + ') is .Some(l' + i + ') {');
    l.push(...assercoesDeLinha('        ', 'l' + i, saida[i]));
    l.push('    } else {');
    l.push('        assert false');
    l.push('    }');
  }
  if (c.melhor) {
    for (const objetivo of c.melhor) {
      const escolhida = melhorPor(c.entrada, objetivo, camposJs);
      if (escolhida === null) {
        l.push('    assert (melhor_por(entrada, "' + esc(objetivo) + '", campos) is .None)');
      } else {
        l.push('    if melhor_por(entrada, "' + esc(objetivo) + '", campos) is .Some(m' + BLOCOS.length + ') {');
        l.push(...assercoesDeLinha('        ', 'm' + BLOCOS.length, escolhida));
        l.push('    } else {');
        l.push('        assert false');
        l.push('    }');
      }
    }
  }
  if (c.melhorVazio) {
    for (let i = 0; i < c.melhorVazio.length; i++) {
      const vazio = melhorPor(c.melhorVazio[i], 'xp', camposJs);
      if (vazio !== null) throw new Error('esperava vazio no caso ' + num + ' item ' + i);
      const idFix = num + 'V' + i;
      l.push('    assert (melhor_por(std.json.Value.parse(V' + idFix + ')?, "xp", campos) is .None)');
      c['fix' + idFix] = JSON.stringify(c.melhorVazio[i]);
    }
  }
  if (c.outland) {
    const escolhida = melhorOutland(c.entrada, camposJs);
    if (escolhida === null) throw new Error('esperava outland no caso ' + num);
    l.push('    if melhor_outland(entrada, campos) is .Some(o' + BLOCOS.length + ') {');
    l.push(...assercoesDeLinha('        ', 'o' + BLOCOS.length, escolhida));
    l.push('    } else {');
    l.push('        assert false');
    l.push('    }');
  }
  if (c.outlandVazio) {
    for (let i = 0; i < c.outlandVazio.length; i++) {
      const vazio = melhorOutland(c.outlandVazio[i], camposJs);
      if (vazio !== null) throw new Error('esperava outland vazio no caso ' + num + ' item ' + i);
      const idFix = num + 'O' + i;
      l.push('    assert (melhor_outland(std.json.Value.parse(V' + idFix + ')?, campos) is .None)');
      c['fix' + idFix] = JSON.stringify(c.outlandVazio[i]);
    }
  }
  l.push('}');
  l.push('');
  BLOCOS.push({ num, l, fix: jsonDe(c.entrada), extras: c });
}

// ---------- emissão dos arquivos ----------

// Grava com exatamente um '\n' no fim do arquivo — sem linha em branco
// extra no EOF (git diff --check reprova linha vazia nova no fim).
function gravar(arquivo, linhas) {
  fs.writeFileSync(path.join(__dirname, arquivo), (linhas.join('\n') + '\n').replace(/\n+$/, '\n'));
}

const cabFix = [
  '// GERADO por experimentos/blood/gerar-paridade.cjs - não editar à mão.',
  '// Entradas sintéticas (JSON) do piloto; as saídas esperadas estão nos testes',
  '// de paridade (paridade_tests.blood) e foram calculadas pelo JS original.',
  'namespace hunt_ranking',
  '',
];
const linhasFix = [...cabFix];
const fixExtras = [];
for (const b of BLOCOS) {
  linhasFix.push('pub const C' + b.num + ': str = "' + esc(b.fix) + '"');
  for (const chave of Object.keys(b.extras)) {
    if (chave.startsWith('fix')) fixExtras.push([chave, b.extras[chave]]);
  }
}
for (const par of fixExtras) {
  const id = par[0].slice(3);
  linhasFix.push('pub const V' + id + ': str = "' + esc(par[1]) + '"');
}
gravar('fixturas.blood', linhasFix);

const cabTest = [
  '// GERADO por experimentos/blood/gerar-paridade.cjs - não editar à mão.',
  '// Paridade com o JS original: cada caso roda a mesma entrada JSON pela porta',
  '// em Blood e compara campo a campo com a saída que o JS original produziu',
  '// quando o gerador rodou (node experimentos/blood/gerar-paridade.cjs).',
  '// Inclui entradas vazias, empates, cortes de 500 linhas, duplicatas, nulos,',
  '// whitespace unicode, apelidos alternativos e campos personalizados.',
  'namespace hunt_ranking',
  '',
  'test "campos padrao identicos ao CAMPOS do original" {',
  '    let c = campos_padrao()',
  ...Object.keys(CAMPOS).map(k => '    assert c.' + CAMPOS_BLOOD[k] + ' == ' + JSON.stringify(CAMPOS[k])),
  '}',
  '',
];
const linhasTest = [...cabTest];
for (const b of BLOCOS) linhasTest.push(...b.l);
gravar('paridade_tests.blood', linhasTest);

let totalAsserts = 0;
for (const l of linhasTest) if (l.trim().startsWith('assert ')) totalAsserts++;
console.log('casos: ' + BLOCOS.length + ', testes: ' + (linhasTest.filter(x => x.startsWith('test ')).length) + ', asserts: ' + totalAsserts);
console.log('ok: fixturas.blood e paridade_tests.blood gerados');
