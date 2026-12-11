// Valida a origem e os valores dos cartões em foco.
const test = require("node:test"), assert = require("node:assert/strict"), { allowed, LOG_COMMANDS, BACKUP_COMMANDS } = require("../src/command-guard");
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
