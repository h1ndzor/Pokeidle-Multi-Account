const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createUpdates, CHECK_EVERY_MS } = require('../src/app-updates');

// Atualizador falso: verifica e baixa em operações separadas.
function fixture(enabled = true, onError = () => {}, { preference, version = '0.4.0' } = {}) {
  const updater = new EventEmitter(), calls = [], announced = [], timers = [];
  updater.checkForUpdates = async () => {
    calls.push('check');
    updater.emit('update-available', { version: '0.5.0' });
    if (updater.autoDownload) await updater.downloadUpdate();
    return { cancellationToken: { cancel() { this.cancelled = true; } } };
  };
  updater.downloadUpdate = async () => {
    calls.push('download'); updater.emit('download-progress', { percent: 65 }); updater.emit('update-downloaded', { version: '0.5.0' });
  };
  updater.quitAndInstall = (silent, runAfter) => calls.push(`install silent=${silent} runAfter=${runAfter}`);
  const control = createUpdates({ updater, enabled, version, preference, disabledReason: 'disabled', notify() {},
    prepareInstall: async () => calls.push('flush'), announce: version => announced.push(version), onError, every: (fn, ms) => timers.push({ fn, ms }) });
  return { updater, calls, control, announced, timers };
}

test('baixa automaticamente, avisa uma vez e instala ao fechar desbloqueado', async () => {
  const { updater, calls, control, announced } = fixture();
  assert.equal(updater.autoDownload, false);
  assert.equal(updater.autoInstallOnAppQuit, false);
  await control.action('install');
  assert.deepEqual(calls, [], 'nada para instalar ainda');
  await control.action('check');
  assert.deepEqual(calls, ['check','download']);
  assert.equal(updater.autoInstallOnAppQuit,true);
  control.setLocked(true); assert.equal(updater.autoInstallOnAppQuit,false);
  control.setLocked(false); assert.equal(updater.autoInstallOnAppQuit,true);
  const state = control.getState();
  assert.equal(state.phase, 'ready');
  assert.equal(state.nextVersion, '0.5.0');
  assert.match(state.message, /instalada ao fechar/);
  assert.deepEqual(announced, ['0.5.0']);
  updater.emit('update-downloaded', { version: '0.5.0' });
  assert.deepEqual(announced, ['0.5.0'], 'o aviso não repete');
});

test('reiniciar agora instala em silêncio e reabre o app', async () => {
  const { calls, control } = fixture();
  await control.action('check');
  await control.action('download');
  await control.action('install'); await control.action('install');
  assert.deepEqual(calls, ['check', 'download', 'flush', 'install silent=true runAfter=true']);
  assert.equal(control.getState().phase, 'installing');
});

test('procura versão nova a cada 6 horas, sem atrapalhar uma versão já pronta', async () => {
  const { updater, calls, control, timers } = fixture();
  control.start();
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, CHECK_EVERY_MS);
  await timers[0].fn();
  await control.action('download');
  assert.equal(control.getState().phase, 'ready');
  await timers[0].fn();
  assert.deepEqual(calls, ['check', 'download'], 'com a versão pronta não verifica de novo');
  updater.emit('error', new Error('rede'));
  assert.equal(control.getState().phase, 'ready', 'um erro depois do download não perde a versão pronta');
});

test('modo de desenvolvimento não consulta nem instala', async () => {
  const { calls, control, timers } = fixture(false);
  for (const action of ['check', 'install']) await control.action(action);
  control.start();
  assert.deepEqual(calls, []); assert.deepEqual(timers, []);
  assert.equal(control.getState().phase, 'disabled');
});

test('falha de rede pode ser tentada novamente, inclusive no meio do download', async () => {
  const { updater, control } = fixture();
  const original = updater.checkForUpdates;
  updater.checkForUpdates = async () => { throw Error('offline'); };
  await control.action('check'); assert.equal(control.getState().phase, 'error');
  updater.checkForUpdates = async () => { updater.emit('update-available', { version: '0.5.0' }); updater.emit('error', new Error('caiu')); };
  await control.action('check'); assert.equal(control.getState().phase, 'error');
  updater.checkForUpdates = original; await control.action('check'); await control.action('download'); assert.equal(control.getState().phase, 'ready');
});

test('cada falha da atualização vai para o registro com o erro original', async () => {
  const reported = [], { updater, control } = fixture(true, error => reported.push(error.message));
  updater.checkForUpdates = async () => { throw Error('offline'); };
  await control.action('check');
  updater.emit('error', new Error('404'));
  assert.equal(control.getState().phase, 'error');
  await control.action('install');
  assert.deepEqual(reported, ['offline', '404'], 'instalar sem versão pronta não é falha');
  updater.emit('error', new Error('caiu'));
  assert.deepEqual(reported, ['offline', '404', 'caiu']);
});

test('troca descarta oferta ou pacote pronto; flags mudam só na próxima consulta', async () => {
  const {control, updater, calls} = fixture(), saved = [];
  control.setChannel('beta', c => saved.push(c));
  assert.deepEqual(calls, []); assert.equal(updater.allowPrerelease,false);
  await control.action('check'); assert.equal(updater.allowPrerelease,true);
  await control.action('download');
  control.setChannel('stable', c => saved.push(c));
  assert.equal(updater.autoInstallOnAppQuit,false);
  await control.action('install'); await control.action('download');
  assert.deepEqual(calls, ['check','download']); assert.deepEqual(saved,['beta','stable']);
  await control.action('check'); assert.equal(updater.allowPrerelease,false); assert.equal(updater.allowDowngrade,false);
});

test('estável não oferece manifesto de pré-lançamento nem aceita conclusão atrasada', async () => {
  const {control, updater, calls} = fixture();
  updater.checkForUpdates = () => updater.emit('update-available', {version:'2.0.0-beta.1'});
  await control.action('check'); await control.action('download');
  updater.emit('update-downloaded',{version:'2.0.0-beta.1'});
  await control.action('install');
  assert.equal(control.getState().phase,'current'); assert.deepEqual(calls,[]);
});

test('reinstalar a estável com Beta salvo traz a beta de volta na verificação', async () => {
  const { updater, control } = fixture(true, () => {}, { preference: 'beta', version: '1.2.0' });
  assert.equal(control.getState().channel, 'beta');
  updater.checkForUpdates = () => updater.emit('update-available', { version: '1.3.0-beta.1' });
  await control.action('check');
  assert.equal(control.getState().phase, 'available');
  assert.equal(control.getState().nextVersion, '1.3.0-beta.1');
});

test('sem escolha salva, a estável 1.2.0 não aceita a beta oferecida', async () => {
  const { updater, control } = fixture(true, () => {}, { version: '1.2.0' });
  assert.equal(control.getState().channel, 'stable');
  updater.checkForUpdates = () => updater.emit('update-available', { version: '1.3.0-beta.1' });
  await control.action('check');
  assert.equal(control.getState().phase, 'current');
  assert.equal(control.getState().nextVersion, '');
});

test('escolher Estável antes de sair da beta guarda a escolha e não rebaixa a versão', async () => {
  const saved = [];
  const { updater, control } = fixture(true, () => {}, { preference: 'beta', version: '1.3.0-beta.1' });
  control.setChannel('stable', c => saved.push(c));
  assert.deepEqual(saved, ['stable']);
  assert.equal(control.getState().channel, 'stable');
  updater.checkForUpdates = () => updater.emit('update-available', { version: '1.3.0-beta.1' });
  await control.action('check');
  assert.equal(updater.allowPrerelease, false);
  assert.equal(updater.allowDowngrade, false);
  assert.equal(control.getState().phase, 'current');
});

test('bloquear cancela o download, descarta conclusão tardia e retoma após desbloquear', async () => {
  const {updater,control,calls} = fixture();
  const normal = updater.downloadUpdate;
  let cancel;
  updater.downloadUpdate = token => new Promise(resolve => { cancel = token; token.cancel = () => { token.cancelled = true; resolve(); }; });
  const pending = control.action('check');
  await new Promise(setImmediate);
  control.setLocked(true);
  assert.equal(cancel.cancelled,true);
  updater.emit('update-downloaded',{version:'0.5.0'});
  await pending;
  assert.equal(updater.autoInstallOnAppQuit,false);
  await control.action('check'); assert.deepEqual(calls,['check']);
  updater.downloadUpdate = normal;
  control.setLocked(false);
  await new Promise(setImmediate);
  assert.deepEqual(calls,['check','check','download']);
  assert.equal(updater.autoInstallOnAppQuit,true);
});
