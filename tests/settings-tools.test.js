const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const tools = require('../src/settings-tools');
const { about, confirmation, logText, LOG_EMPTY, fileNameOf, backupMessage, createBackupPanel, BACKUP_TTL_MS, releaseNotes, createReleaseNotesView } = tools;
const EXPIRED = 'A prévia venceu. Escolha o arquivo de novo.';
const FAILED = 'O app não conseguiu concluir esta etapa do backup. Tente de novo.';
const answer = value => ({ ok: true, value }), refused = error => ({ ok: false, error });
const refusedPreview = erro => answer({ ok: false, quantas: 0, descartadas: 0, erro });
const acceptedPreview = (quantas, descartadas) => answer({ ok: true, quantas, descartadas, erro: '' });

test('Sobre publica somente versões curtas e descarta campos extras', () => {
  assert.deepEqual(about('1.0.0-beta.2', { chrome: '142.0.1.2', electron: '<x>', node: 42, secret: true }),
    { appVersion: '1.0.0-beta.2', chrome: '142.0.1.2', electron: 'indisponível', node: 'indisponível' });
  assert.equal(about('1.0.0-' + 'x'.repeat(48)).appVersion, 'indisponível');
});
test('confirmação vale por cinco segundos e somente para a mesma ação', () => {
  let expire, armed = false;
  const gate = confirmation((fn, ms) => { assert.equal(ms, 5000); expire = fn; return 1; }, () => { expire = null; });
  const arm = () => { armed = true; return () => { armed = false; }; };
  assert.equal(gate.press('a', arm), false);
  assert.equal(gate.press('b', arm), false);
  expire();
  assert.equal(armed, false);
  assert.equal(gate.press('b', arm), false);
  assert.equal(gate.press('b', arm), true);
  assert.equal(armed, false);
  assert.equal(expire, null);
});

test('texto do registro: só o texto vindo do processo principal; vazio ou valor estranho não é linha', () => {
  assert.equal(logText(' a\r\nb\n'), 'a\nb');
  assert.equal(logText('<b>a</b>'), '<b>a</b>', 'marcação é texto como qualquer outro');
  for (const value of ['', ' \n', null, undefined, 42, { linhas: ['a'] }, ['a']]) assert.equal(logText(value), '');
  assert.equal(LOG_EMPTY, 'Nenhum evento registrado ainda.');
});

test('nome do arquivo do backup: só o último trecho do caminho, com a barra do Windows ou a do Unix', () => {
  assert.equal(fileNameOf('C:\\Users\\Yuri\\Downloads\\pokeidle-multi-backup-2026-12-11.json'), 'pokeidle-multi-backup-2026-12-11.json');
  assert.equal(fileNameOf('C:/Users/Yuri/Downloads/backup.json'), 'backup.json');
  assert.equal(fileNameOf('/home/yuri/Downloads/backup.json'), 'backup.json');
  assert.equal(fileNameOf('backup.json'), 'backup.json');
  for (const value of ['', 'C:\\Downloads\\', undefined, null, 42, { caminho: 'a.json' }]) assert.equal(fileNameOf(value), '');
});

test('exportar: cancelado não é erro; salvo mostra só o nome do arquivo; objeto ou erro mostra a mensagem em português', () => {
  assert.deepEqual(backupMessage('export', answer('cancelado')), { text: 'Exportação cancelada.', error: false });
  assert.deepEqual(backupMessage('export', answer('C:\\Users\\Yuri\\Downloads\\backup.json')), { text: 'Backup salvo: backup.json.', error: false });
  assert.equal(backupMessage('export', answer('/home/yuri/backup.json')).text, 'Backup salvo: backup.json.');
  assert.deepEqual(backupMessage('export', refused('Escolha outro nome: este arquivo é o das preferências do app.')), { text: 'Escolha outro nome: este arquivo é o das preferências do app.', error: true });
  for (const outcome of [answer({ caminho: 'C:\\Users\\Yuri\\backup.json' }), answer(null), answer(''), refused(''), refused(undefined)]) {
    assert.deepEqual(backupMessage('export', outcome), { text: FAILED, error: true });
  }
});

test('importar: cancelado não é erro; recusado mostra o motivo; aceito vira a pergunta com as contagens no singular ou plural', () => {
  assert.deepEqual(backupMessage('preview', refusedPreview('cancelado')), { text: 'Importação cancelada.', error: false });
  assert.deepEqual(backupMessage('preview', refusedPreview('Este arquivo não é um backup do PokeIdle Multi.')), { text: 'Este arquivo não é um backup do PokeIdle Multi.', error: true });
  assert.deepEqual(backupMessage('preview', acceptedPreview(1, 1)), { text: 'Importar 1 configuração (1 ignorada)? O app vai reiniciar para valer.', error: false, confirm: true });
  assert.equal(backupMessage('preview', acceptedPreview(3, 2)).text, 'Importar 3 configurações (2 ignoradas)? O app vai reiniciar para valer.');
  assert.equal(backupMessage('preview', acceptedPreview(27, 0)).text, 'Importar 27 configurações (0 ignoradas)? O app vai reiniciar para valer.');
  assert.equal(backupMessage('preview', acceptedPreview(1, 0)).text, 'Importar 1 configuração (0 ignoradas)? O app vai reiniciar para valer.');
  // Sem contagem de confiar não há pergunta: a pessoa não confirmaria às cegas.
  for (const outcome of [answer(null), answer({}), answer({ ok: true }), answer({ ok: 'sim', quantas: 1, descartadas: 0 }),
    acceptedPreview(-1, 0), acceptedPreview(1.5, 0), acceptedPreview('4', 0), acceptedPreview(4, NaN), refusedPreview('')]) {
    assert.deepEqual(backupMessage('preview', outcome), { text: FAILED, error: true });
  }
  assert.deepEqual(backupMessage('preview', refused('Comando inválido')), { text: 'Comando inválido', error: true });
});

test('importar no app em Rust: a pergunta diz pelo nome o que vem do backup e o que fica como está', () => {
  const preview = (trazidas, mantidas, extra) => answer({ ok: true, quantas: trazidas.length, descartadas: 0, erro: '', trazidas, mantidas, ...extra });
  assert.deepEqual(backupMessage('preview', preview(['Aparência', 'Zoom'], ['Alertas', 'Bandeja'])), {
    text: 'Vem do backup: Aparência, Zoom.\nFica como está neste computador, mesmo estando no arquivo: Alertas, Bandeja.\nConfirmar? Vale depois de reiniciar o app.', error: false, confirm: true });
  assert.equal(backupMessage('preview', preview(['Zoom'], [], { descartadas: 1 })).text,
    'Vem do backup: Zoom.\n1 valor do arquivo foi ignorado por segurança.\nConfirmar? Vale depois de reiniciar o app.');
  // Nada para trazer: não há o que confirmar.
  assert.deepEqual(backupMessage('preview', preview([], ['Alertas'])), {
    text: 'Este arquivo não tem nada que o app traga de volta. Nada foi mudado.\nFica como está neste computador, mesmo estando no arquivo: Alertas.', error: false });
  // Listas que não batem com a contagem, pela metade ou de outro tipo: sem pergunta.
  for (const extra of [{ quantas: 2 }, { mantidas: undefined }, { trazidas: undefined }, { trazidas: [''] }, { trazidas: [1] }, { mantidas: 'Alertas' }]) {
    assert.deepEqual(backupMessage('preview', preview(['Zoom'], ['Alertas'], extra)), { text: FAILED, error: true });
  }
});

test('aplicar e reiniciar: aplicado pede o reinício; erro mostra a mensagem; reiniciar sem erro não tem o que mostrar', () => {
  assert.deepEqual(backupMessage('apply', answer({ ok: true, reiniciar: true })), { text: 'Backup aplicado. Reinicie o app para ele valer.', error: false, applied: true });
  const noPreview = 'Faça a prévia do backup de novo antes de aplicar: ela vale por 2 minutos e serve uma vez só.';
  assert.deepEqual(backupMessage('apply', refused(noPreview)), { text: noPreview, error: true });
  assert.deepEqual(backupMessage('apply', answer({ ok: false, erro: 'O backup não pôde ser aplicado.' })), { text: 'O backup não pôde ser aplicado.', error: true });
  assert.deepEqual(backupMessage('apply', answer(null)), { text: FAILED, error: true });
  assert.equal(backupMessage('restart', answer(null)), null);
  assert.deepEqual(backupMessage('restart', refused('Não foi possível reiniciar.')), { text: 'Não foi possível reiniciar.', error: true });
});

test('tela do backup: o prazo da pergunta é o mesmo da prévia no processo principal', () => {
  const source = fs.readFileSync(require('node:path').join(__dirname, '../src/backup-session.js'), 'utf8');
  const [minutes, seconds, millis] = source.match(/const TTL_MS = (\d+) \* (\d+) \* (\d+)/).slice(1).map(Number);
  assert.equal(BACKUP_TTL_MS, minutes * seconds * millis);
  assert.equal(BACKUP_TTL_MS, 2 * 60 * 1000);
});

// Relógio e temporizadores de mentira: cada prazo vira um item de `timers`; `fire` dispara o primeiro que ainda vale.
function fakePanel() {
  let clock = 1000000;
  const timers = [], expirations = [];
  const panel = createBackupPanel({ now: () => clock,
    schedule: (fn, ms) => { timers.push({ fn, ms, alive: true }); return timers.length; },
    cancel: id => { timers[id - 1].alive = false; }, onExpire: () => expirations.push(panel.view()) });
  return { panel, timers, expirations, pending: () => timers.filter(item => item.alive).length, at: ms => { clock += ms; },
    fire: () => { const timer = timers.find(item => item.alive); assert.ok(timer, 'há um temporizador ativo'); timer.fn(); } };
}
const empty = { text: '', error: false };

test('tela do backup: a prévia aceita vira pergunta por dois minutos; vencida, ela some com o aviso para escolher de novo', () => {
  const { panel, timers, expirations, at, fire } = fakePanel();
  assert.deepEqual(panel.view(), { status: empty, question: null, applied: false });
  const question = 'Importar 12 configurações (2 ignoradas)? O app vai reiniciar para valer.';
  assert.deepEqual(panel.receive('preview', acceptedPreview(12, 2)), { status: empty, question, applied: false });
  assert.equal(timers[0].ms, 120000);
  at(119999);
  assert.equal(panel.check().question, question, 'ainda vale um milissegundo antes do prazo');
  at(1);
  assert.deepEqual(panel.check(), { status: { text: EXPIRED, error: false }, question: null, applied: false }, 'o prazo vale ainda que o temporizador atrase');
  assert.deepEqual(expirations, [], 'quem conferiu o prazo foi a própria tela, que redesenha em seguida');
  panel.receive('preview', acceptedPreview(1, 1));
  fire();
  assert.deepEqual(panel.view(), { status: { text: EXPIRED, error: false }, question: null, applied: false }, 'o temporizador tira a pergunta sozinho');
  // Sem o aviso, a pergunta vencida continuaria desenhada até o próximo clique.
  assert.deepEqual(expirations, [{ status: { text: EXPIRED, error: false }, question: null, applied: false }], 'o temporizador avisa a tela, que não foi clicada');
});

test('tela do backup: cancelar, recusar ou trocar de arquivo tira a pergunta anterior; exportar não mexe nela', () => {
  const { panel, timers, expirations, pending, at } = fakePanel();
  const question = 'Importar 2 configurações (0 ignoradas)? O app vai reiniciar para valer.';
  panel.receive('preview', acceptedPreview(2, 0));
  assert.deepEqual(panel.receive('export', answer('cancelado')), { status: { text: 'Exportação cancelada.', error: false }, question, applied: false });
  assert.equal(panel.cancel().status.text, 'Importação cancelada.');
  assert.equal(panel.view().question, null);
  assert.equal(pending(), 0, 'o temporizador da pergunta cancelada foi embora');
  at(120000);
  assert.equal(panel.view().status.text, 'Importação cancelada.', 'a pergunta cancelada não avisa vencimento');
  panel.receive('preview', acceptedPreview(2, 0));
  panel.receive('preview', refusedPreview('cancelado'));
  assert.deepEqual(panel.view(), { status: { text: 'Importação cancelada.', error: false }, question: null, applied: false });
  assert.equal(pending(), 0, 'a prévia recusada deixa de ter prazo');
  at(120000);
  assert.equal(panel.view().status.text, 'Importação cancelada.');
  panel.receive('preview', acceptedPreview(2, 0));
  panel.receive('preview', acceptedPreview(5, 0));
  assert.equal(panel.view().question, 'Importar 5 configurações (0 ignoradas)? O app vai reiniciar para valer.');
  assert.equal(timers.length, 4);
  assert.deepEqual(timers.map(item => item.alive), [false, false, false, true], 'só o prazo da última pergunta continua valendo');
  assert.deepEqual(expirations, [], 'pergunta cancelada, recusada ou trocada não avisa vencimento');
});

test('tela do backup: aplicar tira a pergunta e deixa o pedido de reinício, que fica até o app reiniciar', () => {
  const { panel, pending, at } = fakePanel();
  panel.receive('preview', acceptedPreview(4, 1));
  assert.deepEqual(panel.receive('apply', refused('O backup não pôde ser aplicado. As preferências ficaram como estavam.')),
    { status: { text: 'O backup não pôde ser aplicado. As preferências ficaram como estavam.', error: true }, question: null, applied: false });
  assert.equal(pending(), 0, 'o erro de aplicar cancela o prazo da pergunta');
  at(120000);
  assert.equal(panel.view().status.error, true, 'passado o prazo, a mensagem de erro continua');
  panel.receive('preview', acceptedPreview(4, 1));
  const applied = { text: 'Backup aplicado. Reinicie o app para ele valer.', error: false };
  assert.deepEqual(panel.receive('apply', answer({ ok: true, reiniciar: true })), { status: applied, question: null, applied: true });
  assert.deepEqual(panel.receive('restart', answer(null)), { status: applied, question: null, applied: true });
  assert.deepEqual(panel.receive('export', answer('C:\\Users\\Yuri\\Downloads\\b.json')), { status: { text: 'Backup salvo: b.json.', error: false }, question: null, applied: true });
});

// Documento de mentira que recusa HTML e estilo inline, como no teste da página de Objetivos.
function fakeNews(onDismiss = () => {}) {
  class Element {
    constructor(tag) { this.tag = tag; this.children = []; this.hidden = false; this.disabled = false; this.style = { setProperty() { throw Error('proibido'); } }; }
    set innerHTML(_) { throw Error('proibido'); }
    set outerHTML(_) { throw Error('proibido'); }
    insertAdjacentHTML() { throw Error('proibido'); }
    setAttribute(key, value) { if (key === 'style') throw Error('proibido'); this[key] = value; }
    contains(node) { return this === node || this.children.some(child => child.contains(node)); }
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = nodes; }
  }
  const document = { activeElement: null, createElement: tag => new Element(tag) }, root = document.createElement('div');
  const view = createReleaseNotesView({ document, onDismiss });
  const all = node => [node, ...node.children.flatMap(all)];
  return { document, root, view, nodes: () => all(root), text: tag => all(root).filter(node => node.tag === tag).map(node => node.textContent) };
}
const NEWS = { version: '2.0.0', lines: [
  { bullet: false, text: 'O que mudou desde a 1.0:' },
  { bullet: true, text: 'Atividade: página redesenhada.' },
  { bullet: true, text: 'Objetivos: página redesenhada.' },
  { bullet: false, text: 'Aviso no meio.' },
  { bullet: true, text: 'Visual: tema Pulso.' }
] };

test('novidades da versão: a tela aceita só versão no formato certo e linhas de texto; o resto vale como nada para mostrar', () => {
  assert.deepEqual(releaseNotes(NEWS), NEWS);
  assert.deepEqual(releaseNotes({ ...NEWS, extra: 'ignorado', lines: NEWS.lines.map(line => ({ ...line, extra: 1 })) }), NEWS, 'campos a mais ficam de fora');
  assert.equal(releaseNotes({ version: '2.0.0', lines: Array.from({ length: 100 }, (_, i) => ({ bullet: true, text: 'linha ' + i })) }).lines.length, 80);
  assert.equal(releaseNotes({ version: '2.0.0', lines: [{ bullet: true, text: 'x'.repeat(700) }] }).lines[0].text.length, 600);
  assert.deepEqual(releaseNotes({ version: '2.0.0', lines: [
    { bullet: true, text: '  com espaços  ' }, { bullet: 'sim', text: 'só true é item de lista' }, { bullet: 1, text: 'número não é item' }, null, 'texto', 7,
    { bullet: true }, { bullet: true, text: '   ' }, { text: 'sem bullet é texto' }
  ] }), { version: '2.0.0', lines: [
    { bullet: true, text: 'com espaços' }, { bullet: false, text: 'só true é item de lista' }, { bullet: false, text: 'número não é item' }, { bullet: false, text: 'sem bullet é texto' }
  ] });
  for (const value of [null, undefined, '2.0.0', 42, [], {}, { ...NEWS, version: 'lixo' }, { ...NEWS, version: undefined }, { version: '2.0.0' },
    { version: '2.0.0', lines: 'texto' }, { version: '2.0.0', lines: [] }, { version: '2.0.0', lines: [{ bullet: true, text: ' ' }] }]) {
    assert.equal(releaseNotes(value), null, JSON.stringify(value));
  }
});

test('novidades da versão: o cartão traz o título com a versão, texto em parágrafos, itens em lista e o botão Dispensar; sem HTML nem estilo inline', () => {
  const { root, view, text } = fakeNews();
  assert.deepEqual([view.render({ root, notes: null }), root.children.length, root.hidden], [null, 0, true], 'sem novidades, o cartão fica vazio e escondido');
  assert.deepEqual(view.render({ root, notes: NEWS }), NEWS);
  assert.equal(root.hidden, false);
  assert.deepEqual(text('h3'), ['Novidades da versão 2.0.0']);
  assert.deepEqual(text('p'), ['O que mudou desde a 1.0:', 'Aviso no meio.']);
  assert.deepEqual(text('li'), ['Atividade: página redesenhada.', 'Objetivos: página redesenhada.', 'Visual: tema Pulso.']);
  assert.deepEqual(root.children.map(node => node.tag), ['h3', 'p', 'ul', 'p', 'ul', 'div'], 'cada trecho de itens vira uma lista, na ordem do arquivo');
  assert.deepEqual(root.children.filter(node => node.tag === 'ul').map(list => list.children.length), [2, 1]);
  const button = root.children.at(-1).children[0];
  assert.deepEqual([root.children.at(-1).className, button.tag, button.textContent, button.type, button.disabled], ['settings-actions', 'button', 'Dispensar', 'button', false]);
});

test('novidades da versão: texto que parece código continua sendo texto', () => {
  const evil = '<img src=x onerror=alert(1)>';
  const { root, view, nodes } = fakeNews();
  view.render({ root, notes: { version: '2.0.0', lines: [{ bullet: true, text: evil }, { bullet: false, text: '<script>1</script>' }] } });
  assert.deepEqual(nodes().filter(node => node.textContent === evil).map(node => node.tag), ['li']);
  assert.ok(!nodes().some(node => ['img', 'script'].includes(node.tag)));
});

test('novidades da versão: o cartão só é refeito quando as novidades mudam, e volta a ficar vazio quando é dispensado', () => {
  const { root, view } = fakeNews();
  view.render({ root, notes: NEWS });
  const first = root.children;
  view.render({ root, notes: JSON.parse(JSON.stringify(NEWS)) });
  assert.equal(root.children, first, 'estado repetido não refaz os nós: a seleção do texto e o foco no botão continuam');
  assert.deepEqual(view.render({ root, notes: { ...NEWS, version: '2.0.1' } }), { ...NEWS, version: '2.0.1' });
  assert.notEqual(root.children, first);
  assert.equal(root.children[0].textContent, 'Novidades da versão 2.0.1');
  assert.equal(view.render({ root, notes: null }), null);
  assert.deepEqual([root.children.length, root.hidden], [0, true]);
  assert.equal(view.render({ root, notes: { ...NEWS, lines: [] } }), null, 'sem linhas, é como não ter novidades');
});

test('novidades da versão: Dispensar avisa a tela uma vez, dizendo se o foco estava no cartão, e o botão espera a resposta do app', async () => {
  const calls = [];
  let answer;
  const { document, root, view } = fakeNews(focused => { calls.push(focused); return new Promise(resolve => { answer = resolve; }); });
  const tick = () => new Promise(resolve => setImmediate(resolve));
  view.render({ root, notes: NEWS });
  const button = root.children.at(-1).children[0];
  document.activeElement = button;
  button.onclick();
  assert.equal(button.disabled, true, 'desativado, o botão não recebe outro clique enquanto o app responde');
  await tick();
  assert.deepEqual(calls, [true], 'o pedido vai para a tela uma vez, com a notícia de que o foco estava no cartão');
  assert.equal(button.disabled, true, 'e o botão espera a resposta');
  answer();
  await tick();
  assert.equal(button.disabled, false, 'com a resposta, o botão volta: se a gravação falhou, a pessoa pode tentar de novo');
  document.activeElement = null; // O foco foi para outro lugar (botão desativado perde o foco).
  button.onclick();
  await tick();
  assert.deepEqual(calls, [true, false], 'depois da resposta, um novo clique faz um novo pedido');
});
