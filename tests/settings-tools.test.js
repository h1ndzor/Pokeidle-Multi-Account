const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const tools = require('../src/settings-tools');
const { about, confirmation, logText, LOG_EMPTY, fileNameOf, backupMessage, createBackupPanel, BACKUP_TTL_MS } = tools;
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
