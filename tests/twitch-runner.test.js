// Prova o isolamento dos ciclos e o descarte dos dados remotos, sem abrir o Electron.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createTwitchFarm, READ_SCRIPT, CLAIM_SCRIPT } = require('../src/twitch-farm');
const { createTwitchRunner } = require('../src/twitch-runner');

function setup() {
  const farm = createTwitchFarm({ now: () => 42 });
  farm.configure({ enabled: true, acceptedRisk: true, channel: 'canal' });
  const ctx = { timers: [], cleared: [], windows: [], scripts: [], logs: [], auth: true,
    current: 'https://www.twitch.tv/CANAL', result: () => ({ playing: true, points: 3, extra: 'privado' }) };
  const runner = createTwitchRunner({ farm, now: () => ctx.now ?? 0, hasAuthCookie: async () => ctx.auth, log: (...args) => ctx.logs.push(args),
    openWindow(url) {
      assert.equal(url, 'https://www.twitch.tv/' + farm.state().channel);
      const w = { url: () => ctx.current, destroy: () => { w.closed = true; },
        read: script => { ctx.scripts.push(script); return ctx.result(script); } };
      ctx.windows.push(w);
      return w;
    },
    setTimer(fn, ms) { assert.equal(ms, 15000); ctx.timers.push(fn); return ctx.timers.length; },
    clearTimer: id => ctx.cleared.push(id) });
  return { ctx, runner, farm };
}

test('só lê o host e o canal exatos; um resultado válido passa pelo filtro', async () => {
  const { ctx, runner, farm } = setup();
  await runner.start();
  for (const url of ['https://player.twitch.tv/canal', 'https://www.twitch.tv/outro', 'https://www.twitch.tv/canal/', 'http://www.twitch.tv/canal']) {
    ctx.current = url;
    await ctx.timers[0]();
  }
  assert.deepEqual(ctx.scripts, []);
  ctx.current = 'https://www.twitch.tv/CaNaL';
  await ctx.timers[0]();
  assert.deepEqual(ctx.scripts, [READ_SCRIPT]);
  assert.equal(farm.state().points, 3);
  assert.equal(farm.state().extra, undefined);
});

test('parar cancela o timer, fecha a janela e neutraliza um callback já agendado', async () => {
  const { ctx, runner } = setup();
  await runner.start();
  runner.stop();
  await ctx.timers[0]();
  assert.deepEqual(ctx.scripts, []);
  assert.deepEqual(ctx.cleared, [1]);
  assert.equal(ctx.windows[0].closed, true);
});

test('resposta atrasada do canal anterior não substitui a leitura nova', async () => {
  const { ctx, runner, farm } = setup();
  await runner.start();
  let finish, entered;
  const ready = new Promise(resolve => { entered = resolve; });
  ctx.result = () => new Promise(resolve => { finish = resolve; entered(); });
  const pending = ctx.timers[0]();
  await ready;
  runner.stop();
  farm.configure({ enabled: true, acceptedRisk: true, channel: 'outro', autoClaim: true });
  ctx.current = 'https://www.twitch.tv/outro';
  await runner.start();
  ctx.result = () => ({ points: 4 });
  await ctx.timers[1]();
  finish({ points: 999, claimable: true });
  await pending;
  assert.equal(farm.state().points, 4);
  assert.deepEqual(ctx.scripts, [READ_SCRIPT, READ_SCRIPT]);
});

test('erro de página vira leitura-falhou sem repassar texto ao log', async () => {
  const { ctx, runner, farm } = setup();
  await runner.start();
  ctx.result = () => { throw Error('texto privado'); };
  await ctx.timers[0]();
  assert.equal(farm.state().error, 'leitura-falhou');
  assert.deepEqual(ctx.logs, [['twitch-leitura-falhou']]);
});

test('somente true conecta; perder a autenticação encerra a vigia', async () => {
  const { ctx, runner, farm } = setup();
  await runner.start();
  assert.equal(farm.state().connected, true);
  ctx.auth = { value: 'privado' };
  await ctx.timers[0]();
  assert.equal(farm.state().connected, false);
  assert.equal(farm.state().watching, false);
  assert.equal(ctx.windows[0].closed, true);
  assert.deepEqual(ctx.scripts, []);
});

test('consulta de autenticação retorna só a presença e não atribui o conteúdo', () => {
  const main = fs.readFileSync(require.resolve('../src/main'), 'utf8');
  const body = main.match(/async function hasAuthCookie\(\) \{([^]*?)\n\}/)[1].trim();
  assert.equal(body, "return (await isolatedSession().cookies.get({ url: 'https://www.twitch.tv', name: AUTH_COOKIE })).length > 0;");
  assert.doesNotMatch(main.replace(body, ''), /cookies\s*\.\s*get\b/);
});

test('baú exige opção e sinal atuais e espera 30 segundos inclusive após falha', async () => {
  const { ctx, farm, runner } = setup();
  let signal = true, reply = 'true';
  ctx.result = script => script === READ_SCRIPT ? { claimable: signal } : reply;
  await runner.start();
  const tick = ctx.timers[0];
  await tick();
  farm.configure({ ...farm.state(), autoClaim: true });
  signal = 'true';
  await tick();
  assert.deepEqual(ctx.scripts, [READ_SCRIPT, READ_SCRIPT]);
  signal = true;
  await tick();
  assert.equal(farm.state().claims, 0);
  reply = true;
  ctx.now = 29999;
  await tick();
  assert.equal(ctx.scripts.filter(s => s === CLAIM_SCRIPT).length, 1);
  ctx.now++;
  await tick();
  assert.equal(farm.state().claims, 1);
  assert.equal(farm.state().lastClaimAt, 42);
  ctx.now += 30000;
  ctx.result = script => {
    if (script === READ_SCRIPT) return { claimable: true };
    throw Error('conteúdo privado');
  };
  await tick();
  await tick();
  assert.deepEqual(ctx.logs, [['twitch-leitura-falhou']]);
  assert.equal(ctx.scripts.filter(s => s === CLAIM_SCRIPT).length, 3);
  runner.stop();
  assert.equal(farm.state().claims, 0);
  assert.equal(farm.state().lastClaimAt, null);
});

test('reconfere o destino imediatamente antes de injetar o clique', async () => {
  const { ctx, farm, runner } = setup();
  farm.configure({ ...farm.state(), autoClaim: true });
  ctx.result = () => ({ claimable: true });
  await runner.start();
  let checks = 0;
  ctx.windows[0].url = () => ++checks < 3 ? ctx.current : 'https://www.twitch.tv/outro';
  await ctx.timers[0]();
  assert.deepEqual(ctx.scripts, [READ_SCRIPT]);
});
