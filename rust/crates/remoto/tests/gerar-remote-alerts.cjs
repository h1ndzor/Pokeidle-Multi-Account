// Gera tests/fixtures/remote_alerts.json rodando o JS original. Entradas sintéticas: nenhum
// webhook, token ou chat é real (números e textos inventados); nada sai para a rede (fetch falso).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const ra = require('../../../../src/remote-alerts');

const W = 'https://discord.com/api/webhooks/123456/AbC_d-9';
const T = '12345:' + 'aB_-'.repeat(5);
const N = 'https://ntfy.sh/topico-teste';

// ---- funções puras ----
const discord = [W, 'https://ptb.discord.com/api/webhooks/1/x', 'https://canary.discordapp.com/api/webhooks/9/y-', 'https://discordapp.com/api/webhooks/1/_',
  'https://Discord.com/api/webhooks/1/x', 'HTTPS://discord.com/api/webhooks/1/x', 'http://discord.com/api/webhooks/1/x', 'https://discord.com/api/webhooks/1/',
  'https://discord.com/api/webhooks//x', 'https://discord.com/api/webhooks/a1/x', 'https://discord.com/api/webhooks/1/x\n', 'https://discord.com/api/webhooks/1/x/y',
  'https://discord.com/api/webhooks/1/x?wait=1', 'https://discord.com.evil.test/api/webhooks/1/x', 'https://evil.test/discord.com/api/webhooks/1/x',
  'https://ptb.canary.discord.com/api/webhooks/1/x', 'https://discord.com/api/webhooks/١/x', 'https://discord.com/api/webhooks/1/á', 'https://discord.co/api/webhooks/1/x',
  ' https://discord.com/api/webhooks/1/x', 'https://discord.com/api/webhooks/1/x ', 'https://discord.com/api/webhooks/1/x#a', 'https://discordxapp.com/api/webhooks/1/x'];
const telegram = [T, '1234:' + 'a'.repeat(20), '12345:' + 'a'.repeat(19), '12345:' + 'a'.repeat(200), '123456789:' + 'Z'.repeat(35), '12345' + 'a'.repeat(20),
  '12345::' + 'a'.repeat(20), 'a2345:' + 'a'.repeat(20), '12345:' + 'a'.repeat(19) + '.', '12345:' + 'a'.repeat(20) + '\n', '١٢٣٤٥:' + 'a'.repeat(20),
  '12345:' + 'á'.repeat(20), ' 12345:' + 'a'.repeat(20), '12345:' + 'a'.repeat(10) + ':' + 'a'.repeat(10)];
const hosts = ['ntfy.sh', 'NTFY.SH', 'Ntfy.Sh', 'a..b', '.ntfy.sh', 'ntfy.sh.', '.', '-', 'a-.b', '-a.b', 'ab--cd.test', 'xn--nxasmq6b.test', 'xn--a.test', 'XN--A.test',
  'xn--', 'a.xn--zz', '192.168.0.10', '10.0.0.1', '0.0.0.0', '255.255.255.255', '256.0.0.1', '01.2.3.4', '1.2.3.04', '0x7f.0.0.1', '127.1', '1.2.3.4.5', '1.2.3.4.',
  'a.1', 'a.0x', 'a.0x1g', 'a.0X1F', '1a', 'example.123', '0', '09', '4294967295', '4294967296', '0x', 'localhost', 'a'.repeat(63) + '.test', 'a'.repeat(64) + '.test',
  ('abcdefghi.').repeat(26) + 'test', 'host-1.example', 'a_b.test', 'a.b-'];
const ports = [null, '443', '0443', '8080', '0', '00', '1', '65535', '65536', '000000000000000000080', '99999999999999999999', ''];
const ntfy = [N];
for (const h of hosts) for (const p of ports) ntfy.push('https://' + h + (p === null ? '' : ':' + p) + '/t');
ntfy.push('https://ntfy.sh/' + 'a'.repeat(64), 'https://ntfy.sh/' + 'a'.repeat(65), 'https://ntfy.sh/', 'https://ntfy.sh/a/b', 'https://ntfy.sh/a?x', 'http://ntfy.sh/a',
  'https://ntfy.sh/á', 'https://ntfy.sh/a\n', 'https://ntfy.sh/a ', 'https://user@ntfy.sh/t', 'HTTPS://ntfy.sh/T_1-x', 'hTtPs://ntfy.sh/t', 'https://ntfy.sh//t',
  'https://ntfy.sh', 'https:/ntfy.sh/t', 'https://ntfy.sh:8080:1/t', 'https://ntfy.sh/a#b', 'https://ntfy.sh/a%41');
const secrets = [...new Set([...discord, ...telegram, ...ntfy])];
const channels = ['discord', 'telegram', 'ntfy', 'off', 'Discord', null, 5];

const validSecret = [];
for (const channel of channels) for (const secret of secrets) validSecret.push({ channel, secret, valid: ra.validSecret(channel, secret) });
for (const secret of [undefined, null, 12345, ['x'], {}]) for (const channel of ['discord', 'telegram', 'ntfy']) validSecret.push({ channel, ...(secret === undefined ? {} : { secret }), valid: ra.validSecret(channel, secret) });
validSecret.push({ secret: N, valid: ra.validSecret(undefined, N) });

const chats = ['-1001234567890', '123', '12', '-12', '-123', '@abcd', '@abc', '@ab_cd', '@abcd ', 'abcd', '', '@ábcd', '--123', '+123', '1'.repeat(400), '@' + 'x'.repeat(300),
  '123\n', '١٢٣', '@abc-d', ' 123', 123, null, true, ['123']];
const validChat = chats.map(chat => ({ chat, valid: ra.validChat(chat) }));
validChat.push({ valid: ra.validChat(undefined) });

// ready e buildRequest: o `ready` do JS não é exportado; ele aparece em `configured()`.
const settingsList = [
  { channel: 'discord', secret: W }, { channel: 'telegram', secret: T, chat: '-100123' }, { channel: 'telegram', secret: T }, { channel: 'telegram', secret: T, chat: 12345 },
  { channel: 'ntfy', secret: N }, { channel: 'ntfy', secret: 'https://NTFY.Example:8443/Topico_X' }, { channel: 'ntfy', secret: 'https://10.0.0.2:0443/t' },
  { channel: 'off', secret: W }, { channel: 'discord', secret: T }, { secret: W }, {}, { channel: 'ntfy', secret: 'https://ntfy.sh:00080/t' }, null, 0, 'discord', [],
  { channel: 'telegram', secret: T, chat: '@canal_x' }, { channel: 'telegram', secret: T, chat: '@ab' }];
const ready = settingsList.map(s => ({ settings: s, ready: ra.createRemoteAlerts({ settings: () => s, fetch: () => { throw new Error('rede'); } }).configured() }));

const emoji = '😀';
const titles = ['Aviso', '', 'Título com acento: ação', 'x'.repeat(130), emoji.repeat(70), 'a' + emoji.repeat(60), '"aspas" \\ barra \n linha \t tab \u0001 \u007f \u2028 \u2029'];
const bodies = ['Conta 1 caiu', '', 'b'.repeat(2000), emoji.repeat(1000), 'c' + emoji.repeat(1000), 'z'.repeat(1890) + emoji.repeat(10), 'ok\u0000fim', '</script><b>x</b>'];
const builds = [];
for (const s of settingsList.filter((s, i) => ready[i].ready)) for (const title of titles) for (const body of bodies) {
  const r = ra.buildRequest(s, title, body);
  builds.push({ settings: s, title, body, url: r.url, method: r.init.method, headers: r.init.headers, request: r.init.body });
}

// ---- fila: roteiro com fetch, espera e consentimento falsos ----
function settle() { return new Promise(resolve => setImmediate(resolve)); }
async function runQueue(script) {
  const log = [];
  let settings = null, settingsThrow = false, permit = {}, nowValue = 1000, nowThrow = false;
  const fetches = [], waits = [];
  const remote = ra.createRemoteAlerts({
    settings: () => { if (settingsThrow) throw new Error('ajustes'); return settings === null ? null : JSON.parse(JSON.stringify(settings)); },
    fetch: (url, init) => new Promise((resolve, reject) => {
      log.push(['fetch', url, init.method, init.body ?? null]);
      const f = { resolve, reject, done: false };
      fetches.push(f);
      init.signal.addEventListener('abort', () => { if (!f.done) { f.done = true; reject(Object.assign(new Error('abortado'), { name: 'AbortError' })); } });
    }),
    now: () => { if (nowThrow) throw new Error('relógio'); return nowValue; },
    wait: ms => new Promise((resolve, reject) => { log.push(['wait', ms]); waits.push({ resolve, reject }); }),
    changed: () => { log.push(['changed']); },
    permitido: ({ type, account }) => {
      const key = String(account);
      const v = Object.hasOwn(permit, key) ? permit[key] : true;
      if (v === 'throw') throw new Error('permissão');
      return v === 'undef' ? undefined : v;
    }
  });
  const confirmar = ficha => ok => log.push(['confirm', ficha, ok]);
  for (const step of script) {
    switch (step.op) {
      case 'settings': settings = step.value; settingsThrow = false; break;
      case 'settingsThrow': settingsThrow = true; break;
      case 'permit': permit = step.value; break;
      case 'now': nowValue = step.value; nowThrow = false; break;
      case 'nowThrow': nowThrow = true; break;
      case 'forward': {
        const a = { ...step.aviso };
        if (a.confirmar !== undefined) a.confirmar = confirmar(a.confirmar);
        log.push(['ret', remote.forward(a)]);
        break;
      }
      case 'settle': {
        const f = fetches.find(x => !x.done);
        if (!f) throw new Error('roteiro sem envio pendente: ' + JSON.stringify(step) + ' ' + JSON.stringify(log));
        f.done = true;
        if (step.result === 'abort') f.reject(Object.assign(new Error('abortado'), { name: 'AbortError' }));
        else if (step.result === 'neterr') f.reject(new TypeError('fetch failed'));
        else f.resolve({ ok: step.result >= 200 && step.result <= 299, status: step.result });
        break;
      }
      case 'gap': { const w = waits.shift(); if (!w) throw new Error('roteiro sem espera pendente: ' + JSON.stringify(script) + '\n' + JSON.stringify(log)); if (step.fail) w.reject(new Error('timer')); else w.resolve(); break; }
      case 'pause': remote.pause(); break;
      case 'discard': remote.discardRevoked(); break;
      case 'summary': remote.summary(step.body).then(r => log.push(['done', r.ok, r.text])); break;
      case 'test': remote.test().then(r => log.push(['done', r.ok, r.text])); break;
      case 'configured': { let v; try { v = remote.configured(); } catch { v = 'throw'; } log.push(['ret', v]); break; }
      default: throw new Error('passo ' + step.op);
    }
    for (let i = 0; i < 5; i++) await settle();
    const st = remote.status();
    log.push(['status', st.at, st.ok, st.text]);
  }
  remote.pause();
  for (let i = 0; i < 5; i++) await settle();
  return log;
}

const D = { channel: 'discord', secret: W, types: { quedas: true, shiny: true, drop: false, undefined: true } };
const fw = (aviso) => ({ op: 'forward', aviso });
const q = (type, text, extra = {}) => fw({ type, text, title: 'Título', account: 0, ...extra });
const scripts = [
  // envio simples, sucesso e recusa
  [{ op: 'settings', value: D }, q('quedas', 'a', { confirmar: 1 }), { op: 'settle', result: 204 }],
  [{ op: 'settings', value: D }, q('quedas', 'a', { confirmar: 1 }), { op: 'settle', result: 429 }],
  [{ op: 'settings', value: D }, q('quedas', 'a', { confirmar: 1 }), { op: 'settle', result: 'neterr' }],
  [{ op: 'settings', value: D }, q('quedas', 'a', { confirmar: 1 }), { op: 'settle', result: 'abort' }],
  // recusas na hora
  [{ op: 'settings', value: D }, q('drop', 'a', { confirmar: 1 }), q('lenta', 'a', { confirmar: 2 }), q('quedas', '', { confirmar: 3 }), q('quedas', undefined, { confirmar: 4 }),
    fw({ type: 'quedas', text: 'x', account: 0 })],
  [{ op: 'settings', value: null }, q('quedas', 'a', { confirmar: 1 }), { op: 'settingsThrow' }, q('quedas', 'a', { confirmar: 2 }), { op: 'configured' }],
  [{ op: 'settings', value: { ...D, channel: 'off' } }, q('quedas', 'a', { confirmar: 1 }), { op: 'configured' }],
  // tipo ausente: o JS procura a chave "undefined"
  [{ op: 'settings', value: D }, fw({ text: 'sem tipo', confirmar: 1 }), { op: 'settle', result: 200 }],
  [{ op: 'settings', value: { ...D, types: { quedas: true } } }, fw({ text: 'sem tipo', confirmar: 1 })],
  // título padrão e corpo longo
  [{ op: 'settings', value: D }, fw({ type: 'quedas', text: 'x'.repeat(3000), title: '', confirmar: 1 }), { op: 'settle', result: 200 }],
  // consentimento: false, lança, undefined (deixa passar), 0 (deixa passar)
  [{ op: 'settings', value: D }, { op: 'permit', value: { 0: false } }, q('quedas', 'a', { confirmar: 1 }), { op: 'permit', value: { 0: 'throw' } }, q('quedas', 'a', { confirmar: 2 }),
    { op: 'permit', value: { 0: 'undef' } }, q('quedas', 'a', { confirmar: 3 }), { op: 'permit', value: { 0: 0 } }, q('quedas', 'b', { confirmar: 4 }),
    { op: 'settle', result: 200 }, { op: 'gap' }, { op: 'settle', result: 200 }],
  // fila: segundo aviso espera o intervalo; revalida no despacho
  [{ op: 'settings', value: D }, q('quedas', '1', { confirmar: 1 }), q('quedas', '2', { confirmar: 2 }), q('shiny', '3', { confirmar: 3 }), { op: 'settle', result: 200 },
    { op: 'settings', value: { ...D, types: { quedas: true, shiny: false } } }, { op: 'gap' }, { op: 'settle', result: 200 }, { op: 'gap' }],
  // destino trocado no meio: não envia para o novo
  [{ op: 'settings', value: D }, q('quedas', '1', { confirmar: 1 }), q('quedas', '2', { confirmar: 2 }),
    { op: 'settings', value: { ...D, secret: 'https://discord.com/api/webhooks/999/Outro' } }, { op: 'settle', result: 200 }, { op: 'gap' }],
  [{ op: 'settings', value: { ...D, destination: 'd1' } }, q('quedas', '1', { confirmar: 1 }), q('quedas', '2', { confirmar: 2 }), q('quedas', '3', { confirmar: 3 }),
    { op: 'settings', value: { ...D, destination: 'd2' } }, { op: 'settle', result: 200 }, { op: 'gap' },
    { op: 'settings', value: { ...D, destination: 'd1' } }, q('quedas', '4', { confirmar: 4 }), q('quedas', '5', { confirmar: 5 }), { op: 'settle', result: 200 },
    { op: 'gap', fail: true }, { op: 'settle', result: 200 }],
  [{ op: 'settings', value: { channel: 'telegram', secret: T, chat: '-100123', types: { quedas: true } } }, q('quedas', '1', { confirmar: 1 }), q('quedas', '2', { confirmar: 2 }),
    { op: 'settings', value: { channel: 'telegram', secret: T, chat: '-100999', types: { quedas: true } } }, { op: 'settle', result: 200 }, { op: 'gap' }],
  [{ op: 'settings', value: { ...D, destination: 7 } }, q('quedas', '1', { confirmar: 1 }), q('quedas', '2', { confirmar: 2 }), { op: 'settle', result: 200 }, { op: 'gap' }, { op: 'settle', result: 200 }],
  // consentimento revogado depois de entrar na fila
  [{ op: 'settings', value: D }, q('quedas', '1', { confirmar: 1 }), q('quedas', '2', { confirmar: 2, account: 1 }), q('quedas', '3', { confirmar: 3, account: 2 }),
    { op: 'permit', value: { 1: false } }, { op: 'settle', result: 200 }, { op: 'gap' }, { op: 'settle', result: 200 }],
  // fila cheia: o mais velho sai confirmando false
  [{ op: 'settings', value: D }, ...Array.from({ length: 23 }, (_, i) => q('quedas', 'n' + i, { confirmar: i + 1 })), { op: 'pause' }],
  // pausa com envio em curso e itens na fila
  [{ op: 'settings', value: D }, q('quedas', '1', { confirmar: 1 }), q('quedas', '2', { confirmar: 2 }), q('quedas', '3'), { op: 'pause' }, q('quedas', '4', { confirmar: 4 }),
    { op: 'settle', result: 200 }],
  // pausa durante o intervalo
  [{ op: 'settings', value: D }, q('quedas', '1', { confirmar: 1 }), q('quedas', '2', { confirmar: 2 }), { op: 'settle', result: 200 }, { op: 'pause' }, { op: 'gap' },
    q('quedas', '5', { confirmar: 5 }), { op: 'settle', result: 500 }],
  // discardRevoked
  [{ op: 'settings', value: D }, q('quedas', '1', { confirmar: 1 }), q('quedas', '2', { confirmar: 2, account: 1 }), q('shiny', '3', { confirmar: 3 }), q('quedas', '4', { confirmar: 4, account: 2 }),
    fw({ text: '5', confirmar: 5 }), { op: 'permit', value: { 1: 'throw', 2: false } }, { op: 'settings', value: { ...D, types: { quedas: true, shiny: false, undefined: false } } },
    { op: 'discard' }, { op: 'settle', result: 200 }, { op: 'gap' }, { op: 'settle', result: 200 }],
  [{ op: 'settings', value: D }, q('quedas', '1', { confirmar: 1 }), q('quedas', '2', { confirmar: 2 }), { op: 'settings', value: null }, { op: 'discard' }, { op: 'settle', result: 200 }],
  [{ op: 'settings', value: D }, q('quedas', '1', { confirmar: 1 }), q('quedas', '2', { confirmar: 2 }), { op: 'settingsThrow' }, { op: 'discard' }, { op: 'settle', result: 200 }],
  [{ op: 'settings', value: D }, fw({ text: '1', confirmar: 1 }), fw({ text: '2', confirmar: 2 }), { op: 'settings', value: null }, { op: 'discard' }, { op: 'settle', result: 200 }],
  [{ op: 'settings', value: D }, fw({ text: '1', confirmar: 1 }), fw({ text: '2', confirmar: 2 }), { op: 'settings', value: 0 }, { op: 'discard' }, { op: 'settle', result: 200 }],
  // resumo e teste fora da fila, relógio que lança
  [{ op: 'settings', value: D }, { op: 'summary', body: 'Resumo 😀' }, { op: 'nowThrow' }, { op: 'settle', result: 200 }, { op: 'now', value: 5000 }, { op: 'test' }, { op: 'settle', result: 403 }],
  [{ op: 'settings', value: null }, { op: 'summary', body: 'x' }, { op: 'test' }],
  [{ op: 'settings', value: { channel: 'ntfy', secret: 'https://NTFY.Example:8443/Topico_X', types: { quedas: true } } }, { op: 'test' }, q('quedas', 'n', { confirmar: 1 }),
    { op: 'pause' }],
  [{ op: 'settings', value: { channel: 'telegram', secret: T, chat: '@canal_x', types: { quedas: true } } }, q('quedas', 'oi', { confirmar: 1 }), { op: 'summary', body: 'r' },
    q('quedas', 'dois', { confirmar: 2 }), { op: 'settle', result: 200 }, { op: 'settle', result: 'neterr' }, { op: 'gap' }, { op: 'settle', result: 'abort' }],
  // canal sai do ar entre a entrada e o despacho
  [{ op: 'settings', value: D }, q('quedas', '1', { confirmar: 1 }), q('quedas', '2', { confirmar: 2 }), { op: 'settings', value: { ...D, channel: 'off' } },
    { op: 'settle', result: 200 }, { op: 'gap' }]
];

// ---- discoverChat ----
async function discover(settings, response) {
  const remote = ra.createRemoteAlerts({
    settings: () => settings,
    fetch: async (url, init) => {
      if (response.kind === 'abort') throw Object.assign(new Error('a'), { name: 'AbortError' });
      if (response.kind === 'neterr') throw new TypeError('fetch failed');
      return new Response(Buffer.from(response.body, 'base64'), { status: response.status });
    }
  });
  // Texto em unidades UTF-16: o nome pode terminar em metade de par, que o JSON do Rust não lê.
  const units = t => Array.from({ length: t.length }, (_, i) => t.charCodeAt(i));
  try { const r = await remote.discoverChat(); return { ok: { id: units(r.id), name: units(r.name) } }; }
  catch (e) { return { error: e.message, syntax: e instanceof SyntaxError }; }
}
const TG = { channel: 'telegram', secret: T, chat: '' };
const b64 = s => Buffer.from(s).toString('base64');
const upd = (...items) => b64(JSON.stringify({ ok: true, result: items }));
const bodies64 = [
  upd({ message: { chat: { id: -1001234567890, title: 'Grupo de teste' } } }),
  upd({ message: { chat: { id: 123456789, first_name: 'Ana', last_name: 'Teste' } } }, { edited_message: { chat: { id: '@canal_x', username: 'canal_x' } } }),
  upd({ channel_post: { chat: { id: 77, first_name: 'Só' } } }), upd({ my_chat_member: { chat: { id: 78, last_name: 'Sobrenome' } } }),
  upd({ message: null, edited_message: { chat: { id: 1, title: 'e' } } }), upd({ message: false, edited_message: { chat: { id: 1, title: 'e' } } }),
  upd({ message: { chat: { id: 1.5, title: 0 } } }), upd({ message: { chat: { id: 1e21, title: '', first_name: '', username: 'u' } } }),
  upd({ message: { chat: { id: true } } }), upd({ message: { chat: null } }), upd(), b64('{"ok":true}'), b64('{"result":{}}'), b64('[]'), b64('null'),
  upd({ message: { chat: { id: 5, title: ['a', ['b', null], 3] } } }), upd({ message: { chat: { id: 5, title: { x: 1 } } } }), upd({ message: { chat: { id: 5, title: true } } }),
  upd({ message: { chat: { id: 5, title: '😀'.repeat(30) } } }), upd({ message: { chat: { id: 5, title: 'a' + '😀'.repeat(30) } } }),
  upd({ message: { chat: { id: 5, first_name: [], last_name: 'x' } } }), upd({ message: { chat: { id: 5, first_name: [] } } }),
  b64('{"result":[{"message":{"chat":{"id":1e400,"title":"inf"}}}]}'), b64('{"result":[{"message":{"chat":{"id":2,"title":"\\ud83d"}}}]}'),
  b64('{"result":[{"message":{"chat":{"id":3,"title":"t"}}}],"x":' + '['.repeat(5000) + ']'.repeat(5000) + '}'),
  b64('{"result":[{"message":{"chat":{"id":4,"title":"a"},"chat":{"id":5,"title":"b"}}}]}'),
  b64('\ufeff{"result":[{"message":{"chat":{"id":6,"title":"bom"}}}]}'), Buffer.from([0x7b, 0x22, 0x72, 0xff, 0x22, 0x3a, 0x31, 0x7d]).toString('base64'),
  b64('{"result":[{"message":{"chat":{"id":7,"title":"\u00ff"}}}]}'), b64('não é json'), b64(''), b64('{"result":[1,"x",null,[],{"message":{"chat":{"id":8}}}]}'),
  b64('{"result":[{"message":{"chat":{"id":9,"title":"x"}}}]} '), b64('{"result":[{"message":{"chat":{"id":-0}}}]}'),
  b64('{"result":[{"message":{"chat":{"id":123456789012345678901234567890}}}]}'), b64('{"result":[{"message":{"chat":{"id":0.000001}}}]}'),
  b64('{"result":[{"message":{"chat":{"id":1e-7}}}]}'), b64('{"result":[{"message":{"chat":["id"]}}]}')
];
const responses = [{ kind: 'abort' }, { kind: 'neterr' }, { status: 401, body: b64('{}') }, { status: 404, body: '' }, { status: 500, body: '' }, { status: 302, body: '' },
  ...bodies64.map(body => ({ status: 200, body }))];
const discoverSettings = [TG, { channel: 'discord', secret: W }, { channel: 'telegram', secret: 'x' }, { channel: 'telegram' }];

(async () => {
  const queue = [];
  for (const script of scripts) queue.push({ script, log: await runQueue(script) });
  const discovery = [];
  for (const settings of discoverSettings) for (const response of (settings === TG ? responses : [responses[6]]))
    discovery.push({ settings, response, result: await discover(settings, response) });
  const out = { validSecret, validChat, ready, builds, queue, discovery };
  fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
  fs.writeFileSync(path.join(__dirname, 'fixtures', 'remote_alerts.json'), JSON.stringify(out) + '\n');
  console.log(validSecret.length + ' segredos, ' + validChat.length + ' chats, ' + builds.length + ' pedidos, ' + queue.length + ' roteiros, ' + discovery.length + ' leituras');
})();
