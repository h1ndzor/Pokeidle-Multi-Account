'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createLivesRunner } = require('../src/lives-runner');
const config = { acceptedRisk:true, enabled:true, max:2, quality160:true };
const noRewards = { seletorNaoEncontrado:false, pontos:null, bauPronto:false, ultimoResgate:null, erro:'' };
const tw = { platform:'twitch', channel:'abc' };
const kick = { platform:'kick', channel:'xyz' };
const settle = () => new Promise(resolve => setImmediate(resolve));
function fixture(memory) {
  const windows = [];
  const f = { windows, logs:[], rows:[{ ...tw, viewers:2 }, { ...kick, viewers:1 }], changes:0 };
  const runner = createLivesRunner({
    now: () => f.time ?? 0, rewardError: message => f.logs.push(message),
    memory, official: () => f.rows,
    changed: () => f.changes++,
    openWindow(target, quality160, closed) {
      if (f.fail) throw Error('erro interno');
      const w = { target, quality160, closed, setOptions(options) { this.options = options; }, read: () => 'tocando', destroy() { this.dead = true; closed(false); } };
      windows.push(w);
      return w;
    },
    setTimer(tick, ms) {
      assert.equal(ms, 5000);
      assert.ok(!f.tick);
      return f.tick = tick;
    },
    clearTimer(id) { assert.equal(id,f.tick); f.tick = null; }
  });
  return Object.assign(f, runner, { send: (name, value) => runner.command('lives-app-' + name, value) });
}

test('nada ao iniciar, habilitar ou desbloquear; parada também fecha o login e invalida consentimento', () => {
  const f = fixture();
  const initial = { logoutStatus:'idle', autoBau:false, mostrarPontos:false, dailyKick:false, acceptedRisk:false, enabled:false, maxTwitch:1, maxKick:1, quality160:false,
    saveData:false, hideChat:false, memoryGuard:false, memoryWarning:false, error:'', lives:[] };
  assert.deepEqual(f.state(),initial);
  f.send('open');
  f.send('login','kick');
  assert.match(f.state().error,/Aceite/);
  f.send('config',config);
  assert.equal(f.windows.length,0);
  f.send('login','kick');
  f.send('login','twitch');
  assert.ok(f.windows[0].dead);
  f.send('open');
  f.send('open');
  assert.equal(f.windows.length,4);
  assert.ok(f.windows[2].quality160);
  assert.deepEqual(f.state().lives,[tw,kick].map(l => ({ ...l, status:'desconhecido', ...noRewards })));
  f.stop();
  assert.ok(f.windows.every(w => w.dead));
  assert.equal(f.tick,null);
  assert.deepEqual(f.state(),initial);
});
test('reduz limite, fecha, não repõe sozinho, verifica de novo antes de recarregar', () => {
  const f = fixture();
  f.send('config',config);
  f.send('open');
  f.send('config',{ ...config, max:1 });
  assert.ok(f.windows[1].dead);
  f.send('close',tw);
  f.send('reload',tw);
  assert.equal(f.windows.length,2);
  f.send('open');
  f.rows = [kick];
  f.send('reload',tw);
  assert.match(f.state().error,/mais ativa/);
  assert.equal(f.windows.length,3);
  f.send('open');
  f.rows = [];
  f.tick();
  assert.ok(!f.tick);
  assert.deepEqual(f.state().lives,[]);
  f.send('open');
  assert.match(f.state().error,/Nenhuma/);
});
test('não aceita dados livres, leitura duplicada ou retorno do player anterior', async () => {
  const f = fixture();
  f.send('config',config);
  f.send('open');
  let resolve, count = 0;
  f.windows[0].read = () => new Promise(done => { count++; resolve = done; });
  f.windows[1].read = () => ({ arbitrary:true });
  f.tick(); f.tick();
  assert.equal(count,1);
  f.send('reload',tw);
  resolve('tocando');
  await settle();
  assert.ok(f.state().lives.every(l => l.status === 'desconhecido'));
  f.windows[1].read = () => 'mudo-no-player';
  f.tick();
  await settle();
  assert.deepEqual(f.state().lives.map(l => l.status),['mudo-no-player','tocando']);
  f.windows[1].read = () => { throw Error('erro interno'); };
  f.tick();
  await settle();
  assert.equal(f.state().lives[0].status,'desconhecido');
  f.send('config',{ ...config, quality160:false });
  assert.ok(!f.tick && f.windows.every(w => w.dead));
});
test('erros fecham sem publicar exceção interna e desligar cancela tudo', () => {
  const f = fixture();
  f.send('config',config);
  f.fail = true;
  f.send('open');
  assert.equal(f.state().error,'Não foi possível abrir a live.');
  assert.ok(!f.tick);
  f.send('login','kick');
  assert.equal(f.state().error,'Não foi possível abrir a janela de entrada.');
  f.fail = false;
  f.send('open');
  f.windows[0].closed(true);
  assert.equal(f.state().lives.length,1);
  f.send('config',{ ...config, enabled:false });
  assert.ok(!f.tick && f.windows.every(w => w.dead));
});
test('integração do main: guard, estado da UI, bloqueio, saída e atualização; sem configuração salva', () => {
  const main = fs.readFileSync(require.resolve('../src/main'), 'utf8');
  assert.match(main,/function enterLock\(\) \{\s*livesApp\.stop\(\)/);
  assert.match(main,/livesApp: livesApp\.state\(\)/);
  assert.match(main,/closing \|\| !allowed\('ui', command, value, gate\.locked\).*\n\s*if \(command === 'lives-app-logout'\) \{\s*await livesApp\.logout\(\(\) => dialog\.showMessageBoxSync/);
  assert.match(main,/defaultId: 0, cancelId: 0,[\s\S]*?clearLives\(session\)[\s\S]*?else livesApp\.command/);
  assert.match(main,/before-quit-for-update.*livesApp\.stop/);
  assert.match(main,/app\.on\('before-quit'.*livesApp\.stop/);
  assert.match(main,/closing = true;\s*livesApp\.stop/);
  assert.doesNotMatch(main,/config\.livesApp|saved\.livesApp/);
});

const v2 = { acceptedRisk:true, enabled:true, quality160:false, maxTwitch:2, maxKick:4,
  saveData:false, hideChat:false, memoryGuard:false };

test('config v2 só reduz as janelas excedentes da plataforma, sem abrir novas', () => {
  const f = fixture();
  f.rows.push({ ...tw, channel:'xyz' });
  f.send('config',v2);
  f.send('open');
  assert.equal(f.windows.length,3);
  f.send('config',{ ...v2, maxTwitch:0 });
  assert.deepEqual(f.state().lives, [{ ...kick, status:'desconhecido', ...noRewards }]);
  f.send('config',{ ...v2, maxTwitch:0, maxKick:0 });
  f.send('open');
  assert.match(f.state().error,/limite/);
  f.send('config',v2);
  assert.equal(f.windows.length,3);
});

test('vigia opt-in: PID, limiares estritos, carências independentes e aviso reversível', () => {
  let time = 0, samples = 0, free = 15, kickPid = 33;
  const logs = [], reloads = [];
  const f = fixture({
    now: () => time, warn: msg => logs.push(msg), platform:'linux',
    os:{ totalmem:() => 100, freemem:() => free },
    metrics() {
      samples++;
      return [[11,501],[22,500],[44,600]].map(([pid,mb]) => ({ pid, memory:{ workingSetSize:mb*1024 } }));
    }
  });
  f.send('config',v2);
  f.send('open');
  f.windows.forEach((w,i) => {
    w.pid = () => i ? kickPid : 11;
    w.reload = () => { reloads.push(i); return true; };
  });
  time = 30000;
  f.tick();
  assert.equal(samples,0);
  const on = { ...v2, memoryGuard:true };
  f.send('config',on);
  time = 59999;
  f.tick();
  assert.equal(samples,0);
  time++;
  f.tick();
  assert.equal(samples,1);
  assert.deepEqual(reloads,[0]);
  assert.equal(f.state().memoryWarning,false);
  free = 14;
  kickPid = 22;
  time += 30000;
  f.tick();
  assert.deepEqual(reloads,[0]);
  assert.equal(f.state().memoryWarning,true);
  assert.equal(f.changes,1);
  kickPid = 44;
  time += 30000;
  f.tick();
  assert.deepEqual(reloads,[0,1]);
  assert.equal(logs.length,3);
  f.send('config',v2);
  assert.equal(f.state().memoryWarning,false);
  f.send('config',on);
  time = 630000;
  f.tick();
  assert.equal(logs.length,3);
  time = 660000;
  f.tick();
  assert.deepEqual(reloads,[0,1,0]);
  time = 690000;
  f.tick();
  assert.equal(logs.filter(m => m.includes('85%')).length,2);
  free = 20;
  time += 30000;
  f.tick();
  assert.deepEqual(reloads,[0,1,0,1]);
  assert.ok(!f.state().memoryWarning);
  assert.equal(f.windows.length,2);
  assert.ok(logs.every(m => !/https|abc|xyz/.test(m)));
  free = 0;
  time += 30000;
  f.tick();
  f.stop();
  assert.ok(!f.state().memoryWarning && !f.tick);
});

test('vigia Windows usa working set privado, ignora leituras ausentes e falhas sem fechar', () => {
  let time = 0, mb, count = 0;
  const f = fixture({
    now: () => time, warn() {}, platform:'win32',
    os:{ totalmem:() => 100, freemem:() => 50 },
    metrics() {
      if (time === 30000) throw Error();
      return [{ pid:77, memory:{ workingSetSize:999999 } }];
    },
    privateSet:{ get: metric => metric.pid === 77 ? mb : null }
  });
  f.send('config',{ ...v2, memoryGuard:true });
  f.send('open');
  f.windows[0].pid = () => { throw Error(); };
  f.windows[1].pid = () => 77;
  f.windows[1].reload = () => { count++; return true; };
  time = 30000; f.tick();
  time = 60000; f.tick();
  assert.equal(count,0);
  mb = 501;
  time = 90000; f.tick();
  assert.equal(count,1);
  assert.equal(f.state().lives.length,2);
});

const enabled = { ...v2, mostrarPontos:true, dailyKick:true, autoBau:true };
test('só o saldo é consultado; baú e Daily não disparam mesmo salvos como ligados', async () => {
  const f = fixture(), calls = [];
  f.rows.push({ ...kick, channel:'outra', viewers:0 });
  f.send('config',enabled);
  const state = f.state();
  assert.equal(state.autoBau, false);
  assert.equal(state.dailyKick, false);
  assert.equal(state.mostrarPontos, true);
  assert.equal(f.windows.length, 0);
  f.send('open');
  f.windows.forEach((w, i) => {
    w.reward = (action, follow) => { calls.push([i, action, follow]); return i; };
  });
  f.tick();
  await settle();
  assert.deepEqual(calls.map(x => x[1]), ['mostrarPontos', 'mostrarPontos', 'mostrarPontos']);
  assert.deepEqual(f.state().lives.map(l => l.pontos), [0, 1, 2]);
  assert.ok(f.state().lives.every(l => !l.bauPronto && l.ultimoResgate === null));
  f.time = 5000;
  f.tick();
  await settle();
  assert.equal(calls.length, 3);
  f.time = 600000;
  f.tick();
  await settle();
  assert.equal(calls.length, 6);
  assert.ok(calls.every(x => x[1] === 'mostrarPontos'));
  f.send('config', v2);
  f.time = 80000000;
  f.tick();
  await settle();
  assert.equal(calls.length, 6);
  assert.ok(f.state().lives.every(l => l.pontos === null && l.ultimoResgate === null));
});

test('pausa e registra somente a ação falha; recarga preserva limite, desligar limpa pausa', async () => {
  const f = fixture();
  f.rows = [tw];
  f.send('config',enabled);
  f.send('open');
  let calls = 0;
  const reward = () => {
    calls++;
    throw Error('não publicar');
  };
  f.windows[0].reward = reward;
  for (const time of [0,30000,60000,120000,180000]) {
    f.time = time;
    f.tick();
    await settle();
    assert.equal(f.state().lives[0].pontos, null);
    assert.equal(f.state().lives[0].erro, time < 120000 ? 'Saldo: falha temporária.' : 'Saldo: ação pausada após 3 falhas.');
    if (time === 0 || time === 120000) {
      f.send('reload',tw);
      f.windows.at(-1).reward = reward;
    }
  }
  assert.equal(calls, 3);
  assert.deepEqual(f.logs, ['Saldo: ação pausada após 3 falhas.']);
  f.send('config',{ ...enabled, mostrarPontos:false });
  assert.equal(f.state().lives[0].erro, '');
  f.send('config',enabled);
  f.time = 240000;
  f.tick();
  await settle();
  assert.equal(calls, 4);
});

test('sem duplicar sondagem pendente e sem aceitar retorno tardio após desligar ou bloquear', async () => {
  const f = fixture();
  f.rows = [kick];
  f.send('config', { ...v2, mostrarPontos:true });
  f.send('open');
  const pending = [];
  f.windows[0].reward = () => new Promise(resolve => pending.push(resolve));
  f.tick();
  await settle();
  assert.equal(pending.length, 1);
  f.time = 30000;
  f.tick();
  await settle();
  assert.equal(pending.length, 1, 'não duplica enquanto a leitura está pendente');
  f.send('config', v2);
  f.send('config', { ...v2, mostrarPontos:true });
  f.time = 30001;
  f.tick();
  await settle();
  assert.equal(pending.length, 2);
  pending[0](999);
  await settle();
  assert.equal(f.state().lives[0].pontos, null, 'retorno antigo não chega ao novo pedido');
  pending[1](42);
  await settle();
  assert.equal(f.state().lives[0].pontos, 42);
  f.time = 60001;
  f.tick();
  await settle();
  assert.equal(pending.length, 3);
  f.stop();
  pending[2](77);
  await settle();
  assert.deepEqual(f.state().lives, []);
  assert.equal(f.state().acceptedRisk, false);
  assert.deepEqual(f.logs, []);
});

test('revogar aceite fecha a live e descarta o saldo pendente', async () => {
  const f = fixture();
  f.rows = [kick];
  f.send('config', { ...v2, mostrarPontos:true });
  f.send('open');
  let calls = 0, resolve;
  f.windows[0].reward = () => { calls++; return new Promise(done => { resolve = done; }); };
  f.tick();
  await settle();
  assert.equal(calls, 1);
  f.send('config', { ...enabled, mostrarPontos:true, enabled:false, acceptedRisk:false });
  assert.equal(f.tick, null);
  resolve(999);
  await settle();
  f.send('config', { ...v2, mostrarPontos:true });
  f.send('open');
  f.windows[1].reward = () => { calls++; return 55; };
  f.time = 30000;
  f.tick();
  await settle();
  assert.equal(calls, 2);
  assert.equal(f.state().lives[0].pontos, 55);
});

test('Sair exige confirmação, fecha players e login antes de limpar e impede reabertura', async () => {
  const f = fixture();
  f.send('config', config); f.send('login','kick'); f.send('open');
  let cleared = 0;
  await f.logout(() => false, () => cleared++);
  assert.equal(cleared, 0);
  assert.ok(f.windows.length && f.windows.every(w => !w.dead));
  await f.logout(() => true, async () => {
    cleared++;
    assert.ok(f.windows.every(w => w.dead));
    assert.equal(f.state().logoutStatus, 'clearing');
    f.send('config', config);
    assert.equal(f.state().enabled, false);
    await f.logout(() => true, () => cleared++);
  });
  assert.equal(cleared, 1);
  assert.equal(f.state().logoutStatus, 'done');
  await f.logout(() => true, async () => { throw Error('interno'); });
  assert.equal(f.state().logoutStatus, 'failed');
  assert.match(f.state().error, /Tente sair/);
});

test('Sair limpa apenas a partição compartilhada das Lives e detecta falha parcial', async () => {
  const { clearLives } = require('../src/lives-view');
  const calls = [];
  await assert.rejects(clearLives({ fromPartition(id) {
    calls.push(id);
    return { clearStorageData: () => calls.push('storage'), clearCache: () => Promise.reject(Error()),
      clearAuthCache: () => calls.push('auth') };
  } }), /Falha/);
  assert.deepEqual(calls, ['persist:pokeidle-lives','storage','auth']);
});

test('baú e Daily não geram busca, aviso nem chamada mesmo salvos como ligados', async () => {
  const f = fixture();
  f.rows = [kick];
  f.send('config', { ...v2, autoBau:true, dailyKick:true });
  assert.equal(f.state().autoBau, false);
  assert.equal(f.state().dailyKick, false);
  f.send('open');
  let calls = 0;
  f.windows[0].reward = () => { calls++; return 'missing'; };
  for (const time of [0,30000,60000,120000,180000,300000,600000,900000]) {
    f.time = time;
    f.tick();
    await settle();
    const live = f.state().lives[0];
    assert.equal(live.seletorNaoEncontrado, false);
    assert.equal(live.erro, '');
  }
  assert.equal(calls, 0);
  assert.deepEqual(f.logs, []);
});

test('Daily não abre painel nem na primeira Kick', async () => {
  const f = fixture();
  f.rows = [kick, { ...kick, channel:'outra' }];
  f.send('config', { ...v2, dailyKick:true });
  f.send('open');
  let calls = 0;
  f.windows.forEach(w => { w.reward = () => { calls++; return 'tracker'; }; });
  for (const time of [0,5000,605000,610000,1210000,1215000]) {
    f.time = time;
    f.tick();
    await settle();
  }
  assert.deepEqual(f.state().lives.map(l => l.seletorNaoEncontrado), [false,false]);
  assert.equal(calls, 0);
  assert.deepEqual(f.logs, []);
});
