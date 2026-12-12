const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createUpdates, CHECK_EVERY_MS } = require('../src/app-updates');

// Atualizador falso: verifica e baixa em operações separadas.
function fixture(enabled = true, onError = () => {}) {
  const updater = new EventEmitter(), calls = [], announced = [], timers = [];
  updater.checkForUpdates = async () => {
    calls.push('check');
    updater.emit('update-available', { version: '0.5.0' });
    if (updater.autoDownload) await updater.downloadUpdate();
  };
  updater.downloadUpdate = async () => {
    calls.push('download'); updater.emit('download-progress', { percent: 65 }); updater.emit('update-downloaded', { version: '0.5.0' });
  };
  updater.quitAndInstall = (silent, runAfter) => calls.push(`install silent=${silent} runAfter=${runAfter}`);
  const control = createUpdates({ updater, enabled, version: '0.4.0', disabledReason: 'disabled', notify() {},
    prepareInstall: async () => calls.push('flush'), announce: version => announced.push(version), onError, every: (fn, ms) => timers.push({ fn, ms }) });
  return { updater, calls, control, announced, timers };
}

test('só baixa a pedido, avisa uma vez e não instala ao fechar', async () => {
  const { updater, calls, control, announced } = fixture();
  assert.equal(updater.autoDownload, false);
  assert.equal(updater.autoInstallOnAppQuit, false);
  await control.action('install');
  assert.deepEqual(calls, [], 'nada para instalar ainda');
  await control.action('check');
  assert.deepEqual(calls, ['check']);
  assert.equal(control.getState().phase, 'available');
  await control.action('download');
  const state = control.getState();
  assert.equal(state.phase, 'ready');
  assert.equal(state.nextVersion, '0.5.0');
  assert.match(state.message, /Escolha quando reiniciar/);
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
