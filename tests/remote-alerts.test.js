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
test('confirmar avisa o resultado: recusa na hora, fila cheia, erro e entrega', async () => {
  const settings = { channel: 'discord', secret: DISCORD, chat: '', types: { ...DEFAULT_TYPES } };
  const resultados = [];
  const ok = () => resultados.push(true);
  const falha = () => resultados.push(false);
  // Recusa na hora (tipo desligado) e canal off: confirmar(false) sincrono.
  const { remote } = setup(settings);
  assert.equal(remote.forward({ type: 'sniper', text: 'x', confirmar: falha }), false);
  assert.deepEqual(resultados, [false], 'recusa confirma false na hora');
  // Entrega confirmada e erro de envio chegam pelo mesmo confirmar.
  let falhar = false;
  const variavel = setup(settings, async () => (falhar ? { ok: false, status: 500 } : { ok: true, status: 200 }));
  assert.equal(variavel.remote.forward({ type: 'shiny', text: 'a', confirmar: ok }), true);
  assert.equal(variavel.remote.forward({ type: 'quedas', text: 'b', confirmar: falha }), true);
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(resultados, [false, true, false], 'entrega true; erro false');
  // Fila cheia (envio preso): o item mais antigo é descartado e o confirmar dele é avisado na hora.
  const trava = new Promise(() => {});
  const cheia = setup(settings, async () => trava);
  const resultados2 = [];
  const registra = id => okFlag => resultados2.push(id + (okFlag === true ? ':ok' : ':falha'));
  for (let i = 1; i <= 22; i++) cheia.remote.forward({ type: 'shiny', text: 'm' + i, confirmar: registra(i) });
  assert.deepEqual(resultados2, ['2:falha'], 'o descartado da fila cheia confirma false; os demais seguem sem resultado');
  // Pausa: tudo que estava pendente confirma false.
  cheia.remote.pause();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(resultados2.length, 21, 'descartado + 20 que estavam na fila');
  assert.ok(resultados2.slice(1).every(r => r.endsWith(':falha')), 'a pausa confirma false os pendentes');
});

test('fila revalida tipo e consentimento da conta no despacho; o que foi revogado não sai', async () => {
  let liberar; const presa = new Promise(resolve => { liberar = resolve; });
  const sent = [], resultados = [];
  const settings = { channel: 'discord', secret: DISCORD, chat: '', types: { ...DEFAULT_TYPES } };
  let contaPermitida = true;
  const remote = createRemoteAlerts({ settings: () => settings, permitido: ({ account }) => account !== 0 || contaPermitida,
    fetch: async (url, init) => { sent.push(JSON.parse(init.body).content); if (sent.length === 1) await presa; return { ok: true, status: 200 }; },
    wait: async () => {}, now: () => 1 });
  assert.equal(remote.forward({ type: 'quedas', account: 0, title: 'a', text: 'primeira', confirmar: ok => resultados.push(['1', ok]) }), true);
  assert.equal(remote.forward({ type: 'quedas', account: 0, title: 'a', text: 'segunda', confirmar: ok => resultados.push(['2', ok]) }), true);
  settings.types.quedas = false; // tipo desligado enquanto a primeira está em trânsito
  liberar();
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(sent, ['**a**\nprimeira'], 'a segunda não saiu com o tipo desligado');
  assert.deepEqual(resultados, [['1', true], ['2', false]]);
  // Consentimento da conta revogado depois de entrar na fila: a próxima pendente confirma false.
  settings.types.quedas = true; contaPermitida = false;
  resultados.length = 0;
  assert.equal(remote.forward({ type: 'quedas', account: 0, title: 'a', text: 'recusada', confirmar: ok => resultados.push(['3', ok]) }), false, 'recusa já na entrada');
  assert.deepEqual(resultados, [['3', false]]);
});

test('fila invalida pendências quando o destino muda e não manda para o canal novo', async () => {
  let liberar; const presa = new Promise(resolve => { liberar = resolve; });
  const urls = [], resultados = [];
  let atual = { channel: 'ntfy', secret: 'https://ntfy.sh/topico-a', chat: '', types: { ...DEFAULT_TYPES }, destination: 'A' };
  const remote = createRemoteAlerts({ settings: () => atual,
    fetch: async url => { urls.push(url); if (urls.length === 1) await presa; return { ok: true, status: 200 }; },
    wait: async () => {}, now: () => 1 });
  remote.forward({ type: 'shiny', title: 'a', text: 'primeira', account: 0, confirmar: ok => resultados.push(['1', ok]) });
  remote.forward({ type: 'shiny', title: 'a', text: 'segunda', account: 0, confirmar: ok => resultados.push(['2', ok]) });
  atual = { ...atual, secret: 'https://ntfy.sh/topico-b', destination: 'B' }; // destino novo
  liberar();
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(urls, ['https://ntfy.sh/'], 'só a primeira, no destino antigo');
  assert.deepEqual(resultados, [['1', true], ['2', false]], 'a pendente do destino antigo não vai para o novo');
});

test('fila não guarda segredo nos itens e confirma uma vez só', async () => {
  const settings = { channel: 'discord', secret: DISCORD, chat: '', types: { ...DEFAULT_TYPES }, destination: 'x' };
  const { remote } = setup(settings, async () => ({ ok: true, status: 200 }));
  let vezes = 0;
  remote.forward({ type: 'shiny', title: 'a', text: 'b', confirmar: () => { vezes++; } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(vezes, 1);
  remote.pause();
  assert.equal(vezes, 1, 'pausa não confirma de novo o que já terminou');
});

const flush = async () => { for (let i = 0; i < 30; i++) await new Promise(resolve => setImmediate(resolve)); };

test('ntfy com porta inválida não fica pronto, confirma false uma vez e não bloqueia a tentativa seguinte', async () => {
  assert.equal(validSecret('ntfy', 'https://teste.invalid:99999/teste'), false, 'porta fora da faixa');
  assert.equal(validSecret('ntfy', 'https://ntfy.sh:8443/topico'), true, 'porta válida continua aceita');
  const invalido = { channel: 'ntfy', secret: 'https://teste.invalid:99999/teste', chat: '', types: { ...DEFAULT_TYPES } };
  const valido = { channel: 'ntfy', secret: 'https://ntfy.sh/topico-ok', chat: '', types: { ...DEFAULT_TYPES } };
  let atual = invalido;
  const enviados = [], resultados = [];
  const remote = createRemoteAlerts({ settings: () => atual,
    fetch: async (url, init) => { enviados.push({ url, body: JSON.parse(init.body) }); return { ok: true, status: 200 }; },
    wait: async () => {}, now: () => 1 });
  assert.equal(remote.configured(), false);
  assert.equal(remote.forward({ type: 'shiny', title: 'a', text: 'inválida', confirmar: ok => resultados.push(['1', ok]) }), false);
  assert.deepEqual(resultados, [['1', false]], 'recusa na hora com resultado');
  assert.equal(enviados.length, 0);
  atual = valido;
  assert.equal(remote.forward({ type: 'shiny', title: 'a', text: 'válida', confirmar: ok => resultados.push(['2', ok]) }), true);
  await flush();
  assert.deepEqual(enviados.map(e => e.body.message), ['válida'], 'endereço corrigido volta a enviar');
  assert.deepEqual(resultados, [['1', false], ['2', true]]);
});

test('exceção ao preparar um item não deixa sem resultado nem trava a fila', async () => {
  let liberar; const presa = new Promise(resolve => { liberar = resolve; });
  let falhas = 0;
  const settings = { channel: 'discord', secret: DISCORD, chat: '', types: { ...DEFAULT_TYPES }, destination: 'x' };
  const enviados = [], resultados = [];
  const remote = createRemoteAlerts({
    settings: () => { if (falhas > 0) { falhas--; throw new Error('configuração indisponível'); } return settings; },
    fetch: async (url, init) => { enviados.push(JSON.parse(init.body).content); if (enviados.length === 1) await presa; return { ok: true, status: 200 }; },
    wait: async () => {}, now: () => 1
  });
  assert.equal(remote.forward({ type: 'shiny', title: 'a', text: 'primeira', confirmar: ok => resultados.push(['1', ok]) }), true);
  assert.equal(remote.forward({ type: 'shiny', title: 'a', text: 'preparo falha', confirmar: ok => resultados.push(['2', ok]) }), true);
  assert.equal(remote.forward({ type: 'shiny', title: 'a', text: 'depois', confirmar: ok => resultados.push(['3', ok]) }), true);
  falhas = 1;
  liberar();
  await flush();
  assert.deepEqual(enviados, ['**a**\nprimeira', '**a**\ndepois'], 'a válida depois sai');
  assert.deepEqual(resultados, [['1', true], ['2', false], ['3', true]], 'cada item com um resultado só');
  falhas = 1;
  assert.equal((await remote.test()).ok, false, 'teste isolado também não propaga exceção');
  await flush();
});

test('falha ao atualizar a tela não vira falha de envio nem trava a fila', async () => {
  const settings = { channel: 'discord', secret: DISCORD, chat: '', types: { ...DEFAULT_TYPES }, destination: 'x' };
  const enviados = [], resultados = [];
  let changes = 0;
  const remote = createRemoteAlerts({
    settings: () => settings,
    fetch: async (url, init) => { enviados.push(JSON.parse(init.body).content); return { ok: true, status: 200 }; },
    wait: async () => {}, now: () => 1,
    changed: () => { changes++; throw new Error('tela indisponível'); }
  });
  remote.forward({ type: 'shiny', title: 'a', text: 'uma', confirmar: ok => resultados.push(['1', ok]) });
  remote.forward({ type: 'shiny', title: 'a', text: 'duas', confirmar: ok => resultados.push(['2', ok]) });
  await flush();
  assert.deepEqual(enviados, ['**a**\numa', '**a**\nduas']);
  assert.deepEqual(resultados, [['1', true], ['2', true]], 'o HTTP ok continua sucesso');
  assert.deepEqual(remote.status(), { at: 1, ok: true, text: 'enviado' });
  assert.equal(changes, 2, 'a tela tentou atualizar nos dois envios');
});

test('revogar tipo e religar antes de drenar não envia o aviso antigo; preserva os outros e o já despachado', async () => {
  let liberar; const presa = new Promise(resolve => { liberar = resolve; });
  const enviados = [], resultados = [];
  const settings = { channel: 'discord', secret: DISCORD, chat: '', types: { ...DEFAULT_TYPES }, destination: 'x' };
  const remote = createRemoteAlerts({ settings: () => settings,
    fetch: async (url, init) => { enviados.push(JSON.parse(init.body).content); if (enviados.length === 1) await presa; return { ok: true, status: 200 }; },
    wait: async () => {}, now: () => 1 });
  assert.equal(remote.forward({ type: 'quedas', title: 'a', text: 'primeira', account: 0, confirmar: ok => resultados.push(['1', ok]) }), true);
  assert.equal(remote.forward({ type: 'quedas', title: 'a', text: 'revogada', account: 0, confirmar: ok => resultados.push(['2', ok]) }), true);
  assert.equal(remote.forward({ type: 'shiny', title: 'a', text: 'preservada', account: 0, confirmar: ok => resultados.push(['3', ok]) }), true);
  settings.types.quedas = false; // preferência gravada
  remote.discardRevoked(); // só a revogada sai, confirmando false na hora
  settings.types.quedas = true; // religada antes de drenar
  liberar();
  await flush();
  assert.deepEqual(enviados, ['**a**\nprimeira', '**a**\npreservada'], 'a revogada não sai mesmo com o tipo religado');
  assert.deepEqual(resultados, [['2', false], ['1', true], ['3', true]], 'a já despachada segue e termina true');
  remote.pause();
  assert.equal(resultados.filter(r => r[0] === '2').length, 1, 'confirmação única da revogada');
});

test('revogar conta remove só as pendências dela e não ressuscita ao religar', async () => {
  let liberar; const presa = new Promise(resolve => { liberar = resolve; });
  let conta0 = true;
  const enviados = [], resultados = [];
  const settings = { channel: 'discord', secret: DISCORD, chat: '', types: { ...DEFAULT_TYPES }, destination: 'x' };
  const remote = createRemoteAlerts({ settings: () => settings,
    permitido: ({ account }) => account !== 0 || conta0,
    fetch: async (url, init) => { enviados.push(JSON.parse(init.body).content); if (enviados.length === 1) await presa; return { ok: true, status: 200 }; },
    wait: async () => {}, now: () => 1 });
  assert.equal(remote.forward({ type: 'shiny', title: 'a', text: 'primeira', account: 2, confirmar: ok => resultados.push(['1', ok]) }), true);
  assert.equal(remote.forward({ type: 'shiny', title: 'a', text: 'conta revogada', account: 0, confirmar: ok => resultados.push(['2', ok]) }), true);
  assert.equal(remote.forward({ type: 'shiny', title: 'a', text: 'outra conta', account: 1, confirmar: ok => resultados.push(['3', ok]) }), true);
  conta0 = false; // preferência gravada
  remote.discardRevoked();
  conta0 = true; // religada antes de drenar
  liberar();
  await flush();
  assert.deepEqual(enviados, ['**a**\nprimeira', '**a**\noutra conta'], 'só a conta revogada sai da fila');
  assert.deepEqual(resultados, [['2', false], ['1', true], ['3', true]]);
});
