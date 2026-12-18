const test = require('node:test');
const assert = require('node:assert/strict');
const { createRemoteAlerts, validSecret, validChat, buildRequest, REMOTE_TYPES, DEFAULT_TYPES } = require('../src/remote-alerts');

const DISCORD = 'https://discord.com/api/webhooks/123456789012345678/AbC-dEf_123';
// Token de mentira, curto demais para ser de um bot de verdade (e para os detectores de segredo do GitHub).
const TOKEN = '12345:token-falso-so-para-teste';

test('confere o que a pessoa cola em cada canal', () => {
  assert.equal(validSecret('discord', DISCORD), true);
  assert.equal(validSecret('discord', 'https://evil.com/api/webhooks/1/x'), false);
  assert.equal(validSecret('telegram', TOKEN), true);
  assert.equal(validSecret('telegram', 'abc'), false);
  assert.equal(validSecret('ntfy', 'https://ntfy.sh/pokeidle-yuri-4821'), true);
  assert.equal(validSecret('ntfy', 'http://ntfy.sh/x'), false);
  assert.equal(validSecret('off', DISCORD), false);
  assert.equal(validChat('123456789'), true);
  assert.equal(validChat('-1001234567890'), true);
  assert.equal(validChat('@meucanal'), true);
  assert.equal(validChat('abc'), false);
});

test('monta a mensagem de cada serviço', () => {
  const d = buildRequest({ channel: 'discord', secret: DISCORD }, 'PokeIdle · Conta 1', '✨ Shiny!');
  assert.equal(d.url, DISCORD);
  assert.deepEqual(JSON.parse(d.init.body), { username: 'PokeIdle Multi', content: '**PokeIdle · Conta 1**\n✨ Shiny!', allowed_mentions: { parse: [] } });
  const t = buildRequest({ channel: 'telegram', secret: TOKEN, chat: '42424242' }, 'T', 'B');
  assert.equal(t.url, `https://api.telegram.org/bot${TOKEN}/sendMessage`);
  assert.deepEqual(JSON.parse(t.init.body), { chat_id: '42424242', text: 'T\nB', disable_web_page_preview: true });
  const n = buildRequest({ channel: 'ntfy', secret: 'https://ntfy.sh/pokeidle-x' }, 'T', 'B');
  assert.equal(n.url, 'https://ntfy.sh/');
  assert.deepEqual(JSON.parse(n.init.body), { topic: 'pokeidle-x', title: 'T', message: 'B' });
});

function setup(settings, responder = () => ({ ok: true, status: 200 })) {
  const sent = [], waits = [];
  let changes = 0;
  const remote = createRemoteAlerts({
    settings: () => settings,
    fetch: async (url, init) => { sent.push({ url, body: JSON.parse(init.body) }); return responder(url); },
    wait: async ms => { waits.push(ms); },
    now: () => 1000,
    changed: () => { changes++; }
  });
  return { remote, sent, waits, changes: () => changes };
}

test('manda só os tipos ligados, um de cada vez, e guarda o resultado', async () => {
  const settings = { channel: 'discord', secret: DISCORD, chat: '', types: { ...DEFAULT_TYPES } };
  const { remote, sent, waits } = setup(settings);
  assert.equal(remote.forward({ type: 'shiny', title: 'Conta 1', text: '✨ Shiny Pikachu' }), true);
  assert.equal(remote.forward({ type: 'sniper', title: 'Conta 1', text: 'compra' }), false); // desligado por padrão
  assert.equal(remote.forward({ type: 'memoria', title: 'Conta 1', text: 'x' }), false); // tipo que não vai para o celular
  assert.equal(remote.forward({ type: 'quedas', title: 'Conta 2', text: 'Na tela de login' }), true);
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(sent.map(s => s.body.content), ['**Conta 1**\n✨ Shiny Pikachu', '**Conta 2**\nNa tela de login']);
  assert.deepEqual(waits, [1500]);
  assert.deepEqual(remote.status(), { at: 1000, ok: true, text: 'enviado' });
});

test('canal desligado ou incompleto não manda nada; erros viram status', async () => {
  const off = setup({ channel: 'off', secret: DISCORD, chat: '', types: { ...DEFAULT_TYPES } });
  assert.equal(off.remote.forward({ type: 'shiny', title: 'x', text: 'y' }), false);
  const noChat = setup({ channel: 'telegram', secret: TOKEN, chat: '', types: { ...DEFAULT_TYPES } });
  assert.equal(noChat.remote.forward({ type: 'shiny', title: 'x', text: 'y' }), false);
  assert.deepEqual(await noChat.remote.test(), { ok: false, text: 'canal não configurado' });
  const refused = setup({ channel: 'telegram', secret: TOKEN, chat: '42', types: {} }, () => ({ ok: false, status: 401 }));
  assert.deepEqual(await refused.remote.test(), { ok: false, text: 'canal não configurado' }); // chat curto demais
  const bad = setup({ channel: 'telegram', secret: TOKEN, chat: '424242', types: {} }, () => ({ ok: false, status: 401 }));
  assert.deepEqual(await bad.remote.test(), { ok: false, text: 'o Telegram recusou (401)' });
  assert.equal(bad.sent[0].body.text, 'PokeIdle Multi\n✅ Teste: os avisos do app vão chegar aqui.');
  const offline = createRemoteAlerts({ settings: () => ({ channel: 'ntfy', secret: 'https://ntfy.sh/abc', types: {} }), fetch: async () => { throw new TypeError('fetch failed'); } });
  assert.deepEqual(await offline.test(), { ok: false, text: 'sem conexão' });
});

test('Telegram: acha o Id do chat na última mensagem que o bot recebeu', async () => {
  const urls = [];
  const reply = { ok: true, result: [{ update_id: 1, message: { chat: { id: 111, first_name: 'Velho' } } }, { update_id: 2, message: { chat: { id: 987654321, first_name: 'Yuri' } } }] };
  const make = (settings, answer) => createRemoteAlerts({ settings: () => settings, fetch: async url => { urls.push(url); return answer(); } });
  const alerts = make({ channel: 'telegram', secret: TOKEN, chat: '' }, () => ({ ok: true, status: 200, json: async () => reply }));
  assert.deepEqual(await alerts.discoverChat(), { id: '987654321', name: 'Yuri' });
  assert.equal(urls[0], `https://api.telegram.org/bot${TOKEN}/getUpdates?limit=100&timeout=0`);
  const empty = make({ channel: 'telegram', secret: TOKEN, chat: '' }, () => ({ ok: true, status: 200, json: async () => ({ ok: true, result: [] }) }));
  await assert.rejects(empty.discoverChat(), /mande um "oi"/);
  const refused = make({ channel: 'telegram', secret: TOKEN, chat: '' }, () => ({ ok: false, status: 401 }));
  await assert.rejects(refused.discoverChat(), /recusou o token/);
  const noToken = make({ channel: 'telegram', secret: '', chat: '' }, () => { throw new Error('não deveria chamar'); });
  await assert.rejects(noToken.discoverChat(), /token do bot/);
});

test('objetivos vencendo começam ligados no celular', () => {
  assert.equal(REMOTE_TYPES.objetivos, 'Objetivos vencendo');
  assert.equal(DEFAULT_TYPES.objetivos, true);
});
test('pausa cancela envio em andamento e descarta mensagens na fila', async () => {
  let locked = false; const signals = [];
  const remote = createRemoteAlerts({
    settings: () => ({channel:locked ? 'off' : 'discord',secret:DISCORD,types:DEFAULT_TYPES}),
    fetch: (_url,{signal}) => new Promise((_,reject) => {
      signals.push(signal); signal.addEventListener('abort', () => reject(Error('abortado')));
    })
  });
  const message = {type:'shiny',title:'conta',text:'evento'};
  remote.forward(message); remote.forward(message);
  locked = true; remote.pause();
  assert.equal(remote.forward(message),false); assert.ok(signals[0].aborted);
  locked = false; await new Promise(r=>setImmediate(r)); assert.equal(signals.length,1);
});

test('fim de live no celular começa desligado e tem filtro próprio', () => {
  const types = { ...DEFAULT_TYPES, lives: true };
  const { remote, sent } = setup({ channel: 'discord', secret: DISCORD, types });
  const event = { type: 'liveEnded', text: 'Uma live terminou na Kick.' };
  assert.equal(REMOTE_TYPES.liveEnded, 'Live oficial terminou');
  assert.equal(types.liveEnded, false);
  assert.equal(remote.forward(event), false);
  types.liveEnded = true;
  assert.equal(remote.forward(event), true);
  assert.equal(sent.length, 1);
});

test('estoque no celular exige opt-in próprio', () => {
  const types = { ...DEFAULT_TYPES };
  const { remote, sent } = setup({ channel: 'discord', secret: DISCORD, types });
  const event = { type: 'estoque', text: 'Conta 1: Estoque de bolas zerado.' };
  assert.ok(REMOTE_TYPES.estoque);
  assert.equal(types.estoque, false);
  assert.equal(remote.forward(event), false);
  types.estoque = true;
  assert.equal(remote.forward(event), true);
  assert.equal(sent.length, 1);
});
