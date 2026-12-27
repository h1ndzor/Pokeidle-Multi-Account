// Regras do backup das configurações: o que sai, o que volta e como entra nas preferências, sem Electron e sem disco.
const test = require('node:test');
const assert = require('node:assert/strict');
const { exportOf, parseBackup, mergeInto, gameURL } = require('../src/backup');

const UUID = '3f2b8a1c-4d5e-4f6a-9b7c-1d2e3f4a5b6c';
const TOKEN = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const CIPHER = 'enc:QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo=';
// O que nunca vai para o backup: segredos, dados da máquina, datas de voto e o que o app não conhece.
const OUTSIDE = ['remote', 'kick', 'twitch', 'window', 'reportBounds', 'votedAt', 'futureOption'];
// Automação retirada: não sai, não volta e não sobrevive a uma importação.
const GONE = ['autoRecover', 'sniper', 'hunt', 'memory', 'torreSwap', 'passeAuto', 'torreAuto'];
const LIST = ['appearance', 'rail', 'focusColumn', 'viewMode', 'accountCount', 'alerts', 'notify', 'names', 'colors', 'zoom', 'muted', 'browsers',
  'lightMode', 'lightPinned', 'economy', 'trayMode', 'startWithWindows', 'objectives', 'order', 'torreDia', 'passeRemind', 'url',
  'enabled', 'zoomFull', 'keepAwake', 'accountAlerts', 'quietHours', 'privateAlerts', 'miniReport'];
const task = { id: UUID, text: 'Pegar o Passe', period: 'diaria', doneAt: 0 };
const options = { version: '1.0.0-beta.4', now: Date.parse('2026-12-10T12:00:00Z') };

// Preferências no formato do src/main.js, com um pouco de tudo: o que pode sair e o que nunca pode sair.
const saved = () => ({
  appearance: { palette: 'brasa', density: 'compact', text: 'large', motion: 'off' }, rail: { collapsed: true }, focusColumn: { collapsed: false },
  twitch: { enabled: true, channel: 'canal-da-twitch', consent: 'aceito' }, objectives: { tasks: [task] },
  accountCount: 3, viewMode: 'colunas', alerts: false, autoRecover: true, names: ['Principal', 'Farm', 'Conta 3', 'Conta 4'],
  colors: ['#6ee7b7', '#60a5fa', '#fbbf24', '#c084fc'], economy: true, trayMode: true, startWithWindows: true, lightMode: true, lightPinned: [true, false, false, false],
  enabled: [true, true, true, false], url: 'https://pokeidle.io', zoom: [1, 1.25, 1, 1], zoomFull: [1.5, 1, 1, 1], muted: [false, true, false, false],
  browsers: ['default', 'edge', 'default', 'internal'],
  keepAwake: true, sniper: { enabled: [true, true, false, true], autoUpdate: true }, hunt: { enabled: [false, false, false, false], autoUpdate: false },
  notify: { quedas: true, lenta: true, shiny: false, p5: true, drop: true, sniper: true, reminders: true, lives: false, kick: true, objetivos: true },
  memory: { enabled: false, limitMb: 800, hours: 4 }, votedAt: [1796000000000, 0, 0, 0],
  window: { bounds: { x: 12, y: 34, width: 1400, height: 900 }, maximized: false }, reportBounds: { x: 1, y: 2, width: 300, height: 200 },
  torreSwap: { enabled: [false, false, true, false] }, passeAuto: [true, false, false, false],
  torreAuto: { enabled: [false, true, false, false], alvo: [10, 10, 5, 10], done: ['', '2026-12-10', '', ''], hour: ['18:00', '18:30', '18:00', '18:00'],
    remind: [true, true, true, true], remindHour: ['19:30', '19:30', '19:30', '19:30'] },
  passeRemind: [true, false, true, true], accountAlerts: { windows: [true, true, true, true], remote: [true, false, true, true] }, order: [2, 0, 1, 3],
  quietHours: { enabled: true, start: '22:00', end: '06:00' }, privateAlerts: true, miniReport: true,
  kick: { enabled: true, account: 3, autoSwitch: true, autoReload: true, dailyReward: true, token: TOKEN },
  remote: { channel: 'discord', secret: CIPHER, chat: 'chat-secreto-98765', types: { quedas: true, lenta: true } },
  futureOption: { qualquer: 'coisa' }
});

// Texto de um arquivo de backup; extra troca os campos do envelope.
const file = (preferencias, extra = {}) => JSON.stringify({ app: 'pokeidle-multi', formato: 1, versao: '1.0.0-beta.4', criadoEm: '2026-12-10T12:00:00.000Z', preferencias, ...extra });

test('exportOf grava identificação, versão, data e só as chaves da lista, sem nada do que fica de fora', () => {
  const out = exportOf(saved(), options);
  assert.deepEqual(Object.keys(out), ['app', 'formato', 'versao', 'criadoEm', 'preferencias']);
  assert.deepEqual([out.app, out.formato, out.versao, out.criadoEm], ['pokeidle-multi', 1, '1.0.0-beta.4', '2026-12-10T12:00:00.000Z']);
  assert.deepEqual(Object.keys(out.preferencias).sort(), LIST.slice().sort(), 'toda a lista e só a lista');
  assert.equal(out.descartadas, 0, 'preferências normais passam inteiras pela rede de segurança');
  const text = JSON.stringify(out);
  // As opções de conta entram inteiras: contas ligadas, zoom ampliado, manter acordado e avisos por conta.
  assert.deepEqual([out.preferencias.enabled, out.preferencias.zoomFull, out.preferencias.keepAwake, out.preferencias.accountAlerts],
    [[true, true, true, false], [1.5, 1, 1, 1], true, { windows: [true, true, true, true], remote: [true, false, true, true] }]);
  assert.deepEqual(Object.keys(out.preferencias.torreDia).sort(), ['done', 'remind', 'remindHour'], 'da Torre vai só o lembrete');
  assert.equal(Object.hasOwn(out.preferencias.notify, 'sniper'), false);
  // A janela do "Não incomodar" e o modo privacidade também vão: só horários e marcas de ligado, sem segredo.
  assert.deepEqual([out.preferencias.quietHours, out.preferencias.privateAlerts, out.preferencias.miniReport], [{ enabled: true, start: '22:00', end: '06:00' }, true, true]);
  for (const leak of [CIPHER, TOKEN, 'canal-da-twitch', 'chat-secreto-98765', 'reportBounds', 'votedAt', 'futureOption', '"bounds"', '"autoUpdate"', '"futureOption"']) {
    assert.ok(!text.includes(leak), leak);
  }
});

test('exportOf deixa de fora o que parece segredo ou valor cifrado e conta os descartados', () => {
  const out = exportOf({
    names: ['Conta 1', 'meu.token=abc123', CIPHER, 'nome@mail.com'], url: 'https://pokeidle.io/?token=abc', remote: { secret: 'texto-livre-que-nao-sai' },
    objectives: { tasks: [task, { ...task, id: 'b', text: 'senha: 123456' }] }
  }, options);
  assert.deepEqual(out.preferencias, { names: ['Conta 1', null, null, null], objectives: { tasks: [task, null] } });
  assert.equal(out.descartadas, 5, 'três nomes, o endereço e o objetivo com cara de senha');
  assert.ok(!JSON.stringify(out).includes('texto-livre'));
});

test('exportOf tira função, valor fora do JSON, chave perigosa e estrutura profunda demais', () => {
  const out = exportOf({
    alerts: () => true, names: [() => 1, 'Conta 2', undefined, 10n], kick: 7, order: [[[[[[[1]]]]]]],
    notify: JSON.parse('{"__proto__":{"poluido":1},"quedas":true}')
  }, options);
  assert.deepEqual(out.preferencias, { names: [null, 'Conta 2', null, null], notify: { quedas: true } });
  assert.equal(out.descartadas, 7, 'alerts, três nomes, kick, a chave __proto__ e a ordem funda');
  assert.equal(Object.getPrototypeOf(out.preferencias.notify), Object.prototype);
  assert.equal({}.poluido, undefined);
});

test('exportOf nunca lança com objeto hostil: nada sai dessa parte e ela é contada', () => {
  const hostile = new Proxy({ names: ['A', 'B', 'C', 'D'], alerts: true }, { get(target, key) { if (key === 'names') throw new Error('hostil'); return target[key]; } });
  const out = exportOf(hostile, options);
  assert.deepEqual(out.preferencias, {}); assert.equal(out.descartadas, 1);
});

test('exportOf não altera as preferências nem divide listas com elas, e aceita entrada e opções ausentes', () => {
  const before = saved(), out = exportOf(before, options);
  out.preferencias.names[0] = 'Mudou'; out.preferencias.objectives.tasks.length = 0;
  assert.deepEqual(before, saved());
  for (const value of [null, undefined, 'lixo', 7, [], () => 1]) assert.deepEqual(exportOf(value).preferencias, {}, String(value));
  const broken = exportOf(before, { now: () => { throw new Error('relógio'); } });
  assert.deepEqual([exportOf(before).versao, exportOf(before, { now: NaN }).criadoEm, broken.criadoEm, exportOf(before, null).app], ['', 'data-inválida', 'data-inválida', 'pokeidle-multi']);
});

test('o que o exportOf grava, o parseBackup lê de volta inteiro; a conta dos descartados fica fora do arquivo', () => {
  const out = exportOf(saved(), options), text = JSON.stringify(out, null, 2);
  const back = parseBackup(text);
  assert.deepEqual([back.ok, back.descartadas, back.erro], [true, 0, '']);
  assert.deepEqual(back.preferencias, out.preferencias);
  assert.ok(!text.includes('descartadas'));
});

test('parseBackup aceita a marca de UTF-8 (BOM) no começo do arquivo', () => {
  assert.deepEqual(parseBackup('\uFEFF' + file({ names: ['A', 'B', 'C', 'D'], alerts: false })),
    { ok: true, preferencias: { names: ['A', 'B', 'C', 'D'], alerts: false }, descartadas: 0, erro: '' });
});

test('parseBackup recusa arquivo grande demais, contando bytes e não letras', () => {
  for (const text of [file({ names: ['x'.repeat(300 * 1024), '', '', ''] }), file({ names: ['é'.repeat(140 * 1024), '', '', ''] })]) assert.match(parseBackup(text).erro, /grande demais/);
  assert.equal(parseBackup(file({ names: ['x'.repeat(200 * 1024), '', '', ''] })).ok, true);
});

test('parseBackup recusa o que não é texto, está vazio ou não é JSON', () => {
  for (const value of [null, undefined, 123, {}, Buffer.from('{}'), Symbol('x'), '', '   \n', '{', 'backup', 'null', '123', '[1, 2]', '"texto"']) {
    const back = parseBackup(value);
    assert.equal(back.ok, false, String(value));
    assert.deepEqual([back.preferencias, back.descartadas], [{}, 0]);
    assert.ok(back.erro.length > 10, 'mensagem de erro em português');
  }
});

test('parseBackup recusa arquivo de outro app, de outro formato e sem a lista de preferências', () => {
  assert.match(parseBackup(file({}, { app: 'outro-app' })).erro, /não é um backup do PokeIdle Multi/);
  assert.match(parseBackup(JSON.stringify({ nome: 'Yuri' })).erro, /não é um backup do PokeIdle Multi/);
  for (const formato of [2, 0, '1', null]) assert.match(parseBackup(file({}, { formato })).erro, /formato que esta versão do app não conhece/);
  assert.ok(!parseBackup(file({}, { formato: 'segredo-que-nao-pode-aparecer' })).erro.includes('segredo'), 'a mensagem não repete o conteúdo do arquivo');
  for (const value of [[], 'texto', 7, null]) assert.match(parseBackup(file(value)).erro, /lista de preferências/);
  assert.match(parseBackup('{"app":"pokeidle-multi","formato":1}').erro, /lista de preferências/);
});

test('parseBackup recusa __proto__, constructor e prototype em qualquer nível, sem poluir nada', () => {
  const head = '{"app":"pokeidle-multi","formato":1,"preferencias":';
  const cases = [
    [head + '{"__proto__":{"poluido":true},"alerts":false}}', '__proto__'],
    [head + '{"memory":{"constructor":{"prototipo":1},"enabled":true}}}', 'constructor'],
    [head + '{"torreAuto":{"hour":[{"prototype":1},"18:00","18:00","18:00"]}}}', 'prototype'],
    [head + '{"objectives":{"tasks":[{"id":"a","text":"Oi","period":"diaria","doneAt":0,"constructor":1}]}}}', 'constructor']
  ];
  for (const [text, key] of cases) {
    const back = parseBackup(text);
    assert.equal(back.ok, false, key);
    assert.ok(back.erro.includes('chave proibida "' + key + '"'), back.erro);
    assert.deepEqual([back.preferencias, back.descartadas], [{}, 0]);
  }
  assert.equal(Object.prototype.poluido, undefined); assert.equal({}.poluido, undefined);
});

test('parseBackup descarta e conta as chaves de fora da lista, inclusive as de segredo', () => {
  const outside = { twitch: { enabled: true }, kick: { token: TOKEN }, remote: { secret: CIPHER }, window: null, reportBounds: null, votedAt: [1, 0, 0, 0],
    sniper: { enabled: [true, true, true, true], autoUpdate: true }, hunt: { enabled: [true, true, true, true], autoUpdate: true }, futureOption: 1 };
  assert.deepEqual(Object.keys(outside).sort(), [...OUTSIDE, 'hunt', 'sniper'].slice().sort());
  const back = parseBackup(file({ ...outside, names: ['Novo 1', 'Novo 2', 'Novo 3', 'Novo 4'], alerts: false }));
  assert.deepEqual(back, { ok: true, preferencias: { names: ['Novo 1', 'Novo 2', 'Novo 3', 'Novo 4'], alerts: false }, descartadas: 9, erro: '' });
  const text = JSON.stringify(back);
  assert.ok(!text.includes(TOKEN) && !text.includes(CIPHER));
});

test('gameURL só aceita https, sem credenciais, na porta padrão e no servidor do jogo ou num subdomínio dele', () => {
  const refused = ['http://pokeidle.io', 'https://pokeidle.io.evil.com', 'https://evil-pokeidle.io', 'https://pokeidleio', 'https://evil.com/.pokeidle.io',
    'https://evil.com\\.pokeidle.io', 'https://user:senha@pokeidle.io/', 'https://user@sub.pokeidle.io/', 'https://:senha@pokeidle.io/', 'https://sub.pokeidle.io@evil.com/',
    'https://pokeidle.io:8443/', 'https://pokeidle.io./', 'https:///caminho', 'pokeidle.io', '//pokeidle.io', '', 'https://pokeidle.io eu', 7, null, undefined, {}, () => 'https://pokeidle.io'];
  for (const url of refused) assert.equal(gameURL(url), false, String(url));
  const kept = ['https://pokeidle.io', 'https://pokeidle.io/', 'https://pokeidle.io:443/', 'https://POKEIDLE.IO/', 'https://beta.pokeidle.io/', 'https://a.b.pokeidle.io/', 'https://pokeidle.io/pt-br'];
  for (const url of kept) assert.equal(gameURL(url), true, url);
});

test('o endereço do jogo sai e volta só quando é do servidor do jogo: fora disso a chave é descartada e contada', () => {
  const refused = ['https://pokeidle.io.evil.com', 'https://evil-pokeidle.io', 'https://evil.com\\.pokeidle.io', 'http://pokeidle.io', 'https://user:senha@pokeidle.io/',
    'https://user@sub.pokeidle.io/', 'https://sub.pokeidle.io@evil.com/', 'https://pokeidle.io:8443/', 'https://pokeidle.io./',
    'https://pokeidle.io/?hunt=x', 'https://pokeidle.io/?buy=9', 7, null];
  for (const url of refused) {
    const out = exportOf({ url, alerts: false }, options), back = parseBackup(file({ url, alerts: false }));
    assert.deepEqual([out.preferencias, out.descartadas], [{ alerts: false }, 1], 'export ' + url);
    assert.deepEqual([back.ok, back.preferencias, back.descartadas, back.erro], [true, { alerts: false }, 1, ''], 'import ' + url);
    // Importar um backup desses não mexe no endereço que a pessoa já usa.
    assert.deepEqual(mergeInto({ url: 'https://pokeidle.io' }, back.preferencias), { url: 'https://pokeidle.io', alerts: false });
  }
  // A aceitação continua a mesma de antes (não amplia: http, usuário, porta e ponto final seguem recusados), mas o que
  // sai e volta do jogo fica na forma limpa https://pokeidle.io/, decidida pela função única (game-address.js).
  const kept = [['https://pokeidle.io', 'https://pokeidle.io'], ['https://pokeidle.io/', 'https://pokeidle.io/'],
    ['https://pokeidle.io:443/', 'https://pokeidle.io/'], ['https://POKEIDLE.IO/', 'https://pokeidle.io/'],
    ['https://beta.pokeidle.io/', 'https://pokeidle.io/'], ['https://pokeidle.io/pt-br', 'https://pokeidle.io/'],
    ['https://pokeidle.io/%3Fhunt%3Dx', 'https://pokeidle.io/']];
  for (const [url, clean] of kept) {
    assert.deepEqual([exportOf({ url }, options).preferencias, exportOf({ url }, options).descartadas, parseBackup(file({ url })).preferencias],
      [{ url: clean }, 0, { url: clean }], url);
  }
});

test('parseBackup aplica a mesma rede de segurança do exportOf e mantém o identificador dos objetivos', () => {
  const back = parseBackup(file({ names: ['meu.token=abc123', 'Conta 2', 'Conta 3', 'Conta 4'], url: CIPHER,
    objectives: { tasks: [task, { ...task, id: 'b', text: 'nome@mail.com' }, { ...task, id: 'enc:nao-e-id', text: 'Outro' }] } }));
  assert.deepEqual(back, { ok: true, preferencias: { names: [null, 'Conta 2', 'Conta 3', 'Conta 4'], objectives: { tasks: [task, null, null] } }, descartadas: 4, erro: '' });
});

test('parseBackup aceita até seis níveis e recusa estrutura mais funda, sem travar', () => {
  const nest = levels => '{"app":"pokeidle-multi","formato":1,"preferencias":{"names":' + '['.repeat(levels) + '1' + ']'.repeat(levels) + '}}';
  assert.equal(parseBackup(nest(6)).ok, true);
  assert.match(parseBackup(nest(7)).erro, /profunda demais/);
  assert.equal(parseBackup(nest(50000)).ok, false);
});

test('mergeInto põe as chaves importadas por cima e preserva tudo o que não está na lista, segredos incluídos', () => {
  const before = saved(), imported = parseBackup(file({ names: ['Novo 1', 'Novo 2', 'Novo 3', 'Novo 4'], accountCount: 4, economy: false,
    memory: { enabled: true, limitMb: 400, hours: 12 }, objectives: { tasks: [] } }));
  const merged = mergeInto(before, imported.preferencias);
  assert.deepEqual([merged.names, merged.accountCount, merged.economy, merged.objectives, merged.alerts, merged.order],
    [['Novo 1', 'Novo 2', 'Novo 3', 'Novo 4'], 4, false, { tasks: [] }, false, before.order]);
  for (const key of OUTSIDE) assert.deepEqual(merged[key], before[key], key);
  assert.equal(merged.remote.secret, CIPHER); assert.equal(merged.kick.token, TOKEN);
  assert.deepEqual(Object.keys(merged).filter(key => key !== 'torreDia'), Object.keys(before).filter(key => !GONE.includes(key)), 'nenhuma chave nova; a menos, só a automação retirada');
});

test('mergeInto não altera as entradas e não divide objetos com elas', () => {
  const before = saved(), imported = parseBackup(file({ names: ['Novo 1', 'Novo 2', 'Novo 3', 'Novo 4'], notify: { quedas: false } })).preferencias;
  const snapshot = structuredClone(before), copy = structuredClone(imported), merged = mergeInto(before, imported);
  merged.remote.types.lenta = false; merged.names[0] = 'Mudou'; merged.objectives.tasks.length = 0; merged.notify.quedas = true; merged.torreDia.remindHour[0] = '23:00';
  assert.deepEqual(before, snapshot); assert.deepEqual(imported, copy);
  assert.deepEqual(merged.remote.types, { ...snapshot.remote.types, lenta: false });
});

test('mergeInto ignora o que não está na lista e o que parece segredo, mesmo recebendo direto', () => {
  const before = saved();
  const merged = mergeInto(before, { remote: { channel: 'telegram', secret: 'novo' }, kick: { token: 'f'.repeat(32) }, twitch: { enabled: true }, window: null,
    url: CIPHER, names: ['token=1', 'A', 'B', 'C'], alerts: () => true });
  assert.equal(merged.remote.secret, CIPHER); assert.equal(merged.kick.token, TOKEN);
  assert.deepEqual(merged.twitch, before.twitch); assert.deepEqual(merged.window, before.window);
  assert.deepEqual([merged.url, merged.names, merged.alerts], [before.url, ['Principal', 'A', 'B', 'C'], before.alerts], 'nome barrado no backup não desloca as contas: a conta mantém o nome atual');
});

test('mergeInto sem nada para importar devolve uma cópia fiel, sem lançar nem poluir o protótipo', () => {
  const before = require('../src/automacao-retirada').semAutomacao(saved());
  for (const nothing of [null, undefined, 'lixo', 7, [], {}]) assert.deepEqual(mergeInto(before, nothing), before);
  assert.deepEqual(mergeInto(null, parseBackup(file({ alerts: false })).preferencias), { alerts: false });
  assert.deepEqual(mergeInto(undefined, undefined), {});
  const text = '{"remote":{"channel":"off","secret":"enc:1"},"__proto__":{"poluido":true}}';
  const merged = mergeInto(JSON.parse(text), new Proxy({}, { get() { throw new Error('hostil'); } }));
  assert.equal(JSON.stringify(merged), text, 'copia a chave __proto__ como dado, sem tocar no protótipo');
  assert.equal(Object.getPrototypeOf(merged), Object.prototype); assert.equal(Object.prototype.poluido, undefined);
});
test('registro de bloqueio fica fora da exportação, importação e mescla', () => {
  const injected = { passwordLock: {salt:'x',hash:'x',failures:2}, 'password-lock.json': {} };
  assert.deepEqual(exportOf(injected).preferencias,{});
  assert.deepEqual(parseBackup(file(injected)).preferencias,{});
  assert.deepEqual(mergeInto({passwordLock:'local'},injected),{passwordLock:'local'});
});

test('exporta somente a prioridade pública da Kick, nunca token, senha ou credenciais', () => {
  const data = {kick:{priorityEnabled:true, priority:['beta','alfa'], token:TOKEN, secret:CIPHER}, passwordLock:{hash:'privado'}};
  assert.deepEqual(exportOf(data).preferencias,{kick:{priorityEnabled:true,priority:['beta','alfa']}});
});

test('importa prioridade válida em ordem, sem substituir token nem opções locais', () => {
  const kick = {priorityEnabled:false,priority:['b-2','_a']};
  const parsed = parseBackup(file({kick:{...kick,token:TOKEN},passwordLock:{hash:'x'}}));
  assert.deepEqual(parsed.preferencias,{kick}); assert.equal(parsed.descartadas,2);
  assert.deepEqual(mergeInto({kick:{token:'local',enabled:true}}, parsed.preferencias),{kick:{...kick,token:'local',enabled:true}});
});

test('export e import descartam e contam cada slug inválido, repetido ou excedente e a opção inválida', () => {
  const valid = Array.from({length:10},(_,i)=>'canal'+i);
  for (const read of [v=>exportOf(v),v=>parseBackup(file(v))]) {
    const result = read({kick:{priorityEnabled:1,priority:['X','aa\n',null,'a'.repeat(26),valid[0],...valid,'extra']}});
    assert.deepEqual(result.preferencias,{kick:{priority:valid}}); assert.equal(result.descartadas,7);
    assert.equal(read({kick:{priority:'xx'}}).descartadas,1);
  }
});

test('backup aceita apenas canais conhecidos', () => {
  for (const c of ['stable','beta', 'latest', {}]) {
    const expected = typeof c === 'string' && ['stable','beta'].includes(c) ? c : undefined;
    assert.equal(mergeInto({}, {updateChannel:c}).updateChannel,expected);
    assert.equal(exportOf({updateChannel:c}, options).preferencias.updateChannel,expected);
  }
});

test('atalhos: só combinações válidas, sem ativação global nem campos extras', () => {
  const { defaults } = require('../src/shortcuts');
  const shortcuts = { ...defaults, grid: 'Ctrl+Alt+V', enabled: true };
  const pref = { ...shortcuts, enabled: false };
  const backup = exportOf({ shortcuts }, options);
  assert.deepEqual(backup.preferencias.shortcuts, pref);
  backup.preferencias.shortcuts.enabled = true;
  assert.deepEqual(parseBackup(JSON.stringify(backup)).preferencias.shortcuts, pref);
  assert.deepEqual(mergeInto({}, { shortcuts }).shortcuts, pref);
  assert.equal(mergeInto({ shortcuts }, {}).shortcuts.enabled, true);
  for (const bad of [{ ...shortcuts, token: TOKEN }, { ...shortcuts, palette: TOKEN }, { ...shortcuts, ajustes: shortcuts.grid }]) {
    assert.equal(exportOf({ shortcuts: bad }, options).preferencias.shortcuts, undefined);
    assert.equal(mergeInto({}, { shortcuts: bad }).shortcuts, undefined);
  }
});

test('Lives no app: aceite, recompensas e saldo da sessão não entram no backup', () => {
  const livesApp = { acceptedRisk:true, enabled:true, autoBau:true, mostrarPontos:true, dailyKick:true,
    lives:[{ pontos:123, bauPronto:true }] };
  const exported = exportOf({ ...saved(), livesApp }, options);
  assert.doesNotMatch(JSON.stringify(exported), /livesApp|autoBau|mostrarPontos|dailyKick|bauPronto/);
});
