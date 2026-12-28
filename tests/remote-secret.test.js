// Exercita o ramo real do IPC e save() com safeStorage e disco simulados.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { validSecret, validChat, CHANNELS, DEFAULT_TYPES } = require('../src/remote-alerts');
const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
const token = '12345:token-falso-so-para-teste';

function setup(safeStorage, secret = '') {
  const writes = [], paused = [], discarded = [];
  const config = { remote: { channel: 'telegram', secret, chat: '', types: { ...DEFAULT_TYPES } },
    accountAlerts: { windows: [true, true, true, true], remote: [true, true, true, true] } };
  const ctx = { config, safeStorage, Buffer, path, validSecret, validChat,
    REMOTE_CHANNELS: CHANNELS, REMOTE_DEFAULT_TYPES: DEFAULT_TYPES,
    configPath: 'preferences.json', ...require('../src/automacao-retirada'), profiles: { active: () => null }, backup: { pin: value => value },
    appLog: { error: () => {} }, describe: error => String(error?.message || error),
    remoteDestino: { valor: 0 }, remote: { pause: () => paused.push(1), discardRevoked: () => discarded.push(1) },
    // A guarda das preferências permite gravar neste teste (leitura boa na abertura); a recusa é da abertura real.
    prefsGuard: { canSave: () => true }, prefsRefusalLogged: false,
    // Temporário exclusivo: o save abre o candidato com 'wx' antes de gravar (crypto do Node para o nome).
    crypto: require('node:crypto'),
    fs: { mkdirSync() {}, openSync() { return 7; }, closeSync() {}, writeFileSync(file, data) { writes.push(data); }, renameSync() {}, rmSync() {} } };
  const block = (start, end) => main.slice(main.indexOf(start), main.indexOf(end, main.indexOf(start)));
  vm.runInNewContext(block('function sealSecret(', '// "Não incomodar"') +
    block('function save()', 'function downloadsFolder(') +
    "function submit(value) { const command = 'remote-options'; " +
    block("if (command === 'remote-options')", '// Teste pedido pela pessoa') + '}' +
    "function submitAccount(value) { const command = 'account-alerts'; " +
    block("if (command === 'account-alerts')", "else if (command === 'order')") + '}', ctx);
  return { ...ctx, writes, paused, discarded };
}

for (const [name, storage] of Object.entries({
  'cifra indisponível': { isEncryptionAvailable: () => false },
  'erro ao consultar a cifra': { isEncryptionAvailable() { throw Error(token); } },
  'erro ao cifrar': { isEncryptionAvailable: () => true, encryptString() { throw Error(token); } }
})) test('Avisos: ' + name + ' não expõe o segredo nem grava o temporário', () => {
  const { config, submit, writes, save } = setup(storage, 'enc:YWJj');
  const previous = config.remote;
  assert.throws(() => submit({ secret: token, chat: '123456' }), error =>
    /Windows.*cifrar.*não foi salvo/.test(error.message) && !error.message.includes(token));
  assert.equal(config.remote, previous);
  assert.equal(writes.length, 0);
  save(); // Uma gravação posterior também não pode levar o valor recusado.
  assert.equal(writes[0].includes(token), false);
  assert.equal(JSON.parse(writes[0]).remote.secret, 'enc:YWJj');
});

test('Avisos: só a cifra vai ao disco quando o Windows aceita o segredo', () => {
  const { submit, writes } = setup({ isEncryptionAvailable: () => true,
    encryptString(value) { assert.equal(value, token); return Buffer.from('abc'); } });
  submit({ secret: token });
  assert.equal(writes.length, 1);
  assert.equal(writes[0].includes(token), false);
  assert.equal(JSON.parse(writes[0]).remote.secret, 'enc:YWJj');
});

test('Avisos: leitura legada e alteração de tipos continuam disponíveis sem cifra', () => {
  const { config, openSecret, submit, writes } = setup({ isEncryptionAvailable: () => false }, token);
  assert.equal(openSecret(config.remote.secret), token);
  submit({ types: { shiny: false } });
  const saved = JSON.parse(writes[0]).remote;
  assert.equal(saved.secret, token);
  assert.equal(saved.types.shiny, false);
});

test('Avisos: mudar canal, link ou chat invalida as pendências do destino antigo', () => {
  const { submit, paused, remoteDestino, discarded } = setup({ isEncryptionAvailable: () => true, encryptString: value => Buffer.from('abc') }, 'enc:YWJj');
  submit({ types: { shiny: false } });
  assert.deepEqual([paused.length, remoteDestino.valor, discarded.length], [0, 0, 1], 'só tipo tira os revogados, sem trocar destino');
  submit({ chat: '123456' });
  assert.deepEqual([paused.length, remoteDestino.valor], [1, 1], 'novo destino invalida e troca o identificador');
  submit({ channel: 'off' });
  assert.deepEqual([paused.length, remoteDestino.valor], [2, 2], 'trocar o canal também');
});

test('Avisos: desligar o tipo depois de salvar tira da fila e rollback não tira', () => {
  const { submit, discarded, config, fs } = setup({ isEncryptionAvailable: () => false }, 'enc:YWJj');
  submit({ types: { shiny: false } });
  assert.equal(discarded.length, 1, 'tipo desligado tira a pendência da fila');
  fs.renameSync = () => { throw new Error('disco cheio'); };
  assert.throws(() => submit({ types: { quedas: false } }), /disco cheio/);
  assert.equal(config.remote.types.quedas, true, 'preferência restaurada no rollback');
  assert.equal(discarded.length, 1, 'save falho não mexe na fila');
});

test('Avisos: desligar os avisos da conta tira a fila dela e rollback não tira', () => {
  const { submitAccount, discarded, config, fs } = setup({ isEncryptionAvailable: () => false }, 'enc:YWJj');
  submitAccount({ id: 0, remote: false });
  assert.equal(discarded.length, 1, 'conta sem avisos remotos sai da fila');
  assert.equal(config.accountAlerts.remote[0], false, 'preferência gravada');
  fs.renameSync = () => { throw new Error('disco cheio'); };
  assert.throws(() => submitAccount({ id: 1, remote: false }), /disco cheio/);
  assert.equal(config.accountAlerts.remote[1], true, 'preferência restaurada no rollback');
  assert.equal(discarded.length, 1, 'save falho não mexe na fila');
});

test('Ajustes: Salvar e Descobrir meu chat mostram a recusa e não prosseguem', async () => {
  const renderer = fs.readFileSync(path.join(__dirname, '../src/renderer.js'), 'utf8');
  const { submit, writes } = setup({ isEncryptionAvailable: () => false });
  const fields = { '#remote-secret': { value: token }, '#remote-chat': { value: '' } };
  const document = { querySelector: id => fields[id] ??= {} };
  const calls = [], message = {};
  const window = { poke: { command(name, value) {
    calls.push(name);
    if (name === 'remote-options') submit(value);
  } } };
  vm.runInNewContext(renderer.slice(renderer.indexOf('const errorText ='), renderer.indexOf('async function saveBrowsers')) +
    renderer.slice(renderer.indexOf("document.querySelector('#remote-form').onsubmit"), renderer.indexOf('const periodField=')),
    { document, window, message, render() {} });
  for (const handler of [fields['#remote-form'].onsubmit, fields['#remote-discover'].onclick]) {
    message.textContent = '';
    calls.length = 0;
    await handler({ preventDefault() {}, currentTarget: {} });
    assert.match(message.textContent, /Windows.*cifrar.*não foi salvo/);
    assert.deepEqual(calls, ['remote-options', 'state']);
    assert.equal(writes.length, 0);
  }
});


test('bloquear o app também limpa o link ou token dos avisos (remote-secret)', () => {
  const renderer = fs.readFileSync(path.join(__dirname, '../src/renderer.js'), 'utf8');
  const elements = Object.fromEntries(['pw-current', 'pw-new', 'pw-confirm', 'pw-result', 'remote-secret']
    .map(id => [id, { value: 'valor-ficticio', textContent: 'resultado' }]));
  const document = { activeElement: null, getElementById: id => elements[id], querySelector: () => ({}) };
  let clear = null;
  const window = { poke: { onClearPasswords: handler => { clear = handler; } } };
  const start = renderer.indexOf("const passwordForm = document.querySelector('#password-settings');");
  const end = renderer.indexOf('window.poke.onClearPasswords?.(clearOnLock);') + 'window.poke.onClearPasswords?.(clearOnLock);'.length;
  vm.runInNewContext(renderer.slice(start, end), { document, window });
  assert.equal(typeof clear, 'function');
  clear();
  for (const id of ['pw-current', 'pw-new', 'pw-confirm', 'remote-secret']) assert.equal(elements[id].value, '', id);
  assert.equal(elements['pw-result'].textContent, '');
});

test('salvar ou remover a senha que falha não apaga o rascunho do aviso remoto', async () => {
  const renderer = fs.readFileSync(path.join(__dirname, '../src/renderer.js'), 'utf8');
  const elements = Object.fromEntries(['pw-current', 'pw-new', 'pw-confirm', 'pw-idle', 'pw-result', 'remote-secret', 'pw-remove', 'pw-lock']
    .map(id => [id, { value: id === 'remote-secret' ? 'rascunho-ficticio' : id.startsWith('pw-') ? 'valor' : '', textContent: '', dataset: {} }]));
  elements['pw-idle'].value = '5';
  const document = { activeElement: null, getElementById: id => elements[id], querySelector: () => ({}) };
  let clear = null;
  const window = { poke: {
    onClearPasswords: handler => { clear = handler; },
    command: async () => { throw new Error('Senha atual incorreta'); }
  } };
  const mobileView = { clearPasswords() {} };
  const start = renderer.indexOf("const passwordForm = document.querySelector('#password-settings');");
  const end = renderer.indexOf("const sc = window.PokeShortcuts;");
  vm.runInNewContext(renderer.slice(start, end), { document, window, mobileView, errorText: error => error.message });
  await elements['pw-remove'].onclick();
  assert.equal(elements['pw-result'].textContent, 'Senha atual incorreta');
  for (const id of ['pw-current', 'pw-new', 'pw-confirm']) assert.equal(elements[id].value, '', id);
  assert.equal(elements['remote-secret'].value, 'rascunho-ficticio', 'o erro ao mexer na senha não apaga o campo remoto');
  clear();
  assert.equal(elements['remote-secret'].value, '', 'o bloqueio continua limpando o campo remoto');
});
