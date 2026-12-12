// Valida a origem e os valores dos cartões em foco.
const test = require("node:test"), assert = require("node:assert/strict"), { allowed, LOG_COMMANDS, BACKUP_COMMANDS, PROBLEM_COMMANDS, QUIET_COMMANDS } = require("../src/command-guard");
test('coluna de foco não aceita índices ou preferências coercíveis', () => {
  for (const v of [-1,4,'1',{},null]) assert.equal(allowed('focus-column','focus-switch',v),false);
  for (const v of ['false',{},0]) assert.equal(allowed('focus-column','focus-collapse',v),false);
  assert.equal(allowed('focus-column','focus-switch',3),true);
});

test('comandos do registro de erros: só a interface principal e sempre sem valor', () => {
  assert.deepEqual(LOG_COMMANDS, ['log-read', 'log-clear', 'log-open-folder']);
  for (const name of LOG_COMMANDS) {
    assert.equal(allowed('ui', name, undefined), true);
    for (const value of [null, 0, '', false, {}, 'x']) assert.equal(allowed('ui', name, value), false, String(value));
    for (const origin of ['rail', 'status', 'recovery', 'focus-column', 'janela', undefined]) assert.equal(allowed(origin, name, undefined), false, String(origin));
  }
});

test('comandos do backup: só a interface principal e sempre sem valor (a tela nunca manda caminho nem conteúdo)', () => {
  assert.deepEqual(BACKUP_COMMANDS, ['backup-export', 'backup-preview', 'backup-apply', 'backup-restart']);
  for (const name of BACKUP_COMMANDS) {
    assert.equal(allowed('ui', name, undefined), true);
    for (const value of [null, 0, '', false, {}, 'x', '/etc/passwd', { caminho: 'x.json' }, ['x.json']]) assert.equal(allowed('ui', name, value), false, String(value));
    for (const origin of ['rail', 'status', 'recovery', 'focus-column', 'janela', undefined]) assert.equal(allowed(origin, name, undefined), false, String(origin));
  }
  // Nome parecido não passa: só estes quatro.
  for (const name of ['backup', 'backup-x', 'backup-export-all', 'BACKUP-EXPORT', 'backup-export ', 'backup-export\n', undefined, 7, {}]) {
    assert.equal(allowed('ui', name, undefined), false, String(name));
  }
});

test('novidades: apenas a interface principal e sem argumentos', () => {
  assert.equal(allowed('ui','release-notes-dismiss'), true);
  assert.equal(allowed('ui','release-notes-dismiss',{}), false);
  for (const origin of ['rail','status','recovery','focus-column','card']) assert.equal(allowed(origin,'release-notes-dismiss'), false);
});

test('comando do relatório de problema: só a interface principal e sempre sem valor (o texto nasce no processo principal e não volta para a tela)', () => {
  assert.deepEqual(PROBLEM_COMMANDS, ['problem-report-copy']);
  assert.equal(allowed('ui', 'problem-report-copy', undefined), true);
  for (const value of [null, 0, '', false, {}, 'x', [], { texto: 'x' }, ['C:x.txt']]) assert.equal(allowed('ui', 'problem-report-copy', value), false, String(value));
  for (const origin of ['rail', 'status', 'recovery', 'focus-column', 'janela', undefined]) assert.equal(allowed(origin, 'problem-report-copy', undefined), false, String(origin));
  // Nome parecido não passa: só este.
  for (const name of ['problem-report', 'problem-report-copy-all', 'PROBLEM-REPORT-COPY', 'problem-report-copy ', 'problem-report-copy\n', undefined, 7, {}]) {
    assert.equal(allowed('ui', name, undefined), false, String(name));
  }
});

test('modo mini: comando da paleta só na interface principal, booleano e desbloqueada', () => {
  for (const value of [true, false]) assert.equal(allowed('ui', 'report-mini', value), true);
  for (const value of [undefined, null, 0, 1, 'true', {}, []]) assert.equal(allowed('ui', 'report-mini', value), false, String(value));
  for (const origin of ['rail', 'status', 'recovery', 'focus-column', 'lock', undefined]) {
    assert.equal(allowed(origin, 'report-mini', true), false, String(origin));
  }
  assert.equal(allowed('ui', 'report-mini', true, true), false);
  assert.equal(allowed('lock', 'report-mini', true, true), false);
});

test('comando do "Não incomodar" e do modo privacidade: só a interface principal, e só com as opções que quiet-hours.js aceita', () => {
  assert.deepEqual(QUIET_COMMANDS, ['quiet-options']);
  for (const value of [{ enabled: true }, { enabled: false }, { start: '22:00' }, { end: '06:00' }, { privacy: true }, { enabled: false, start: '23:30', end: '07:15', privacy: false }]) {
    assert.equal(allowed('ui', 'quiet-options', value), true, JSON.stringify(value));
  }
  // Sem valor, com valor de outro tipo ou com chave que não é da opção: não passa (a tela nunca manda outra preferência por aqui).
  for (const value of [undefined, null, '', 0, false, {}, [], 'enabled', { enabled: 1 }, { enabled: 'true' }, { start: 2300 }, { start: '7:00' }, { end: '24:00' }, { privacy: 'yes' }, { outra: true }, { enabled: true, secret: 'x' }]) {
    assert.equal(allowed('ui', 'quiet-options', value), false, JSON.stringify(value) ?? String(value));
  }
  for (const origin of ['rail', 'status', 'recovery', 'focus-column', 'janela', undefined]) assert.equal(allowed(origin, 'quiet-options', { enabled: true }), false, String(origin));
  // Nome parecido não passa: só este.
  for (const name of ['quiet', 'quiet-options-all', 'QUIET-OPTIONS', 'quiet-options ', 'quiet-options\n', undefined, 7, {}]) assert.equal(allowed('ui', name, { enabled: true }), false, String(name));
});
