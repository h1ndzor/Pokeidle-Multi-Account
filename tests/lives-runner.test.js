'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createLivesRunner } = require('../src/lives-runner');
const config = { acceptedRisk:true, enabled:true, max:2, quality160:true };
const tw = { platform:'twitch', channel:'abc' };
const kick = { platform:'kick', channel:'xyz' };
const settle = () => new Promise(resolve => setImmediate(resolve));
function fixture(memory) {
  const windows = [];
  const f = { windows, rows:[{ ...tw, viewers:2 }, { ...kick, viewers:1 }], changes:0 };
  const runner = createLivesRunner({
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
  const initial = { autoBau:false, mostrarPontos:false, dailyKick:false, acceptedRisk:false, enabled:false, maxTwitch:1, maxKick:1, quality160:false,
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
  assert.deepEqual(f.state().lives,[tw,kick].map(l => ({ ...l, status:'desconhecido' })));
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
  assert.match(main,/closing \|\| !allowed\('ui', command, value, gate\.locked\).*\n\s*livesApp\.command/);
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
  assert.deepEqual(f.state().lives, [{ ...kick, status:'desconhecido' }]);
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
