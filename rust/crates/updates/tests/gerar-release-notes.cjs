// Gera tests/fixtures/release-notes.json rodando o JS original. Entradas sintéticas e o arquivo do teste.
const { gravar } = require('./gerar-comum.cjs');
const { isVersion, plain, parseNotes, notesFor, seenVersionOf, createReleaseNotes, MAX_LINES, MAX_LINE } =
  require('../../../../src/release-notes');

// No formato do arquivo real (o mesmo do teste JS): título geral, texto de fora, seções por versão,
// título menor, seção que não é de versão, linhas continuadas e separadores.
const FILE = [
  '# Atualizações do aplicativo', '',
  '**Esta é uma beta e pode ter bugs.** As opções novas começam desligadas.', '',
  '## 2.0.0 — pré-lançamento', '',
  'O que mudou desde a 1.0:',
  '- **Atividade:** página redesenhada para acompanhar os avisos.',
  '- **Instalação manual:** use o instalador completo (`Setup 2.0.0.exe`) e siga o [guia de release](docs/GUIA-RELEASE.md).',
  '',
  '- **Contas:** barra única com cápsulas numeradas, Grid/Colunas/Foco.',
  '  A coluna da direita do Foco recolhe pela seta ou com **Ctrl+Alt+J**.',
  '\tE também por atalho (recuo com tabulação).',
  'Parágrafo de texto',
  'que continua na linha seguinte.',
  '',
  '### Título menor',
  '1. Primeiro item numerado',
  '2) Segundo',
  '10. Décimo com dois dígitos',
  '> citação simples',
  '  >   citação com recuo e espaços  ',
  '-x sem espaço não é item',
  '---',
  '***',
  '___',
  '--',
  '',
  '## 2.0.0-rc.1',
  '',
  '## 1.9.0',
  '',
  '- A Twitch é experimental e começa desligada.',
  '',
  '**Esta é uma beta.** Aviso no meio.',
  '',
  '- **Visual:** tema Pulso.',
  '',
  '## Para quem usa',
  '',
  'O aplicativo instalado procura versões novas ao iniciar.',
  '- **Janela:** isto não é novidade de versão.',
  '',
  '### Título de terceiro nível fora de versão',
  'texto',
  '',
  '## Como o código funciona',
  '',
  'texto',
  ''
].join('\n');

const versoes = [];
const aceitas = ['1.0.0', '0.4.7', '1.2.3.4', '1.0.0-beta.4', '1.0.0+build.1', '1.0.0-beta.4-rc.2', '1.0.0-a', '1.0.0-4',
  '1.0.0+x-y', '10.20.30-beta.10', '1.0.0-beta.4+build.1', '0.0.0', '1.0.0-' + 'a'.repeat(40)];
const rejeitadas = ['v1.0.0', '1.0', '1.0.0 beta', 'beta.4', '', ' ', '1.0.0 ', ' 1.0.0', '__proto__', 'constructor',
  'x'.repeat(49), 42, null, undefined, ['1.0.0'], {}, true, 1.5, '1.0.0+', '1.0.0-',
  '1.0.0-a_b', '1.0.0-a.b_c', '1.2.3.', '1.2.3.4.5', '1.2.3.4-', '１.0.0', '1.0.0-beta.4 ', '1.0.0+build+', '1e2.3.4',
  '01.02.003', '1.0.0-..', '1.0.0-.', '1.0.0.0.0', '1.0.0-ß', '𝟏.0.0'];
for (const v of [...aceitas, ...rejeitadas]) versoes.push([v === undefined ? null : v, isVersion(v)]);
// Limite de 48 unidades UTF-16, não de caracteres.
versoes.push(['1.0.0-' + 'a'.repeat(42), true]); // 48 unidades
versoes.push(['1.0.0-' + 'a'.repeat(43), false]); // 49 unidades
versoes.push(['1.0.0-' + '𝕏'.repeat(21), isVersion('1.0.0-' + '𝕏'.repeat(21))]); // 48 unidades
versoes.push(['1.0.0-' + '𝕏'.repeat(22), isVersion('1.0.0-' + '𝕏'.repeat(22))]); // 50 unidades

const textos = [
  '**Atividade:** página redesenhada para acompanhar os avisos.',
  '- **Navegação:** trilho com **Ctrl+Alt+J** e *itálico*.',
  'use `Setup 2.0.0.exe` e siga o [guia de release](docs/GUIA-RELEASE.md)',
  '![legenda da imagem](img.png) e [texto do link](https://exemplo.com/a?b=1)',
  '![](vazio.png) e [](sem texto)',
  '[a](b) [c](d)',
  '[a] (b) e [a](b c) e [a](b(c)) ficam',
  '_sublinhado_, __init__, snake_case_name, 2 * 3 * 4, 3*4*5, a*b',
  '  espaços    repetidos   e\ttabulações  ',
  '<b>marcação</b> e https://exemplo.com ficam',
  '**Aberto sem fechar e *sinal solto',
  '',
  '*a*', '_a_', '__a__', '**a**',
  '***a***', '*a**b*', '**a *b* c**', '*_a_*', '*a_b*', '_a*b_',
  'sublinhado_a', 'a_b', 'x * a * y', '* a *', 'a *b* c', '*b*a*',
  '`a`', '`a` com `b c`', 'a `[código](não-link)` b',
  'a `solto', '``', '` `', '``vazio``',
  '[]', '()', '![x]( y )', '*', '_', '**', '`',
  '𝕏 *a* 𝕏', 'emoji 🎉 **negrito** fim', '\u00a0espaços\u3000 e NBSP',
  'várias   palavras \u00a0 e\ttabs', 'a**b**c', 'a_b_c', '2**3', '4*5**6*7',
  '[texto com **negrito** dentro](x)', '![img com _itálico_](u.png)',
  '*bold no fim**', '**bold no fim*', 'a_b *c* _d', '**a** e **b**'
];

const analises = [];
const entradas = [FILE, '\ufeff' + FILE.split('\n').join('\r\n'), FILE.replace(/\n/g, '\r\n')];
for (const entrada of entradas) analises.push([entrada, parseNotes(entrada)]);
const estranhos = ['## 2.0.0\n- um\n## 1.9.0\n- dois\n## 2.0.0 — de novo\n- três',
  '## 2.0.0\n## 1.9.0\n## 2.0.0\n- só no fim', '## 2.0.0\n- ' + 'a'.repeat(1000),
  '## 2.0.0\n' + Array.from({ length: MAX_LINES + 20 }, (_, i) => '- item ' + i).join('\n'),
  '## 2.0.0\n- ' + 'b'.repeat(400) + '\n  ' + 'c'.repeat(400),
  '## 2.0.0\n- ' + 'a'.repeat(590) + ' ' + 'b'.repeat(20),
  '## 2.0.0\n   ', '## 2.0.0\n>\t- item citado e recuado',
  '## v1.0.0\n\n- item', '## 1.0\n\n- item', '## Versão 2.0.0\n\n- item', '## Próxima versão\n\n- item',
  '## 2.0.0.5.6\n\n- item', '##1.0.0\n- x', '# Título\n- item', '####### sete\n- x', '##\n- x', '## \n- x',
  '#### 1.0.0\n- x', '##### 1.0.0\n- sub', '###### 1.0.0\n- sub', '## 2.0.0\n### Sub\ntexto do sub\n- item',
  '## 2.0.0\ntexto\n### Sub menor\ncontinua', '## 2.0.0\n1. um\n2) dois\n10. dez\n- traço\n* estrela\n+ mais',
  '## 2.0.0\n-    ', '## 2.0.0\n- ', '## 2.0.0\n\n', '## 2.0.0', '', 'só texto, sem título',
  '\r\n\r\n## 2.0.0\r\n- item\r\n', '## 2.0.0\rlinha com CR solto\n- item',
  '## 2.0.0\n> citação\n> > citação dupla\n>continua sem espaço',
  '## 2.0.0\n**negrito** texto **depois**', '## 2.0.0\ncontinua\ncom indentação\n- item\n  continua o item',
  '## 2.0.0\n- item\nnovo parágrafo', '## 2.0.0\n### Sub\n- item do sub\nnão-recuado depois do item',
  undefined, null, 42, {}, [['# 2.0.0']], true, 1.5, '𝕏'];
for (const e of estranhos) analises.push([e === undefined ? null : e, parseNotes(e)]);

const consultas = [];
for (const v of ['2.0.0', '1.9.0', '2.0.0-rc.1', '3.0.0', 'lixo', '__proto__', null, 42, '', '1.0']) {
  consultas.push([FILE, v === undefined ? null : v, notesFor(FILE, v)]);
}
consultas.push([null, '2.0.0', notesFor(null, '2.0.0')]);
consultas.push([undefined, '2.0.0', notesFor(undefined, '2.0.0')]);
consultas.push([FILE, '𝕏.0.0', notesFor(FILE, '𝕏.0.0')]);

const vistas = [];
for (const v of ['1.0.0-beta.4', '1.9.0', 'lixo', '1.0', '', ' v1.0.0', 42, null, undefined, ['1.0.0-beta.4'], {}, true]) {
  vistas.push([v === undefined ? null : v, seenVersionOf(v)]);
}

// Cenários da fábrica: versão, já vista, leitura e gravação; sequência de operações com erros.
function rodarCenario({ versao = '2.0.0', vista = '1.9.0', leitura = { tipo: 'texto' }, gravarFalha = false, ops }) {
  const gravadas = [], erros = [], visoes = [];
  const ler = leitura.tipo === 'erro' ? () => { throw Error('ENOENT'); }
    : leitura.tipo === 'valor' ? () => leitura.valor
    : () => FILE;
  const notas = createReleaseNotes({
    version: versao === null ? undefined : versao,
    seen: vista === null ? undefined : vista,
    read: ler,
    persist: () => { if (gravarFalha) throw Error('disco cheio'); gravadas.push(versao === null ? undefined : versao); }
  });
  for (const op of ops) {
    if (op === 'ver') {
      const v = notas.view();
      visoes.push(v === null ? null : v);
    } else if (op === 'iniciar') {
      try { notas.start(); erros.push(null); } catch (e) { erros.push(e.message); }
    } else if (op === 'dispensar') {
      try { visoes.push(notas.dismiss()); erros.push(null); } catch (e) { erros.push(e.message); visoes.push(null); }
    }
  }
  return { visoes, gravadas, erros };
}

const cenarios = [];
const fluxos = [
  { nome: 'primeira execução', vista: '', ops: ['ver', 'iniciar', 'ver', 'iniciar', 'ver'] },
  { nome: 'mesma versão', vista: '2.0.0', ops: ['iniciar', 'ver', 'dispensar', 'ver'] },
  { nome: 'atualização pendente', vista: '1.9.0', ops: ['ver', 'iniciar', 'ver', 'dispensar', 'ver', 'dispensar', 'ver'] },
  { nome: 'volta para versão anterior', versao: '1.9.0', vista: '2.0.0', ops: ['ver'] },
  { nome: 'versão sem seção', versao: '3.0.0', ops: ['ver', 'iniciar', 'ver'] },
  { nome: 'arquivo ausente', leitura: { tipo: 'erro' }, ops: ['ver', 'iniciar', 'ver'] },
  { nome: 'arquivo com valor estranho', leitura: { tipo: 'valor', valor: 42 }, ops: ['ver', 'iniciar'] },
  { nome: 'arquivo undefined', leitura: { tipo: 'valor', valor: undefined }, ops: ['ver', 'iniciar'] },
  { nome: 'gravação falha no iniciar', vista: '', gravarFalha: true, ops: ['iniciar', 'iniciar', 'ver'] },
  { nome: 'gravação falha ao dispensar', gravarFalha: true, ops: ['ver', 'dispensar', 'ver', 'dispensar'] },
  { nome: 'versão inválida', versao: 'lixo', vista: '', ops: ['ver', 'iniciar', 'dispensar'] },
  { nome: 'versão nula', versao: null, vista: '', ops: ['ver', 'iniciar', 'dispensar'] },
  { nome: 'vista inválida', vista: 'lixo', ops: ['ver', 'iniciar'] },
  { nome: 'vista igual', vista: '2.0.0', ops: ['ver', 'iniciar'] }
];
for (const f of fluxos) cenarios.push({ leitura: { tipo: 'texto' }, versao: '2.0.0', vista: '1.9.0', gravarFalha: false, ...f, saida: rodarCenario({ ...f, ops: f.ops }) });

// Fábrica sem parâmetros nenhum (tudo nos valores padrão).
cenarios.push({ nome: 'sem parâmetros', versao: '', vista: '', leitura: { tipo: 'valor', valor: '' },
  ops: ['ver', 'iniciar', 'ver', 'dispensar', 'ver'], saida: rodarCenario({ versao: '', vista: '', leitura: { tipo: 'valor', valor: '' }, ops: ['ver', 'iniciar', 'ver', 'dispensar', 'ver'] }) });

const FUNDA = String.fromCharCode(96);
gravar('release-notes', {
  constantes: { MAX_LINES, MAX_LINE },
  arquivo: FILE,
  versoes,
  textos: textos.map(t => [t.split('`').join(FUNDA), plain(t.split('`').join(FUNDA))]),
  analises,
  consultas,
  vistas,
  cenarios
});
