'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const vm = require('node:vm');
const { createMobileController } = require('../src/mobile-controller');
const { createMobileServer } = require('../src/mobile-server');
const { preferences, validOrigin } = require('../src/mobile-policy');
const { allowed } = require('../src/command-guard');

const origin = 'https://meu-pc.rede.ts.net:8443';
const main = fs.readFileSync(require.resolve('../src/main'), 'utf8');
function fixture(t, opts = {}) {
  const logs = [], dialogs = [], servers = [];
  const log = (...args) => logs.push(args);
  const gate = { locked: false, state: () => ({ enabled: true }) };
  const config = { mobileAccess: preferences({ origin }), updateChannel: 'beta',
    accountCount: 1, enabled: [true], accountAlerts: { remote: [true] },
    remote: { types: { shiny: true, drop: true } }, privateAlerts: false };
  const f = { gate, config, logs, dialogs, servers, epoch: 0, yes: true, trusted: true };
  const controller = createMobileController({
    config, gate, epoch: () => f.epoch, closing: () => false, packaged: true, version: '1.4.0-beta.1',
    save() {}, appLog: { info: log, warn: log },
    confirm(...args) { dialogs.push(args); return f.yes; },
    makeServer(deps) {
      const server = createMobileServer(deps);
      servers.push({ ...deps, server });
      return server;
    }, ...opts
  });
  t.after(async () => {
    controller.stop();
    await Promise.all(servers.map(s => s.server.close()));
  });
  f.controller = controller;
  f.run = (name, value) => controller.command('mobile-' + name, value, () => f.trusted);
  return f;
}

test('celular: origem canônica MagicDNS e preferência desligada mesmo com arquivo adulterado', () => {
  for (const bad of [null, {}, 'https://127.0.0.1', 'https://localhost', 'https://[::1]', 'https://pc.ts.net',
    'http://pc.rede.ts.net', 'https://pc.rede.ts.net:0', 'https://pc.rede.ts.net:65536', 'https://a@pc.rede.ts.net',
    'https://bücher.rede.ts.net', 'https://xn--bcher-kva.rede.ts.net', 'https://pc.xn--bcher-kva.ts.net',
    'https://pc.rede.ts.net.', 'https://-a.t.ts.net', 'https://pc.t.ts.net.evil', origin + '/', origin + '?', origin + '#', origin + '\n']) {
    assert.equal(validOrigin(bad), false);
    assert.deepEqual(preferences({ origin: bad, enabled: true }), { enabled: false, origin: '' });
  }
  assert.ok(validOrigin('https://pc.rede.ts.net'));
  assert.deepEqual(preferences({ origin, enabled: true }), { enabled: false, origin });
});

test('celular: somente UI principal desbloqueada, conteúdo exato e nova conferência após diálogo', async t => {
  const id = 'Ab_023456789', approval = { id, fingerprint: 'ABCD-1234-5678-ABCD', approve: true };
  for (const [name, value] of [['status'], ['serve-check'], ['start'], ['stop'], ['pair-open'], ['pair-approve', approval],
    ['revoke', id], ['revoke-all'], ['set-origin', origin]]) {
    const cmd = 'mobile-' + name;
    assert.equal(allowed('ui', cmd, value), true);
    for (const from of ['rail','status','lock','recovery','focus-column','game','account','live','lives','']) assert.equal(allowed(from, cmd, value), false);
    assert.equal(allowed('ui', cmd, value, true), false);
    assert.equal(allowed('ui', cmd, { ...approval, secret: true }), false);
  }
  assert.equal(allowed('ui','mobile-pair-approve', { ...approval, approve: 1 }), false);
  assert.equal(allowed('ui','mobile-unlock'), false);
  const block = main.slice(main.indexOf('if (!win || !uiView || event.sender'), main.indexOf("if (command === 'setup-open'"));
  assert.match(block, /senderFrame !== uiView.webContents.mainFrame[\s\S]*senderFrame.url !== pathToFileURL\(uiPath\).href[\s\S]*allowed\('ui', command, value, gate.locked\)[\s\S]*mobile.command[\s\S]*if \(!trusted\(\)\)/);
  const f = fixture(t);
  const starting = f.run('start');
  f.trusted = false;
  await assert.rejects(starting);
  await assert.rejects(f.run('status'));
  assert.equal(f.servers.length, 0);
});

test('celular: sem beta instalada, pacote, senha, desbloqueio ou origem não instancia servidor', async t => {
  for (const opts of [{ version: '1.3.0' }, { packaged: false }, { gate: { locked: true } },
    { gate: { locked: false, state: () => ({ enabled: false }) } }, { config: { mobileAccess: preferences() } }]) {
    const f = fixture(t, opts);
    await assert.rejects(f.run('start'));
    assert.equal(f.dialogs.length + f.servers.length, 0);
  }
});

test('celular: sem opt-in ou cancelado não liga; confirmação anterior ao bloqueio não sobrevive', async t => {
  const f = fixture(t);
  f.config.updateChannel = 'stable';
  assert.equal((await f.run('status')).enabled, false);
  f.yes = false;
  await assert.rejects(f.run('start'));
  f.yes = true;
  const pending = f.run('start');
  f.gate.locked = true;
  f.epoch++;
  f.controller.stop();
  f.gate.locked = false;
  await assert.rejects(pending);
  assert.equal(f.dialogs.length, 2);
  assert.equal(f.servers.length, 0);
});

function post(port, route, body) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/api/v1/' + route, method: 'POST',
      headers: { Host: new URL(origin).host, Origin: origin, 'Content-Type': 'application/json' },
      agent: false }, res => {
      let data = '';
      res.on('data', part => { data += part; });
      res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(data) }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end(JSON.stringify(body));
  });
}

async function pair(f) {
  const { port } = await f.run('start');
  const keys = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const publicKey = keys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url');
  const { pair: ticket } = await f.run('pair-open');
  assert.match(ticket.code, /^\d{8}$/);
  assert.ok(ticket.expiresIn > 0 && ticket.expiresIn <= 90);
  assert.deepEqual(f.controller.summary(), { available: true, enabled: true });
  const { status, data: { deviceId } } = await post(port, 'pair', { code: ticket.code, publicKey });
  assert.equal(status, 202);
  const { pair: pending } = await f.run('status');
  assert.equal(pending.code, undefined);
  const { id, fingerprint } = pending;
  const approve = { id, fingerprint, approve: true };
  async function proofOp(op) {
    const { data: { nonce } } = await post(port, 'challenge', { deviceId, op });
    const bytes = Buffer.from(['pokeidle-mobile-v1', origin, deviceId, op, nonce].join('\n'));
    const signature = crypto.sign('sha256', bytes, { key: keys.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
    return { deviceId, nonce, signature };
  }
  const proof = () => proofOp('snapshot');
  return { port, approve, proof, proofOp, secrets: [deviceId, ticket.code, publicKey, fingerprint] };
}

test('celular: confirmação nativa no código e aprovação; negação e troca de impressão', async t => {
  const f = fixture(t);
  await f.run('start');
  f.yes = false;
  await assert.rejects(f.run('pair-open'));
  assert.equal((await f.run('status')).pair, null);
  await f.run('stop');
  f.yes = true;
  const { approve } = await pair(f);
  await assert.rejects(f.run('pair-approve', { ...approve, fingerprint: '0000-0000-0000-0000' }));
  f.yes = false;
  await assert.rejects(f.run('pair-approve', approve));
  assert.ok(f.dialogs.at(-1)[1].includes(approve.fingerprint));
  const status = await f.run('pair-approve', { ...approve, approve: false });
  assert.deepEqual(status.devices, []);
  assert.equal(status.pair, null);
});

test('celular: ponta a ponta assinada, status mínimo, auditoria e eventos sem conteúdo livre', async t => {
  const f = fixture(t);
  const { controller, config } = f;
  const event = { account: 0, type: 'shiny', text: 'CANARIO' };
  controller.forward({ ...event, at: Date.now() });
  const { port, approve, proof, secrets } = await pair(f);
  const status = await f.run('pair-approve', approve);
  assert.equal(f.dialogs.length, 3);
  assert.deepEqual(Object.keys(status.devices[0]), ['id','issuedAt','lastUsedAt','expiresAt']);
  assert.deepEqual(Object.keys(status), ['available','enabled','origin','port','devices','pair','actions']);
  const at = Date.now();
  controller.forward({ ...event, at: 0 });
  controller.forward({ ...event, at });
  controller.forward({ ...event, at, type: 'kick' });
  config.privateAlerts = true;
  controller.forward({ ...event, at });
  config.privateAlerts = false;
  const result = await post(port, 'snapshot', await proof());
  assert.equal(result.status, 200);
  assert.deepEqual(result.data.events, [{ at, id: null, type: null }, { at, id: 1, type: 'shiny' }]);
  assert.ok(f.logs.some(([source]) => source === 'celular'));
  for (const secret of [...secrets, 'CANARIO']) assert.ok(!JSON.stringify([result, status, f.logs]).includes(secret));
  const stale = await proof();
  await f.run('revoke', approve.id);
  assert.equal((await post(port, 'snapshot', stale)).status, 401);
});

for (const reason of ['bloqueio', 'senha', 'remoção', 'origem', 'desativação', 'backup', 'saída']) {
  test('celular: ' + reason + ' fecha a porta, zera autorizações e eventos', async t => {
    const f = fixture(t);
    const { port, approve } = await pair(f);
    await f.run('pair-approve', approve);
    const s = f.servers[0];
    if (reason === 'bloqueio') {
      f.gate.locked = true;
      f.epoch++;
      f.controller.stop();
      f.gate.locked = false;
    } else if (reason === 'senha' || reason === 'remoção') {
      const start = main.indexOf("if (['password-save','password-remove','password-now']");
      const block = main.slice(start, main.indexOf('\n      }', start) + 8);
      let updates = 0;
      vm.runInNewContext('(function(){' + block + '})()', { gate: { ...f.gate, update() { updates++; } },
        mobile: f.controller, allowed, command: reason === 'senha' ? 'password-save' : 'password-remove',
        value: reason === 'remoção' ? { current: 'a' } : { current:'a', password:'b', confirmation:'b', minutes:5 },
        appLog: { info() {} }, publish() {} });
      assert.equal(updates, 1);
    } else if (reason === 'origem') await f.run('set-origin', 'https://pc.nova.ts.net');
    else if (reason === 'backup') {
      const start = main.indexOf("if (command === 'backup-apply')");
      const block = main.slice(start, main.indexOf('await restartForBackup()', start));
      let applied = false;
      vm.runInNewContext('(function(){' + block + '})()', { command: 'backup-apply', config: f.config,
        mobile: f.controller, publish() {}, backup: { apply() {
          assert.equal(f.controller.summary().enabled, false);
          applied = true;
        } } });
      assert.ok(applied);
    } else if (reason === 'saída') {
      const app = new (require('node:events').EventEmitter)();
      vm.runInNewContext(main.match(/^app.on\('before-quit', mobile.stop\);$/m)[0], { app, mobile: f.controller });
      app.emit('before-quit');
    } else await f.run('stop');
    assert.equal((await f.run('status')).enabled, false);
    assert.deepEqual(s.auth.list(), []);
    assert.equal(s.auth.openPair(), null);
    assert.equal(s.snapshot(), null);
    await assert.rejects(post(port, 'challenge', {}));
  });
}

test('celular: revogar todos cancela também o pareamento; confirmação em voo não atravessa lock→unlock', async t => {
  const f = fixture(t);
  const { approve } = await pair(f);
  await f.run('pair-approve', approve);
  await f.run('pair-open');
  const result = await f.run('revoke-all');
  assert.equal(result.pair, null);
  assert.deepEqual(result.devices, []);
  const pending = f.run('pair-open');
  f.epoch++;
  await assert.rejects(pending);
  assert.equal((await f.run('status')).enabled, false);
});

test('celular: eventos do Windows bloqueiam o aplicativo com serviço ativo e cancelam confirmações', () => {
  const powerMonitor = new (require('node:events').EventEmitter)();
  const start = main.indexOf("for (const event of ['suspend', 'lock-screen'])");
  const config = { mobileAccess: { enabled: true } };
  let locks = 0, stops = 0;
  vm.runInNewContext(main.slice(start, main.indexOf('    const configured', start)), {
    require: () => ({ powerMonitor }), closing: false, config, gate: { lock: () => true },
    enterLock: () => locks++, mobile: { stop: () => stops++ }
  });
  for (const enabled of [true, false]) {
    config.mobileAccess.enabled = enabled;
    powerMonitor.emit('suspend');
    powerMonitor.emit('lock-screen');
  }
  assert.equal(locks, 2);
  assert.equal(stops, 2);
});

test('celular: lock→unlock interrompe resposta assinada da sessão anterior', async t => {
  const entered = Promise.withResolvers(), release = Promise.withResolvers();
  const f = fixture(t, { makeServer(deps) {
    return createMobileServer({ ...deps, snapshot: async () => {
      const dto = deps.snapshot();
      entered.resolve();
      await release.promise;
      return dto;
    } });
  } });
  const { port, approve, proof } = await pair(f);
  await f.run('pair-approve', approve);
  const interrupted = assert.rejects(post(port, 'snapshot', await proof()));
  await entered.promise;
  f.gate.locked = true;
  f.controller.stop();
  f.epoch++;
  f.gate.locked = false;
  await f.run('start');
  release.resolve();
  await interrupted;
  assert.deepEqual((await f.run('status')).devices, []);
});

test('Serve: só leitura na beta com senha, porta vem da sessão e sugestão nunca é aplicada', async t => {
  const calls = [];
  const suggestedOrigin = 'https://pc.rede.ts.net';
  const inspectServe = context => { calls.push(context); return { suggestedOrigin }; };
  for (const opts of [{ packaged: false }, { version: '1.3.0' }, { gate: { locked: false, state: () => ({ enabled: false }) } }]) {
    await assert.rejects(fixture(t, { ...opts, inspectServe }).run('serve-check'));
  }
  const f = fixture(t, { inspectServe, save: () => assert.fail() });
  for (const cmd of ['serve-start', 'serve-stop']) assert.equal(allowed('ui', 'mobile-' + cmd), false);
  await assert.rejects(f.run('serve-check', { port: 123 }));
  assert.equal(calls.length, 0);
  assert.deepEqual(await f.run('serve-check'), { suggestedOrigin });
  assert.equal(f.config.mobileAccess.origin, origin);
  assert.equal(f.dialogs.length + f.servers.length, 0);
  const { port } = await f.run('start');
  await f.run('serve-check');
  assert.deepEqual(calls, [{ origin, port: null }, { origin, port }]);
  assert.equal((await f.run('status')).enabled, true);
});

test('Serve: sem consultas simultâneas ou resposta tardia após bloqueio, parada ou troca de frame', async t => {
  for (const invalidate of [f => f.epoch++, f => f.controller.stop(), f => f.trusted = false]) {
    let finish;
    const f = fixture(t, { inspectServe: () => new Promise(resolve => { finish = resolve; }) });
    const pending = f.run('serve-check');
    await assert.rejects(f.run('serve-check'), /andamento/);
    invalidate(f);
    finish({});
    await assert.rejects(pending, /cancelada/);
  }
});

test('celular: bloco IPC real não despacha conta, live, iframe, URL diferente ou payload inválido', async () => {
  const uiPath = require.resolve('../src/index.html');
  const { pathToFileURL } = require('node:url');
  const frame = { url: pathToFileURL(uiPath).href };
  const ui = { mainFrame: frame, isDestroyed: () => false };
  const block = main.slice(main.indexOf('if (!win || !uiView || event.sender'), main.indexOf("if (command === 'setup-open'"));
  let calls = 0;
  const send = vm.runInNewContext('(async (event, command, value) => {' + block + '})', {
    win: {}, uiView: { webContents: ui }, uiPath, pathToFileURL, closing: false, gate: { locked: false },
    allowed, ensureActive() {}, publish() {}, mobile: { command() { calls++; return 'ok'; } }
  });
  const event = { sender: ui, senderFrame: frame };
  for (const url of ['https://game.invalid', 'https://live.invalid']) {
    const senderFrame = { url };
    await assert.rejects(send({ sender: { mainFrame: senderFrame }, senderFrame }, 'mobile-status'));
  }
  await assert.rejects(send({ ...event, senderFrame: { ...frame } }, 'mobile-status'));
  frame.url += '?not-ui';
  await assert.rejects(send(event, 'mobile-status'));
  frame.url = pathToFileURL(uiPath).href;
  for (const bad of [null, {}, [], { approve: 'true' }])
    await assert.rejects(send(event, 'mobile-pair-approve', bad));
  assert.equal(calls, 0);
  assert.equal(await send(event, 'mobile-status'), 'ok');
  assert.equal(calls, 1);
  assert.doesNotMatch(fs.readFileSync(require.resolve('../src/preload'), 'utf8'), /mobile/i);
});

test('celular: desligar e religar ou reconstruir o controlador exige novo par', async t => {
  const f = fixture(t);
  const { approve, proof } = await pair(f);
  await f.run('pair-approve', approve);
  const previous = await proof();
  const saved = JSON.parse(JSON.stringify(f.config));
  await f.run('stop');
  for (const instance of [f, fixture(t, { config: saved })]) {
    assert.equal((await instance.run('status')).enabled, false);
    const { port, devices, pair: pending } = await instance.run('start');
    assert.deepEqual(devices, []);
    assert.equal(pending, null);
    assert.equal((await post(port, 'snapshot', previous)).status, 401);
    await instance.run('stop');
  }
});

test('celular: frames e alertas reais não projetam texto no detalhe, auditoria, relatório ou backup', async t => {
  const game = require('../src/game-watch').createGameState({});
  const disk = [];
  const appLog = require('../src/app-log').createAppLog({ dir: 'mock',
    fs: { appendFileSync: (_, line) => disk.push(line) } });
  const f = fixture(t, { appLog, sources: { gameStates: new Map([[0, game]]), viewState: () => 'current' } });
  const { port, approve, proof } = await pair(f);
  await f.run('pair-approve', approve);
  const monitor = require('../src/monitor').createMonitor({
    options: () => ({ alerts: false }), changed() {},
    forward: (item, at) => f.controller.forward({ ...item, at })
  });
  const nick = 'TreinadorCanario';
  const chat = 'EncontroNoCentro https://url-canario.invalid/x?token=ChaveFicticia';
  game.socketOpened();
  game.onFrame(JSON.stringify({ t: 'welcome', estado: { nick, huntSlug: 'rota-1', activeId: 55,
    pokemons: [{ id: 55, speciesId: 25, nick, nome: nick, slot: 1, level: 10 }] } }));
  game.setProbe({ inGame: true, nick, session: { abates: 5, ms: 60000 } });
  game.onFrame(JSON.stringify({ t: 'chat', nick, texto: chat }));
  const [capture] = game.onFrame(JSON.stringify({ t: 'batalha', ev: [
    { k: 'capturado', pokemon: { shiny: true, nome: nick, level: 10 } }
  ] }));
  assert.ok(capture.text.includes(nick));
  monitor.alert(0, capture.type, capture.text + ' ' + chat);
  assert.ok(monitor.state().recent[0].text.includes(chat));
  const { status, data } = await post(port, 'snapshot', await proof());
  assert.equal(status, 200);
  assert.equal(data.accounts[0].detail.team[0].species, 'Pikachu');
  assert.deepEqual(data.events.map(e => e.type), ['shiny']);
  await f.run('stop');
  const log = appLog.read();
  const report = require('../src/problem-report').buildProblemReport({ log, accountCount: 1, accounts: [{ nick }] });
  const backup = require('../src/backup').exportOf(f.config);
  assert.match(report, /Primeiro acesso/);
  assert.match(disk.join(''), /Acessos no período/);
  assert.equal(backup.preferencias.accountCount, 1);
  for (const output of [data, disk, log, report, backup])
    assert.doesNotMatch(JSON.stringify(output), /TreinadorCanario|EncontroNoCentro|url-canario|ChaveFicticia|meu-pc/);
});

test('celular: conta e live sem preload ou integração Node', () => {
  const live = fs.readFileSync(require.resolve('../src/lives-view'), 'utf8');
  for (const block of [main.slice(main.indexOf('function createAccount(i)'), main.indexOf('const account = { view, status:')),
    live.slice(live.indexOf('const popup = new BrowserWindow'), live.indexOf('const wc = popup.webContents'))]) {
    assert.match(block, /webPreferences:/);
    assert.match(block, /nodeIntegration: false/);
    assert.match(block, /contextIsolation: true/);
    assert.match(block, /sandbox: true/);
    assert.doesNotMatch(block, /preload/);
  }
});

test('ações: desligadas por padrão; opt-in próprio pede confirmação no PC, salva e desfaz se falhar', async t => {
  const saves = [];
  let fail = false;
  const f = fixture(t, { save() { saves.push(1); if (fail) throw new Error('disco cheio'); } });
  const { validCommand } = require('../src/mobile-policy');
  assert.equal(validCommand('mobile-actions-opt-in', true), true);
  assert.equal(validCommand('mobile-actions-opt-in', false), true);
  for (const bad of [undefined, null, 'true', 1, {}]) assert.equal(validCommand('mobile-actions-opt-in', bad), false);
  assert.equal(allowed('ui', 'mobile-actions-opt-in', true), true);
  assert.equal(allowed('game', 'mobile-actions-opt-in', true), false);
  assert.equal((await f.run('status')).actions, false);
  // Cancelar o diálogo não liga nem salva.
  f.yes = false;
  await assert.rejects(f.run('actions-opt-in', true));
  assert.equal(f.config.mobileActionsEnabled, undefined);
  assert.equal(saves.length, 0);
  // Confirmar no PC liga e grava; perguntar de novo com o mesmo valor não repete.
  f.yes = true;
  const on = await f.run('actions-opt-in', true);
  assert.equal(on.actions, true);
  assert.equal(f.config.mobileActionsEnabled, true);
  assert.equal(saves.length, 1);
  assert.equal((await f.run('actions-opt-in', true)).actions, true);
  assert.equal(saves.length, 1);
  // Falha de disco desfaz a escolha em memória.
  await f.run('actions-opt-in', false);
  assert.equal(f.config.mobileActionsEnabled, false);
  fail = true;
  await assert.rejects(f.run('actions-opt-in', true));
  assert.equal(f.config.mobileActionsEnabled, false);
  // Desligar não pede diálogo e grava.
  fail = false;
  const before = f.dialogs.length;
  assert.equal((await f.run('actions-opt-in', false)).actions, false);
  assert.equal(f.dialogs.length, before);
});

test('ações: pelo servidor do controlador, opt-in desligado recusa; ligado executa após o PC confirmar', async t => {
  const applied = [], asked = [];
  const f = fixture(t, {
    actionCheck: (action, account) => { asked.push([action, account]); return action === 'hunt.pause' && account === 0; },
    actionApply: (action, account) => { applied.push([action, account]); return true; }
  });
  f.yes = true;
  const { port, proofOp, approve } = await pair(f);
  await f.run('pair-approve', approve);
  const { intentOp, confirmOp } = require('../src/mobile-actions');
  const sendAction = async () => {
    const signed = await proofOp(intentOp('hunt.pause', 0));
    return post(port, 'action', { ...signed, action: 'hunt.pause', account: '0' });
  };
  const off = await sendAction();
  assert.equal(off.status, 403);
  assert.deepEqual([asked, applied, f.config.mobileActionsEnabled], [[], [], undefined]);
  // Liga o opt-in com confirmação nativa no PC.
  await f.run('actions-opt-in', true);
  const created = await sendAction();
  assert.equal(created.status, 202);
  const ticket = created.data;
  await new Promise(resolve => setImmediate(resolve));
  const signedConfirm = await proofOp(confirmOp(ticket.id));
  const result = await post(port, 'action/confirm', { ...signedConfirm, id: ticket.id });
  assert.equal(result.status, 200);
  assert.deepEqual(result.data, { state: 'done', action: 'hunt.pause', account: 0 });
  assert.deepEqual(applied, [['hunt.pause', 0]]);
});

test('ações: consentimento de ligar e aprovar descreve ações quando o opt-in está ligado', async t => {
  for (const actionsOn of [false, true]) {
    const f = fixture(t);
    f.config.mobileActionsEnabled = actionsOn;
    const { approve } = await pair(f);
    await f.run('pair-approve', approve);
    assert.equal(f.dialogs[0][0], 'Ligar o acesso pelo celular?');
    assert.equal(f.dialogs.at(-1)[0], 'Autorizar este celular?');
    for (const text of [f.dialogs[0][1], f.dialogs.at(-1)[1]]) {
      if (actionsOn) {
        assert.match(text, /pedir ações permitidas/);
        assert.match(text, /confirmação aqui no PC/);
        assert.doesNotMatch(text, /só poderá consultar|somente leitura|de leitura/);
      } else {
        assert.match(text, /só poderá consultar as contas/);
        assert.match(text, /ações pelo celular estão desligadas/);
      }
    }
  }
});

test('ações: parada com diálogo em voo cancela e audita uma vez; nova sessão espera o diálogo sair e ignora resposta tardia', async t => {
  const resolvers = [], applied = [];
  let f;
  f = fixture(t, {
    actionCheck: () => true,
    actionApply: (action, account) => { applied.push([action, account]); return true; },
    confirm: (message, detail) => {
      f.dialogs.push([message, detail]);
      if (message === 'Permitir ação pelo celular?') return new Promise(resolve => resolvers.push(resolve));
      return true;
    }
  });
  const { intentOp } = require('../src/mobile-actions');
  const actionDialogs = () => f.dialogs.filter(([message]) => message === 'Permitir ação pelo celular?').length;
  await f.run('actions-opt-in', true);
  const first = await pair(f);
  await f.run('pair-approve', first.approve);
  const signed = await first.proofOp(intentOp('alerts.mute', 0));
  const created = await post(first.port, 'action', { ...signed, action: 'alerts.mute', account: '0' });
  assert.equal(created.status, 202);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(resolvers.length, 1);
  assert.equal(actionDialogs(), 1);
  await f.run('stop');
  const cancelled = JSON.stringify(f.logs);
  assert.match(cancelled, /Ação cancelada · aparelho 1: Silenciar avisos da conta 1/);
  assert.equal((cancelled.match(/Ação cancelada/g) || []).length, 1);
  // Nova sessão: enquanto o diálogo antigo não sai, novo pedido é recusado sem abrir outro.
  const second = await pair(f);
  await f.run('pair-approve', second.approve);
  const blockedSign = await second.proofOp(intentOp('alerts.mute', 0));
  const blocked = await post(second.port, 'action', { ...blockedSign, action: 'alerts.mute', account: '0' });
  assert.equal(blocked.status, 409);
  assert.equal(actionDialogs(), 1);
  assert.deepEqual(applied, []);
  // Resposta tardia do diálogo antigo é ignorada e libera o slot.
  resolvers[0](true);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(applied, []);
  const allowedSign = await second.proofOp(intentOp('alerts.mute', 0));
  const opened = await post(second.port, 'action', { ...allowedSign, action: 'alerts.mute', account: '0' });
  assert.equal(opened.status, 202);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(resolvers.length, 2);
  assert.equal(actionDialogs(), 2);
  resolvers[1](false);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(applied, []);
});

test('ações: desligar o opt-in com pedido aberto registra a invalidação uma vez e não aplica', async t => {
  const resolvers = [], applied = [];
  let f;
  f = fixture(t, {
    actionCheck: () => true,
    actionApply: (action, account) => { applied.push([action, account]); return true; },
    confirm: (message, detail) => {
      f.dialogs.push([message, detail]);
      if (message === 'Permitir ação pelo celular?') return new Promise(resolve => resolvers.push(resolve));
      return true;
    }
  });
  const { intentOp } = require('../src/mobile-actions');
  await f.run('actions-opt-in', true);
  const { port, approve, proofOp } = await pair(f);
  await f.run('pair-approve', approve);
  const signed = await proofOp(intentOp('alerts.mute', 0));
  const created = await post(port, 'action', { ...signed, action: 'alerts.mute', account: '0' });
  assert.equal(created.status, 202);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(resolvers.length, 1);
  const status = await f.run('actions-opt-in', false);
  assert.equal(status.actions, false);
  const log = JSON.stringify(f.logs);
  assert.match(log, /Ação recusada: opção desligada · aparelho 1: Silenciar avisos da conta 1/);
  assert.equal((log.match(/Ação recusada: opção desligada/g) || []).length, 1);
  assert.equal((log.match(/Ação cancelada/g) || []).length, 0);
  // Resposta tardia do diálogo não aplica; opt-in desligado recusa novo pedido sem novo diálogo.
  resolvers[0](true);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(applied, []);
  const otherSign = await proofOp(intentOp('alerts.mute', 0));
  const refused = await post(port, 'action', { ...otherSign, action: 'alerts.mute', account: '0' });
  assert.equal(refused.status, 403);
  assert.equal(f.dialogs.filter(([message]) => message === 'Permitir ação pelo celular?').length, 1);
  assert.deepEqual(applied, []);
});

test('ações: revogar o aparelho pelo controlador cancela o pendente antes de auditar a revogação', async t => {
  const resolvers = [], applied = [];
  let f;
  f = fixture(t, {
    actionCheck: () => true,
    actionApply: (action, account) => { applied.push([action, account]); return true; },
    confirm: (message, detail) => {
      f.dialogs.push([message, detail]);
      if (message === 'Permitir ação pelo celular?') return new Promise(resolve => resolvers.push(resolve));
      return true;
    }
  });
  const { intentOp } = require('../src/mobile-actions');
  await f.run('actions-opt-in', true);
  const { port, approve, proofOp } = await pair(f);
  await f.run('pair-approve', approve);
  const signed = await proofOp(intentOp('alerts.mute', 0));
  const created = await post(port, 'action', { ...signed, action: 'alerts.mute', account: '0' });
  assert.equal(created.status, 202);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(resolvers.length, 1);
  await f.run('revoke', approve.id);
  const log = JSON.stringify(f.logs);
  const asked = log.indexOf('Ação pedida');
  const cancelled = log.indexOf('Ação cancelada');
  const revoked = log.indexOf('Autorização revogada');
  assert.ok(asked >= 0 && cancelled > asked && revoked > cancelled, log);
  assert.equal((log.match(/Ação cancelada/g) || []).length, 1);
  // A resposta tardia do diálogo não aplica; novo pedido do aparelho revogado é recusado.
  resolvers[0](true);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(applied, []);
  const again = await proofOp(intentOp('alerts.mute', 0));
  const refused = await post(port, 'action', { ...again, action: 'alerts.mute', account: '0' });
  assert.equal(refused.status, 401);
  assert.equal(f.dialogs.filter(([message]) => message === 'Permitir ação pelo celular?').length, 1);
  assert.deepEqual(applied, []);
});
