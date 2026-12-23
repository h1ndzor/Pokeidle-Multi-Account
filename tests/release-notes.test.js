// Novidades da versão: leitura do ATUALIZACOES.md, a decisão de mostrar e a integração no processo principal, sem Electron.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { isVersion, plain, parseNotes, notesFor, seenVersionOf, createReleaseNotes, MAX_LINES, MAX_LINE } = require('../src/release-notes');
const { exportOf, parseBackup, mergeInto } = require('../src/backup');

// No formato do arquivo real: título geral, texto de fora, uma seção por versão (com sufixo no título), título menor e seções
// que não são de versão nenhuma.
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
  '  E também por atalho.',
  'Parágrafo de texto',
  'que continua na linha seguinte.',
  '',
  '### Título menor',
  '1. Primeiro item numerado',
  '2) Segundo',
  '> citação',
  '---',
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
const PARSED = {
  '2.0.0': [
    { bullet: false, text: 'O que mudou desde a 1.0:' },
    { bullet: true, text: 'Atividade: página redesenhada para acompanhar os avisos.' },
    { bullet: true, text: 'Instalação manual: use o instalador completo (Setup 2.0.0.exe) e siga o guia de release.' },
    { bullet: true, text: 'Contas: barra única com cápsulas numeradas, Grid/Colunas/Foco. A coluna da direita do Foco recolhe pela seta ou com Ctrl+Alt+J. E também por atalho.' },
    { bullet: false, text: 'Parágrafo de texto que continua na linha seguinte.' },
    { bullet: false, text: 'Título menor' },
    { bullet: true, text: 'Primeiro item numerado' },
    { bullet: true, text: 'Segundo' },
    { bullet: false, text: 'citação' }
  ],
  '1.9.0': [
    { bullet: true, text: 'A Twitch é experimental e começa desligada.' },
    { bullet: false, text: 'Esta é uma beta. Aviso no meio.' },
    { bullet: true, text: 'Visual: tema Pulso.' }
  ]
};

test('versão aceita é a mesma da tela Sobre: três números, com ou sem sufixo, e curta', () => {
  const { about } = require('../src/settings-tools');
  for (const value of ['1.0.0', '1.0.0-beta.4', '1.2.3.4', '1.0.0+build.1', '1.0.0-beta.4-rc.2', '0.4.7']) assert.equal(isVersion(value), true, value);
  for (const value of ['v1.0.0', '1.0', '1.0.0 beta', 'beta.4', '', '1.0.0 ', '__proto__', 'constructor', 'x'.repeat(49), 42, null, undefined, ['1.0.0']]) {
    assert.equal(isVersion(value), false, String(value));
    assert.equal(about(value).appVersion, 'indisponível', String(value));
  }
  for (const value of ['1.0.0-beta.4', 'v1', 7, undefined]) assert.equal(isVersion(value), about(value).appVersion !== 'indisponível', 'mesma regra nas duas pontas: ' + value);
});

test('texto puro tira as marcações do Markdown e deixa o resto como está', () => {
  assert.equal(plain('**Atividade:** página redesenhada para acompanhar os avisos.'), 'Atividade: página redesenhada para acompanhar os avisos.');
  assert.equal(plain('- **Navegação:** trilho com **Ctrl+Alt+J** e *itálico*.'), '- Navegação: trilho com Ctrl+Alt+J e itálico.');
  assert.equal(plain('use \`Setup 2.0.0.exe\` e siga o [guia de release](docs/GUIA-RELEASE.md)'), 'use Setup 2.0.0.exe e siga o guia de release');
  assert.equal(plain('![legenda da imagem](img.png) e [texto do link](https://exemplo.com/a?b=1)'), 'legenda da imagem e texto do link');
  assert.equal(plain('_sublinhado_, __init__, snake_case_name, 2 * 3 * 4, 3*4*5, a*b'), 'sublinhado, __init__, snake_case_name, 2 * 3 * 4, 3*4*5, a*b');
  assert.equal(plain('  espaços    repetidos   e\ttabulações  '), 'espaços repetidos e tabulações');
  assert.equal(plain('<b>marcação</b> e https://exemplo.com ficam'), '<b>marcação</b> e https://exemplo.com ficam');
  assert.equal(plain('**Aberto sem fechar e *sinal solto'), '**Aberto sem fechar e *sinal solto', 'sinal sem par fica como texto, como no Markdown');
  assert.equal(plain(''), '');
});

test('cada versão do arquivo vira uma seção com as linhas em texto puro: item de lista, texto, título menor e continuação', () => {
  assert.deepEqual(parseNotes(FILE), PARSED);
  assert.deepEqual(parseNotes('\uFEFF' + FILE.replace(/\n/g, '\r\n')), PARSED, 'marca de UTF-8 e quebra de linha do Windows não mudam nada');
});

test('o que não é seção de versão fica de fora: texto do topo, título sem versão, seções de uso e de código', () => {
  const parsed = parseNotes(FILE);
  assert.deepEqual(Object.keys(parsed), ['2.0.0', '1.9.0'], 'a versão é a primeira palavra do título; o sufixo (— pré-lançamento) fica de fora');
  assert.ok(!JSON.stringify(parsed).includes('procura versões novas'), 'o texto de \"Para quem usa\" não vira novidade');
  assert.ok(!JSON.stringify(parsed).includes('não é novidade'), 'nem os itens de lista das seções que não são de versão');
  assert.ok(!JSON.stringify(parsed).includes('Esta é uma beta e pode ter bugs.** As opções'), 'nem o texto antes da primeira versão');
  assert.ok(!('2.0.0-rc.1' in parsed), 'versão sem linhas não conta como novidade');
  for (const heading of ['## v1.0.0', '## 1.0', '## Versão 2.0.0', '## Próxima versão', '## 2.0.0.5.6']) assert.deepEqual(parseNotes(heading + '\n\n- item'), {}, heading);
});

test('uma versão repetida no arquivo junta as linhas, e uma seção que vem de novo continua depois da outra', () => {
  assert.deepEqual(parseNotes('## 2.0.0\n- um\n## 1.9.0\n- dois\n## 2.0.0 — de novo\n- três'), { '2.0.0': [{ bullet: true, text: 'um' }, { bullet: true, text: 'três' }], '1.9.0': [{ bullet: true, text: 'dois' }] });
});

test('cada linha e cada seção têm limite: o estado da interface não cresce sem parar', () => {
  const long = parseNotes('## 2.0.0\n- ' + 'a'.repeat(1000));
  assert.equal(long['2.0.0'][0].text.length, MAX_LINE);
  assert.ok(long['2.0.0'][0].text.endsWith('…'));
  const many = parseNotes('## 2.0.0\n' + Array.from({ length: MAX_LINES + 20 }, (_, i) => '- item ' + i).join('\n'));
  assert.equal(many['2.0.0'].length, MAX_LINES);
  assert.equal(many['2.0.0'][MAX_LINES - 1].text, 'item ' + (MAX_LINES - 1));
  const joined = notesFor('## 2.0.0\n- ' + 'b'.repeat(400) + '\n  ' + 'c'.repeat(400), '2.0.0');
  assert.deepEqual([joined.length, joined[0].text.length], [1, MAX_LINE], 'a linha que continua a anterior também é cortada');
});

test('arquivo estranho nunca lança: vira lista vazia', () => {
  for (const value of [undefined, null, 42, {}, ['# 2.0.0'], '', 'só texto, sem título']) {
    assert.deepEqual(parseNotes(value), {}, String(value));
    assert.deepEqual(notesFor(value, '2.0.0'), []);
  }
  assert.deepEqual(notesFor(FILE, 'lixo'), []);
  assert.deepEqual(notesFor(FILE, '__proto__'), []);
  assert.deepEqual(notesFor(FILE, '3.0.0'), []);
});

test('a versão já vista guarda só o que está no formato de versão', () => {
  assert.equal(seenVersionOf('1.0.0-beta.4'), '1.0.0-beta.4');
  for (const value of ['lixo', '1.0', '', ' v1.0.0', 42, null, undefined, ['1.0.0-beta.4']]) assert.equal(seenVersionOf(value), '', String(value));
});

// Fábrica com o arquivo e a gravação substituídos. `saved` recebe cada versão gravada; `broken` faz a gravação falhar.
function setup({ version = '2.0.0', seen = '1.9.0', read = () => FILE, broken = false } = {}) {
  const saved = [];
  const persist = value => { if (broken) throw new Error('disco cheio'); saved.push(value); };
  return { saved, notes: createReleaseNotes({ version, seen, read, persist }) };
}

test('primeira execução (sem versão vista) não mostra nada antigo: só grava a versão atual quando o app abre', () => {
  const { saved, notes } = setup({ seen: '' });
  assert.equal(notes.view(), null);
  assert.deepEqual(saved, [], 'nada é gravado antes de start');
  notes.start();
  assert.deepEqual(saved, ['2.0.0']);
  assert.equal(notes.view(), null);
  notes.start();
  assert.deepEqual(saved, ['2.0.0'], 'gravada uma vez, não grava de novo');
});

test('mesma versão da última vez: nada para mostrar e nada para gravar', () => {
  const { saved, notes } = setup({ seen: '2.0.0' });
  notes.start();
  assert.equal(notes.view(), null);
  assert.equal(notes.dismiss(), null);
  assert.deepEqual(saved, []);
});

test('versão vista diferente da atual: as novidades da versão atual ficam no estado até a pessoa dispensar', () => {
  const { saved, notes } = setup({ seen: '1.9.0' });
  assert.deepEqual(notes.view(), { version: '2.0.0', lines: PARSED['2.0.0'] }, 'só a seção da versão que agora está instalada');
  notes.start();
  assert.deepEqual(saved, [], 'havendo o que mostrar, a versão só fica gravada quando a pessoa dispensar');
  assert.deepEqual(notes.view(), { version: '2.0.0', lines: PARSED['2.0.0'] }, 'continua no estado depois de start');
  assert.deepEqual(notes.dismiss(), null);
  assert.deepEqual(saved, ['2.0.0']);
  assert.equal(notes.view(), null);
  notes.dismiss();
  assert.deepEqual(saved, ['2.0.0'], 'dispensar de novo não grava de novo');
});

test('voltar para uma versão anterior também conta como mudança: mostra as novidades da versão que agora está instalada', () => {
  const { notes } = setup({ version: '1.9.0', seen: '2.0.0' });
  assert.deepEqual(notes.view(), { version: '1.9.0', lines: PARSED['1.9.0'] });
});

test('versão sem seção no arquivo não mostra nada: só grava a versão atual', () => {
  const { saved, notes } = setup({ version: '3.0.0' });
  assert.equal(notes.view(), null);
  notes.start();
  assert.deepEqual(saved, ['3.0.0']);
});

test('arquivo ausente ou ilegível é \"sem novidades\": não mostra nada e grava a versão atual', () => {
  for (const read of [() => { throw new Error('ENOENT'); }, () => undefined, () => 42]) {
    const { saved, notes } = setup({ read });
    assert.equal(notes.view(), null);
    assert.doesNotThrow(() => notes.start());
    assert.deepEqual(saved, ['2.0.0']);
  }
});

test('falha ao gravar quando o app abre não derruba o app: fica para a próxima abertura', () => {
  const { saved, notes } = setup({ seen: '', broken: true });
  assert.doesNotThrow(() => notes.start());
  assert.deepEqual(saved, []);
  assert.doesNotThrow(() => notes.start(), 'tenta de novo, porque a versão ainda não ficou gravada');
});

test('falha ao gravar ao dispensar: o erro vai para a tela e as novidades continuam até conseguir gravar', () => {
  const { saved, notes } = setup({ broken: true });
  assert.throws(() => notes.dismiss(), /disco cheio/);
  assert.deepEqual(saved, []);
  assert.deepEqual(notes.view(), { version: '2.0.0', lines: PARSED['2.0.0'] }, 'sem gravar, as novidades não somem');
});

test('o estado leva uma cópia das novidades: mudar o que a tela recebeu não muda o que será mostrado', () => {
  const { notes } = setup();
  const view = notes.view();
  view.version = '9.9.9'; view.lines[0].text = 'alterado'; view.lines.pop();
  assert.deepEqual(notes.view(), { version: '2.0.0', lines: PARSED['2.0.0'] });
});

test('versão atual fora do formato, ou fábrica sem parâmetros: nunca mostra nem grava', () => {
  for (const version of ['lixo', '', null, 42]) {
    const { saved, notes } = setup({ version, seen: '' });
    assert.equal(notes.view(), null);
    notes.start();
    assert.equal(notes.dismiss(), null);
    assert.deepEqual(saved, []);
  }
  const bare = createReleaseNotes();
  assert.equal(bare.view(), null);
  assert.doesNotThrow(() => bare.start());
  assert.equal(bare.dismiss(), null);
});

// O arquivo de verdade: é dele que o app lê as novidades. As regras valem para qualquer versão que vier.
const REAL = path.join(__dirname, '../ATUALIZACOES.md');

test('ATUALIZACOES.md: cada versão tem sua seção com linhas em texto puro, e o que não é versão não vira novidade', () => {
  const parsed = parseNotes(fs.readFileSync(REAL, 'utf8'));
  assert.ok(Object.keys(parsed).length >= 3, 'há as seções das versões já publicadas');
  for (const [version, lines] of Object.entries(parsed)) {
    assert.ok(isVersion(version), version);
    assert.ok(lines.length > 0, version + ' sem linhas');
    assert.ok(lines.length <= MAX_LINES, version);
    for (const line of lines) {
      assert.equal(typeof line.bullet, 'boolean');
      assert.ok(line.text && line.text === line.text.trim() && line.text.length <= MAX_LINE, JSON.stringify(line));
      assert.doesNotMatch(line.text, /\*\*|`|\]\(|^[-*+]\s|^\d+[.)]\s/, 'marcação ou marcador de lista sobrou: ' + line.text);
    }
  }
  assert.ok(!JSON.stringify(parsed).includes('procura versões novas ao iniciar'), 'as seções de uso e de publicação ficam de fora');
});

test('ATUALIZACOES.md tem a seção de novidades da versão atual do package.json, que é o que o app mostra depois de atualizar', () => {
  const { version } = require('../package.json');
  const lines = notesFor(fs.readFileSync(REAL, 'utf8'), version);
  assert.ok(lines.length > 0, 'a versão ' + version + ' precisa de uma seção \"## ' + version + '\" no ATUALIZACOES.md');
  assert.ok(lines.some(line => line.bullet), 'a seção traz pelo menos um item de lista');
  // Ponta a ponta com o arquivo de verdade: quem estava em outra versão vê as novidades da atual até dispensar.
  const { saved, notes } = setup({ version, seen: '0.0.1', read: () => fs.readFileSync(REAL, 'utf8') });
  assert.deepEqual(notes.view(), { version, lines });
  notes.start();
  assert.deepEqual(saved, []);
  notes.dismiss();
  assert.deepEqual(saved, [version]);
  assert.equal(notes.view(), null);
});

test('ATUALIZACOES.md vai no pacote instalado: a lista files de build no package.json leva o arquivo, que o main.js lê da raiz', () => {
  const { build } = require('../package.json');
  assert.ok(build.files.includes('ATUALIZACOES.md'), 'sem o arquivo no pacote, o cartão não aparece no app instalado');
  // O empacotador (electron-builder.config.cjs) usa a mesma lista; se ele passar a definir a sua, o arquivo precisa continuar nela.
  const packer = fs.readFileSync(path.join(__dirname, '../electron-builder.config.cjs'), 'utf8');
  assert.ok(packer.includes("const { build } = require('./package.json');") && packer.includes('...build'), 'o empacotador recebe a lista files do package.json');
});

test('a versão já vista fica de fora do backup: não sai, não entra e não muda ao importar', () => {
  const mine = { seenVersion: '2.0.0', names: ['A', 'B', 'C', 'D'] };
  const exported = exportOf(mine);
  assert.ok(!('seenVersion' in exported.preferencias), 'não sai');
  assert.ok(!JSON.stringify(exported).includes('seenVersion'));
  const theirs = exportOf({ names: ['De outro computador', 'B', 'C', 'D'] });
  const back = parseBackup(JSON.stringify({ ...theirs, preferencias: { ...theirs.preferencias, seenVersion: '9.9.9' } }));
  assert.deepEqual([back.ok, back.descartadas, 'seenVersion' in back.preferencias], [true, 1, false], 'em um backup de outra pessoa, a chave é descartada e contada');
  const merged = mergeInto(mine, back.preferencias);
  assert.deepEqual([merged.seenVersion, merged.names], ['2.0.0', ['De outro computador', 'B', 'C', 'D']], 'a versão já vista deste computador continua como está');
});

// A integração no processo principal (src/main.js), com os trechos rodando como estão e o Electron substituído.
const mainOf = () => fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
// Trecho que vai de `start` (inclusive) até o fim de `end` (inclusive).
function between(main, start, end) {
  const at = main.indexOf(start);
  assert.ok(at > 0, 'falta ' + start);
  const stop = main.indexOf(end, at);
  assert.ok(stop > at, 'falta ' + end);
  return main.slice(at, stop + end.length);
}

test('no processo principal, as novidades nascem da versão do app e da versão já vista nas preferências, leem o ATUALIZACOES.md da raiz e gravam por save()', () => {
  const wiring = between(mainOf(), 'const releaseNotes = createReleaseNotes({', '});');
  for (const part of ["version: app.getVersion(), seen: config.seenVersion", "fs.readFileSync(path.join(__dirname, '..', 'ATUALIZACOES.md'), 'utf8')"]) assert.ok(wiring.includes(part), part);
  // O trecho roda de verdade, com o arquivo e o save substituídos: [versão já vista, o save falha?].
  for (const [seen, fails] of [['1.9.0', false], ['1.9.0', true], ['', false], ['', true]]) {
    const saved = [], read = [], config = { seenVersion: seen };
    const context = { createReleaseNotes, app: { getVersion: () => '2.0.0' }, config, path, __dirname: '/app/src',
      fs: { readFileSync: file => { read.push(file); return FILE; } },
      save: () => { if (fails) throw new Error('disco cheio'); saved.push(config.seenVersion); } };
    vm.runInNewContext(wiring + '\nglobalThis.notes = releaseNotes;', context);
    assert.deepEqual(read, [path.join('/app', 'ATUALIZACOES.md')], 'lê o arquivo que fica na raiz do projeto, ao lado de src');
    const updated = seen === '1.9.0';
    assert.equal(Boolean(context.notes.view()), updated, 'só quem já tinha visto outra versão tem novidades para ver');
    assert.doesNotThrow(() => context.notes.start());
    assert.deepEqual(saved, updated || fails ? [] : ['2.0.0'], 'sem novidades para mostrar, start grava a versão atual; com elas, espera o dispensar');
    let failure = null;
    try { context.notes.dismiss(); } catch (error) { failure = error.message; }
    assert.equal(failure, updated && fails ? 'disco cheio' : null, 'só a falha ao dispensar chega à tela');
    assert.equal(config.seenVersion, fails ? seen : '2.0.0', 'quando o save falha, a preferência volta ao que era');
    assert.equal(Boolean(context.notes.view()), updated && fails, 'sem gravar, as novidades continuam');
  }
});

test('no processo principal, dispensar as novidades chega só pela interface principal, sem valor, e publica o estado novo', () => {
  const main = mainOf(), start = main.indexOf("if (command === 'release-notes-dismiss') {");
  assert.ok(start > 0);
  assert.ok(main.indexOf("throw new Error('Origem inválida')") < start, 'a origem é conferida antes');
  const block = main.slice(start, main.indexOf('\n      }\n', start) + '\n      }'.length);
  const calls = [];
  const context = { allowed: require('../src/command-guard').allowed, releaseNotes: { dismiss: () => calls.push('dismiss') }, publish: () => calls.push('publish'), state: () => 'estado' };
  vm.runInNewContext('function run(command, value) {\n' + block + '\n}', context);
  for (const value of ['2.0.0', null, 0, false]) assert.throws(() => context.run('release-notes-dismiss', value), /Comando inválido$/, String(value));
  assert.deepEqual(calls, [], 'com valor, não dispensa nada');
  assert.equal(context.run('release-notes-dismiss'), 'estado');
  assert.deepEqual(calls, ['dismiss', 'publish']);
});

test('o estado da interface leva as novidades pendentes (ou null), e a versão atual só é gravada quando o app abre, depois da conferência de instância única', () => {
  const main = mainOf();
  assert.match(main.match(/function state\(\) \{[\s\S]*?\n\}\n/)[0], /appVersion: app\.getVersion\(\), releaseNotes: releaseNotes\.view\(\), /);
  assert.match(main, / {2}seenVersion: '',\n/, 'a preferência começa vazia');
  assert.match(main, /  loaded\.seenVersion = seenVersionOf\(saved\.seenVersion\);\n/, 'o carregamento das preferências passa a versão já vista pelo filtro (no rascunho, aplicado só no fim)');
  assert.equal((main.match(/releaseNotes\.start\(\);/g) ?? []).length, 1);
  const at = main.indexOf('releaseNotes.start();');
  assert.ok(main.indexOf('if (!app.requestSingleInstanceLock()) {') < at && main.indexOf('app.whenReady().then(() => {') < at, 'só a cópia do app que ficou aberta grava');
});
