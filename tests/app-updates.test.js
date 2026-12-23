const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createUpdates, CHECK_EVERY_MS, INSTALL_GRACE_MS } = require('../src/app-updates');

// Atualizador falso: verifica e baixa em operações separadas.
function fixture(enabled = true, onError = () => {}, { preference, version = '0.4.0', delay, prepareInstall } = {}) {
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
    prepareInstall: prepareInstall ?? (async () => calls.push('flush')), announce: version => announced.push(version), onError, every: (fn, ms) => timers.push({ fn, ms }), delay });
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

test('erro ao instalar sem o app sair libera Verificar e não repete a instalação', async () => {
  const { updater, control, calls } = fixture();
  await control.action('check'); await control.action('download');
  updater.quitAndInstall = () => {}; // O instalador não sai e não pede o fechamento.
  await control.action('install');
  assert.equal(control.getState().phase, 'installing');
  updater.emit('error', new Error('não saiu'));
  const state = control.getState();
  assert.equal(state.phase, 'error');
  assert.match(state.message, /Verificar/);
  assert.equal(state.nextVersion, '', 'a oferta antiga sai da tela');
  assert.equal(updater.autoInstallOnAppQuit, false, 'sair não instala a versão velha escondida');
  // "Verificar" funciona de novo a partir do erro: baixa de novo, mas instala só quando a pessoa pedir.
  await control.action('check');
  assert.deepEqual(calls, ['check', 'download', 'flush', 'check', 'download']);
  assert.equal(control.getState().phase, 'ready');
  // Com o fechamento para instalar funcionando de novo, a instalação volta ao normal.
  updater.quitAndInstall = (silent, runAfter) => calls.push(`install silent=${silent} runAfter=${runAfter}`);
  await control.action('install');
  assert.deepEqual(calls, ['check', 'download', 'flush', 'check', 'download', 'flush', 'install silent=true runAfter=true']);
});

test('prazo de segurança libera a tela também sem evento de erro', async () => {
  const delays = [];
  const { updater, control } = fixture(true, () => {}, { delay: (fn, ms) => { delays.push({ fn, ms }); return {}; } });
  await control.action('check'); await control.action('download');
  updater.quitAndInstall = () => {};
  await control.action('install');
  assert.equal(delays.length, 1);
  assert.equal(delays[0].ms, INSTALL_GRACE_MS);
  assert.equal(control.getState().phase, 'installing');
  await delays[0].fn();
  assert.equal(control.getState().phase, 'error');
  assert.match(control.getState().message, /Verificar/);
});

test('fechamento confirmado para instalar silencia erro novo e não muda a tela', async () => {
  const delays = [];
  const { updater, control } = fixture(true, () => {}, { delay: (fn, ms) => { delays.push({ fn, ms }); return {}; } });
  await control.action('check'); await control.action('download');
  await control.action('install');
  control.markQuitting();
  updater.emit('error', new Error('tarde demais'));
  assert.equal(control.getState().phase, 'installing', 'o app está saindo; a tela não precisa de estado novo');
  await delays[0].fn();
  assert.equal(control.getState().phase, 'installing', 'o prazo não age depois da confirmação de saída');
});

test('sessões sem gravar ao fechar desarmam a instalação desta saída, sem perder a versão pronta', async () => {
  const { updater, control } = fixture();
  await control.action('check'); await control.action('download');
  assert.equal(updater.autoInstallOnAppQuit, true);
  control.disarmInstall('Versão pronta, mas não instala ao fechar nesta saída.');
  assert.equal(updater.autoInstallOnAppQuit, false);
  assert.equal(control.getState().phase, 'ready', 'a versão continua pronta na tela');
  assert.match(control.getState().message, /não instala ao fechar/);
  control.setLocked(true); control.setLocked(false);
  assert.equal(updater.autoInstallOnAppQuit, false, 'bloquear e desbloquear não rearma o que foi desarmado');
});

test('depois de um erro ao instalar, o tique periódico com a mesma versão não rearma a instalação ao fechar', async () => {
  const { updater, control, timers, calls } = fixture();
  control.start();
  await control.action('check'); await control.action('download');
  updater.quitAndInstall = () => {}; // o instalador não sai e não pede o fechamento
  await control.action('install');
  updater.emit('error', new Error('não saiu'));
  assert.equal(control.getState().phase, 'error');
  await timers[0].fn(); // verificação periódica com a mesma oferta
  const state = control.getState();
  assert.equal(state.phase, 'ready');
  assert.equal(updater.autoInstallOnAppQuit, false, 'a mesma versão que falhou não instala ao fechar sem a pessoa pedir');
  assert.match(state.message, /não instala ao fechar/);
  // Instalar continua possível quando a pessoa pede, e volta ao normal.
  updater.quitAndInstall = (silent, runAfter) => calls.push(`install silent=${silent} runAfter=${runAfter}`);
  await control.action('install');
  assert.equal(control.getState().phase, 'installing');
});

test('versão nova depois de um erro volta a instalar ao fechar', async () => {
  const { updater, control, timers } = fixture();
  control.start();
  await control.action('check'); await control.action('download');
  updater.quitAndInstall = () => {};
  await control.action('install');
  updater.emit('error', new Error('não saiu'));
  updater.checkForUpdates = async () => { updater.emit('update-available', { version: '0.6.0' }); return { cancellationToken: { cancel() {} } }; };
  updater.downloadUpdate = async () => { updater.emit('update-downloaded', { version: '0.6.0' }); };
  await timers[0].fn();
  const state = control.getState();
  assert.equal(state.phase, 'ready');
  assert.equal(state.nextVersion, '0.6.0');
  assert.equal(updater.autoInstallOnAppQuit, true, 'ciclo novo com versão diferente rearma a instalação');
  assert.match(state.message, /Será instalada ao fechar/);
});

test('trocar de canal esquece a versão que falhou', async () => {
  const { updater, control, timers } = fixture();
  control.start();
  await control.action('check'); await control.action('download');
  updater.quitAndInstall = () => {};
  await control.action('install');
  updater.emit('error', new Error('não saiu'));
  await timers[0].fn(); // mesma versão baixa de novo, sem instalar ao fechar
  assert.equal(updater.autoInstallOnAppQuit, false);
  control.setChannel('beta', () => {});
  await timers[0].fn();
  assert.equal(updater.autoInstallOnAppQuit, true, 'canal novo, ciclo novo');
});

test('falha ao persistir o canal não esquece a versão que falhou (nem desarma a saída)', async () => {
  const { updater, control, timers } = fixture();
  control.start();
  await control.action('check'); await control.action('download');
  updater.quitAndInstall = () => {};
  await control.action('install');
  updater.emit('error', new Error('não saiu'));
  const eio = Object.assign(Error('EIO: disco falhou'), { code: 'EIO' });
  assert.throws(() => control.setChannel('beta', () => { throw eio; }), /EIO/);
  assert.equal(control.getState().channel, 'stable', 'o canal não mudou');
  assert.equal(control.getState().phase, 'error', 'o estado do atualizador não mudou');
  await timers[0].fn(); // tique periódico com a mesma oferta
  const state = control.getState();
  assert.equal(state.phase, 'ready');
  assert.equal(state.nextVersion, '0.5.0');
  assert.equal(updater.autoInstallOnAppQuit, false, 'a versão que falhou continua sem instalar ao fechar sozinha');
});

test('escolher o mesmo canal não esquece a versão que falhou', async () => {
  const { updater, control, timers } = fixture();
  control.start();
  await control.action('check'); await control.action('download');
  updater.quitAndInstall = () => {};
  await control.action('install');
  updater.emit('error', new Error('não saiu'));
  const saved = [];
  control.setChannel('stable', c => saved.push(c)); // mesmo canal: persiste, mas não recomeça o ciclo
  assert.deepEqual(saved, ['stable']);
  await timers[0].fn();
  assert.equal(control.getState().phase, 'ready');
  assert.equal(updater.autoInstallOnAppQuit, false, 'sem troca efetiva, a lembrança da falha continua');
});

test('exceção síncrona de quitAndInstall é falha da tentativa, não falha genérica', async () => {
  const reported = [];
  const { updater, control, timers, calls } = fixture(true, error => reported.push(error.message));
  control.start();
  await control.action('check'); await control.action('download');
  updater.quitAndInstall = () => { throw Error('instalador explodiu'); };
  await control.action('install');
  const state = control.getState();
  assert.equal(state.phase, 'error');
  assert.match(state.message, /Verificar/, 'mensagem da falha da tentativa');
  assert.doesNotMatch(state.message, /Confira a conexão/, 'não vira falha genérica de conexão');
  assert.equal(updater.autoInstallOnAppQuit, false);
  assert.deepEqual(reported, ['instalador explodiu'], 'o erro original vai ao registro');
  assert.deepEqual(calls, ['check', 'download', 'flush'], 'não registra instalação que não aconteceu');
  await timers[0].fn(); // tique periódico com a mesma oferta
  assert.equal(control.getState().phase, 'ready');
  assert.equal(updater.autoInstallOnAppQuit, false, 'a versão que falhou não instala ao fechar sozinha');
});

test('falha no preparo da instalação tem mensagem própria, sem virar problema de conexão', async () => {
  const { control } = fixture(true, () => {}, { prepareInstall: async () => { throw Error('Não foi possível gravar as sessões de 2 conta(s). A atualização não começou.'); } });
  await control.action('check'); await control.action('download');
  await control.action('install');
  const state = control.getState();
  assert.equal(state.phase, 'error');
  assert.match(state.message, /não começou/);
  assert.doesNotMatch(state.message, /Confira a conexão/);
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
