'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { checkServe } = require('../src/mobile-serve');

const name = 'pc.rede.ts.net', origin = 'https://' + name;
const local = { origin, port: 52123 };
const status = { BackendState: 'Running', Self: { DNSName: 'PC.rede.ts.net.', Online: true },
  CurrentTailnet: { MagicDNSEnabled: true }, CertDomains: [name], Peer: { segredo: true } };

function probe({ state = status, routes = {}, context = local, calls = [], platform = 'win32' } = {}) {
  return checkServe(context, { platform, now: () => 123, run(file, args, options, cb) {
    calls.push({ file, args, options });
    const data = args[0] === 'status' ? state : routes;
    if (data instanceof Error) cb(data, '{}', 'segredo');
    else cb(null, typeof data === 'string' ? data : JSON.stringify(data), 'segredo');
  } });
}

test('Serve: somente consultas fixas, prazo, limite, sem shell, caminho absoluto e PowerShell em primeiro plano', async () => {
  const calls = [];
  const d = await probe({ calls, context: { ...local, path: 'evil.exe' } });
  assert.deepEqual(calls.map(c => c.args), [['status','--json'], ['serve','status','--json']]);
  for (const { file, options } of calls) {
    assert.equal(file, 'C:\\Program Files\\Tailscale\\tailscale.exe');
    assert.equal(options.shell, false);
    assert.equal(options.windowsHide, true);
    assert.equal(options.maxBuffer, 1024 * 1024);
    assert.equal(options.timeout, 5000);
  }
  assert.deepEqual(d, { installed: true, connected: true, magicDNS: true, https: true,
    funnel: false, conflict443: false, checkedAt: 123, suggestedOrigin: origin,
    command: '& "C:\\Program Files\\Tailscale\\tailscale.exe" serve --https=443 http://127.0.0.1:52123',
    instructions: d.instructions });
  assert.match(d.instructions.join(' '), /Ctrl\+C/);
  assert.doesNotMatch(JSON.stringify(d), /segredo/);
});

test('Serve: sem Windows não procura no PATH; ENOENT não tenta alternativa', async () => {
  const calls = [];
  assert.equal((await probe({ calls, platform: 'linux' })).installed, null);
  assert.equal(calls.length, 0);
  const d = await probe({ calls, state: Object.assign(Error(), { code: 'ENOENT' }) });
  assert.equal(d.installed, false);
  assert.equal(d.command, null);
  assert.equal(calls.length, 1);
});

test('Serve: desligado, offline, expirado ou sem tailnet não sugere endereço antigo', async () => {
  for (const delta of [{ BackendState: 'NeedsLogin' }, { CurrentTailnet: null },
    { Self: { DNSName: name } }, { Self: { ...status.Self, Online: false } }, { Self: { ...status.Self, Expired: true } }]) {
    const d = await probe({ state: { ...status, ...delta } });
    assert.equal(d.connected, false);
    assert.equal(d.suggestedOrigin, null);
    assert.equal(d.command, null);
  }
});

test('Serve: MagicDNS é explícito e HTTPS depende do domínio deste nó', async () => {
  for (const magic of [false, undefined]) {
    const d = await probe({ state: { ...status, CurrentTailnet: { MagicDNSEnabled: magic, MagicDNSSuffix: 'rede.ts.net' } } });
    assert.equal(d.magicDNS, magic ?? null);
    assert.equal(d.command, null);
  }
  for (const certs of [[], null, undefined, ['outra.rede.ts.net']]) {
    const d = await probe({ state: { ...status, CertDomains: certs } });
    assert.equal(d.https, certs === undefined ? null : false);
    assert.equal(d.command, null);
  }
});

test('Serve: DNS e contexto local não podem injetar argumentos ou trocar o destino', async () => {
  for (const DNSName of [name + '..', name + ':8443', name + '/x', 'a.evil.com', name + ';evil', 1]) {
    const d = await probe({ state: { ...status, Self: { DNSName, Online: true } } });
    assert.equal(d.suggestedOrigin, null);
    assert.equal(d.command, null);
  }
  for (const context of [{}, { ...local, origin: origin + ':8443' }, { ...local, origin: '' },
    ...[0, -1, null, '1;evil', 65536, 45.5].map(port => ({ origin, port }))]) {
    const d = await probe({ context });
    assert.equal(d.suggestedOrigin, origin);
    assert.equal(d.command, null);
  }
});

test('Serve: Funnel em qualquer porta, configurações temporárias, Services e colisão mesmo em outro host', async () => {
  for (const map of [{ AllowFunnel: { 'a:8443': true } }, { TCP: { 443: { HTTPS: true } } },
    { Web: { 'b:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:52123' } } } } }]) {
    for (const routes of [map, { Foreground: { abc: map } }, { Services: { 'svc:x': map } }]) {
      const d = await probe({ routes });
      assert.equal(d.funnel, !!map.AllowFunnel);
      assert.equal(d.conflict443, !map.AllowFunnel);
      assert.equal(d.command, null);
    }
  }
  assert.ok((await probe({ routes: { TCP: { 8443: { HTTPS: true } }, AllowFunnel: { 'a:8443': false } } })).command);
});

test('Serve: erro, excesso de saída, formato desconhecido e JSON inválido não liberam comando nem vazam dados', async () => {
  for (const bad of ['{', null, [], Error('segredo'), Object.assign(Error('segredo'), { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' }),
    { Unknown: {} }, { Foreground: { id: null } }, { AllowFunnel: { 'pc:443': 'true' } }, { TCP: [] }]) {
    for (const input of [{ state: bad }, { routes: bad }]) {
      const d = await probe(input);
      assert.equal(d.command, null);
      assert.ok(d.instructions.length);
      assert.doesNotMatch(JSON.stringify(d), /segredo/);
    }
  }
});

test('Serve: tipos inesperados em status e rotas não comprovam prontidão', async () => {
  for (const state of [{ ...status, Self: { ...status.Self, Expired: 0 } },
    { ...status, Self: { ...status.Self, Expired: null } },
    { ...status, CertDomains: [null, name] }]) {
    assert.equal((await probe({ state })).command, null);
  }
  for (const routes of [{ TCP: { 8443: null } }, { Web: { ':8443': {} } }, { Web: { 'pc:8443': [] } }])
    assert.equal((await probe({ routes })).command, null);
});
