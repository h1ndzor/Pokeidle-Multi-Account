const { test } = require('node:test');
const assert = require('node:assert/strict');
const { classifyStart, startRead, isAbsent, validRoot, createPreferencesGuard, uniqueCopyName } = require('../src/preferences-guard');

test('arquivo ausente é primeira execução: gravações liberadas, nada para preservar', () => {
  assert.deepEqual(classifyStart({ exists: false, readable: false, valid: false }),
    { outcome: 'first-run', reason: '', preserve: false });
});

test('arquivo lido e válido segue normal, sem suspensão nem cópia', () => {
  assert.deepEqual(classifyStart({ exists: true, readable: true, valid: true }),
    { outcome: 'normal', reason: '', preserve: false });
});

test('arquivo que não lê suspende com motivo próprio e não pede cópia (não há o que copiar)', () => {
  assert.deepEqual(classifyStart({ exists: true, readable: false, valid: false }),
    { outcome: 'suspended', reason: 'unreadable', preserve: false });
});

test('JSON inválido suspende e pede cópia do original', () => {
  assert.deepEqual(classifyStart({ exists: true, readable: true, valid: false }),
    { outcome: 'suspended', reason: 'invalid', preserve: true });
});

test('guarda suspensa recusa gravação até a ação explícita', () => {
  const guard = createPreferencesGuard();
  assert.equal(guard.canSave(), true);
  guard.suspend('invalid');
  assert.equal(guard.canSave(), false);
  assert.equal(guard.suspended, true);
  assert.equal(guard.reason, 'invalid');
  guard.resume();
  assert.equal(guard.canSave(), true);
  assert.equal(guard.suspended, false);
  assert.equal(guard.reason, '');
});

test('o primeiro motivo da suspensão fica mesmo com novas falhas', () => {
  const guard = createPreferencesGuard();
  guard.suspend('unreadable');
  guard.suspend('invalid');
  assert.equal(guard.suspended, true);
  assert.equal(guard.reason, 'unreadable');
});

test('motivo desconhecido não quebra a guarda', () => {
  const guard = createPreferencesGuard();
  guard.suspend('qualquer');
  assert.equal(guard.suspended, true);
  assert.equal(guard.reason, '');
});

test('nome da cópia preservada é exclusivo mesmo com colisão no mesmo instante', () => {
  const taken = new Set(['preferences.quebrado-2026-12-23T05-30-00.json']);
  const second = uniqueCopyName('preferences.json', '2026-12-23T05-30-00', name => taken.has(name));
  assert.equal(second, 'preferences.quebrado-2026-12-23T05-30-00-2.json');
  taken.add(second);
  const third = uniqueCopyName('preferences.json', '2026-12-23T05-30-00', name => taken.has(name));
  assert.equal(third, 'preferences.quebrado-2026-12-23T05-30-00-3.json');
});

test('carimbo com caracteres proibidos em nome de arquivo do Windows vira traço', () => {
  // O carimbo de localStamp traz dois-pontos, que o Windows não aceita em nome de arquivo.
  const name = uniqueCopyName('preferences.json', '2026-12-23T05:30:00.123-03:00');
  assert.match(name, /^preferences\.quebrado-[\w-]+\.json$/);
  assert.ok(!name.includes(':'), 'sem dois-pontos no nome');
});

test('sem carimbo o nome continua utilizável e exclusivo', () => {
  const taken = new Set(['preferences.quebrado.json']);
  assert.equal(uniqueCopyName('preferences.json', '', () => false), 'preferences.quebrado.json');
  assert.equal(uniqueCopyName('preferences.json', '', name => taken.has(name)), 'preferences.quebrado-2.json');
});

test('base sem extensão ainda gera nome de arquivo completo', () => {
  assert.equal(uniqueCopyName('preferences', 'x', () => false), 'preferences.quebrado-x.json');
});

test('consulta de existência que falhou não é ausência: só ENOENT confirma', () => {
  // existsSync devolve false sem dizer o motivo; a leitura direta diferencia. EIO, EACCES e EISDIR são
  // arquivo presente que não pôde ser lido — sobrescrever nesses casos apagaria o original.
  assert.equal(isAbsent({ code: 'ENOENT' }), true);
  assert.equal(isAbsent({ code: 'EIO' }), false);
  assert.equal(isAbsent({ code: 'EACCES' }), false);
  assert.equal(isAbsent({ code: 'EISDIR' }), false);
  assert.equal(isAbsent(undefined), false);
});

test('erro passageiro de leitura suspende e não vira primeira execução', () => {
  const result = startRead({ error: Object.assign(Error('falhou'), { code: 'EIO' }) });
  assert.deepEqual({ outcome: result.outcome, reason: result.reason, preserve: result.preserve, exists: result.exists },
    { outcome: 'suspended', reason: 'unreadable', preserve: false, exists: true });
});

test('ENOENT da leitura direta é a única primeira execução', () => {
  const result = startRead({ error: Object.assign(Error('não tem'), { code: 'ENOENT' }) });
  assert.deepEqual({ outcome: result.outcome, reason: result.reason, preserve: result.preserve, exists: result.exists },
    { outcome: 'first-run', reason: '', preserve: false, exists: false });
});

test('leitura normal devolve o objeto lido', () => {
  const result = startRead({ raw: '{"names":["Ana","Bia","Cris","Duda"]}' });
  assert.equal(result.outcome, 'normal');
  assert.equal(result.preserve, false);
  assert.deepEqual(result.saved, { names: ['Ana', 'Bia', 'Cris', 'Duda'] });
});

test('raiz que não é objeto (lista, literal, null) não é preferência válida', () => {
  assert.equal(validRoot({}), true);
  assert.equal(validRoot([]), false);
  assert.equal(validRoot(null), false);
  assert.equal(validRoot('texto'), false);
  assert.equal(validRoot(42), false);
  for (const raw of ['[]', 'null', '"texto"', '42']) {
    const result = startRead({ raw });
    assert.deepEqual({ outcome: result.outcome, reason: result.reason, preserve: result.preserve },
      { outcome: 'suspended', reason: 'invalid', preserve: true }, 'raiz ' + raw + ' não pode ser aplicada como preferência');
  }
});

test('raiz quebrada continua com motivo próprio e pede cópia', () => {
  const result = startRead({ raw: '{' });
  assert.deepEqual({ outcome: result.outcome, reason: result.reason, preserve: result.preserve },
    { outcome: 'suspended', reason: 'invalid', preserve: true });
});

test('último nome livre (-99) ainda é devolvido', () => {
  const taken = new Set(['preferences.quebrado-x.json']);
  for (let n = 2; n < 99; n++) taken.add('preferences.quebrado-x-' + n + '.json');
  assert.equal(uniqueCopyName('preferences.json', 'x', name => taken.has(name)), 'preferences.quebrado-x-99.json');
});

test('esgotados os nomes de cópia, devolve nada em vez do nome ocupado', () => {
  const taken = new Set(['preferences.quebrado-x.json']);
  for (let n = 2; n < 100; n++) taken.add('preferences.quebrado-x-' + n + '.json');
  assert.equal(uniqueCopyName('preferences.json', 'x', name => taken.has(name)), null);
});

test('a guarda repassa a falta de nome da cópia', () => {
  const guard = createPreferencesGuard({ stamp: 'x', exists: () => true });
  assert.equal(guard.copyName(), null);
});
