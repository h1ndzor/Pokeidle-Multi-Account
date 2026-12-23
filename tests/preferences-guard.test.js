const { test } = require('node:test');
const assert = require('node:assert/strict');
const { classifyStart, createPreferencesGuard, uniqueCopyName } = require('../src/preferences-guard');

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
