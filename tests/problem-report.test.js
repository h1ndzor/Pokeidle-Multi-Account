// Relatório de problema: o que entra no texto, o que nunca entra (dados pessoais e segredos) e o que acontece quando algum dado falta.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { buildProblemReport, MAX_EVENTS } = require('../src/problem-report');
const { createAppLog, sanitize, localStamp } = require('../src/app-log');

const B = String.fromCharCode(92); // Barra invertida do Windows, sem confundir com o escape do JavaScript.
const win = (...parts) => parts.join(B);
const NOW = Date.parse('2026-12-12T01:59:00.123-03:00');
const PROFILE = '%USERPROFILE%';
const TITLE = 'Relatório de problema do PokeIdle Multi';
const STAMP = '2026-12-12T01:50:00.000-03:00 [erro] [conta] ';
// Conta como o processo principal a entrega: número e estado, mais o que cada teste quiser acrescentar.
const account = (number, extra = {}) => ({ number, inMode: true, on: true, pageProblem: false, game: { problem: null, slow: false, place: 'hunt' },
  readMs: 4000, rates: [120, 0], visible: true, ...extra });
const base = (extra = {}) => ({ app: { version: '1.0.0-beta.5', electron: '44.12.0' }, os: { platform: 'win32', release: '10.0.26100', arch: 'x64' },
  memory: { total: 17080737792 }, accountCount: 4, accounts: [account(1), account(2)], performance: { light: false, economy: true, view: 'foco' },
  window: { width: 1920, height: 1032, maximized: true }, log: [], now: () => NOW, ...extra });
const report = (extra = {}) => buildProblemReport(base(extra));
const lines = (extra = {}) => report(extra).split('\n');
// A linha da conta 1 com os acrescímos pedidos; part escolhe o pedaço depois do rótulo.
const state = (extra, part = 0) => lines({ accounts: [account(1, extra)] }).find(line => line.startsWith('Conta 1:')).split('; ')[part];
// Só as linhas de evento do relatório.
function events(extra = {}) {
  const all = lines(extra), start = all.findIndex(line => line.startsWith('Últimos eventos do Registro de erros'));
  assert.ok(start > 0, 'tem a seção de eventos');
  return all.slice(start + 1, all.indexOf('Fim do relatório.') - 1);
}
// Uma linha de registro depois de passar pelo relatório, sem o carimbo.
const cleaned = (line, extra = {}) => { const out = events({ log: [STAMP + line], ...extra }); assert.equal(out.length, 1); return out[0].slice(STAMP.length); };
// Disco de mentira para o registro de verdade (app-log.js).
function fakeDisk() {
  const files = new Map();
  return { mkdirSync() {}, appendFileSync: (name, text) => files.set(name, (files.get(name) ?? '') + text),
    readFileSync: name => { if (!files.has(name)) throw Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' }); return files.get(name); },
    statSync: name => ({ size: Buffer.byteLength(files.get(name) ?? '') }), renameSync() {}, rmSync() {} };
}
// O módulo com o filtro do registro substituído: é o único jeito de chegar aos caminhos de emergência.
function withFilter(filter) {
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/problem-report.js'), 'utf8'), { module,
    require: name => name === './app-log' ? { sanitize: filter, localStamp } : require('../src/' + name.slice(2)) });
  return module.exports.buildProblemReport;
}

test('o relatório traz, em português: versões, sistema, arquitetura, RAM, contas, opções de desempenho, tamanho da janela e o estado das contas', () => {
  assert.deepEqual(lines({}), [
    TITLE, 'Gerado em: ' + localStamp(NOW), '',
    'Versão do app: 1.0.0-beta.5', 'Electron: 44.12.0', 'Sistema operacional: Windows 10.0.26100', 'Arquitetura: x64', 'RAM total: 15,9 GB',
    'Contas configuradas: 4 (2 ligadas)', 'Desempenho: modo leve desligado; economia ligada; vista Foco', 'Janela: 1920 × 1032 (maximizada)', '',
    'Estado das contas',
    'Conta 1: pulso caçando; última leitura há 4 s; com métricas; visível', 'Conta 2: pulso caçando; última leitura há 4 s; com métricas; visível', '',
    'Últimos eventos do Registro de erros: nenhum evento registrado ainda.', '', 'Fim do relatório.'
  ]);
});

test('de cada conta entra só o número e o estado: nome escolhido, nick e qualquer outro campo da conta não são lidos', () => {
  const out = report({ accounts: [account(1, { name: 'Fulano da Silva', nick: 'NickDoJogo', color: '#6ee7b7', email: 'fulano@mail.com', token: 'abc123def456', password: 'senhasecreta', cookie: 'sid=xyz' })] });
  for (const secret of ['Fulano', 'Silva', 'NickDoJogo', '#6ee7b7', 'fulano', 'mail.com', 'abc123def456', 'senhasecreta', 'sid=xyz']) assert.ok(!out.includes(secret), secret + ' vazou');
  assert.ok(out.includes('Conta 1: pulso caçando; última leitura há 4 s; com métricas; visível'), 'o estado da conta aparece do mesmo jeito');
});

test('preferência com segredo não entra, nem quando vem junto nos dados: o relatório só lê os campos do diagnóstico', () => {
  const out = report({ config: { names: ['Fulano'], remote: { channel: 'discord', secret: 'segredo-remoto', chat: 'chat-secreto' }, kick: { token: 'f'.repeat(32) }, url: 'https://pokeidle.io/?token=x' } });
  for (const secret of ['Fulano', 'segredo-remoto', 'chat-secreto', 'f'.repeat(32), 'pokeidle.io', 'token=x']) assert.ok(!out.includes(secret), secret + ' vazou');
});

test('o texto final passa pelo filtro do registro: e-mail, token, senha, cookie, endereço com consulta, caminho do usuário e nick não vazam', () => {
  const out = report({
    accounts: [account(1, { name: 'Yuri Silva', nick: 'TreinadorX' })], home: win('C:', 'Users', 'Yuri Silva'), private: ['Yuri Silva', 'TreinadorX'],
    log: [
      '2026-12-12T01:50:00.000-03:00 [info] [app] login de maria.souza@mail.com.br recusado',
      '2026-12-12T01:50:01.000-03:00 [erro] [processo] token 5f4dcc3b5aa765d61d8327deb882cf99',
      '2026-12-12T01:50:02.000-03:00 [erro] [preferencias] salvar em ' + win('C:', 'Users', 'Nome Teste', 'AppData', 'Roaming', 'PokeIdleMulti', 'preferences.json'),
      '2026-12-12T01:50:03.000-03:00 [erro] [conta] Conta 01 (TreinadorX): senha=senha123',
      "2026-12-12T01:50:04.000-03:00 [erro] [conta] falha ao abrir 'https://pokeidle.io/?hunt=bulbasaur&token=abc123def456'",
      '2026-12-12T01:50:05.000-03:00 [aviso] [janela] Cookie: auth-token=abc123; Path=/',
      '2026-12-12T01:50:06.000-03:00 [erro] [processo] perfil de Yuri Silva em ' + win('C:', 'Users', 'Yuri Silva', 'x'),
      '2026-12-12T01:50:07.000-03:00 [erro] [app] Authorization: Bearer abcdefgh123456'
    ]
  });
  for (const secret of ['maria', 'souza', 'mail.com', '5f4dcc3b', 'Nome Teste', 'TreinadorX', 'treinadorx', 'senha123', 'abc123def456', 'hunt=', 'auth-token',
    'abcdefgh123456', 'Yuri', 'Silva', win('Users') + B, '<usuario>']) assert.ok(!out.includes(secret), secret + ' vazou');
  assert.equal(out.split('\n').filter(line => /^\d{4}-\d{2}-\d{2}T/.test(line)).length, 8, 'as oito linhas do registro entraram');
  for (const kept of ['login de <e-mail> recusado', 'token <oculto>', 'salvar em ' + PROFILE + win('', 'AppData', 'Roaming', 'PokeIdleMulti', 'preferences.json'),
    'Conta 01 (<conta>): senha=<oculto>', "falha ao abrir 'https://pokeidle.io/?…'", 'Cookie: <oculto>', 'perfil de <conta> em ' + PROFILE + win('', 'x'),
    'Authorization: <oculto>']) assert.ok(out.includes(kept), 'falta ' + kept);
});

test('a pasta do usuário do Windows vira %USERPROFILE%: qualquer usuário em C:\\Users, a pasta real do perfil (até fora de Users) e o <usuario> que o registro gravou', () => {
  const joao = win('D:', 'Perfis', 'João da Silva');
  assert.equal(cleaned('em ' + win('C:', 'Users', 'Yuri Silva', 'AppData', 'Roaming', 'x.js') + ':10:5'), 'em ' + PROFILE + win('', 'AppData', 'Roaming', 'x.js') + ':10:5');
  assert.equal(cleaned(win('C:', 'Users', 'Yuri')), PROFILE, 'sem a barra final e sem mais nada depois');
  assert.equal(cleaned('c:/users/maria-2024/Downloads/a.txt'), PROFILE + '/Downloads/a.txt', 'sem diferenciar maiúsculas, com a outra barra');
  assert.equal(cleaned('file:///C:/Users/Yuri/x.html?x=1'), 'file:///' + PROFILE + '/x.html?…');
  assert.equal(cleaned('já no registro: <usuario>' + win('', 'AppData', 'x')), 'já no registro: ' + PROFILE + win('', 'AppData', 'x'), 'uma notação só no relatório');
  assert.equal(cleaned('em ' + win('D:', 'Perfis', 'João da Silva', 'AppData', 'x'), { home: joao }), 'em ' + PROFILE + win('', 'AppData', 'x'), 'perfil fora de Users, pela pasta real');
  assert.equal(cleaned('em D:/Perfis/João da Silva/AppData/x', { home: joao }), 'em ' + PROFILE + '/AppData/x', 'a pasta real também aceita a outra barra');
  // A pasta informada nunca corta o começo de outra pasta parecida.
  assert.equal(cleaned('em ' + win('D:', 'Perfis', 'João da Silva Junior', 'x'), { home: joao }), 'em ' + win('D:', 'Perfis', 'João da Silva Junior', 'x'));
  assert.equal(cleaned('em ' + win('E:', 'Perfis', 'João da Silva', 'x'), { home: joao }), 'em ' + win('E:', 'Perfis', 'João da Silva', 'x'), 'outra unidade não é a pasta do perfil');
  // Pasta informada que não parece uma pasta com nome é ignorada; o C:\\Users continua sendo escondido pelo padrão.
  for (const bad of ['', 'C:', 'C' + B, win('C:', 'Users', 'Yuri Silva') + B, '/', '/home/', 'pasta', undefined, null, 42, { pasta: 'x' }]) {
    assert.equal(cleaned('em ' + win('C:', 'Users', 'Yuri Silva', 'x'), { home: bad }), 'em ' + PROFILE + win('', 'x'), 'home: ' + String(bad));
  }
});

test('nome escolhido e nick somem das linhas do registro quando estão na lista private, palavra inteira e sem diferenciar maiúsculas; o nome padrão "Conta N" fica', () => {
  const names = ['Conta 1', 'Conta 2', 'DarkSlayer', 'Farm', 'a.b', 'C+d'];
  assert.equal(cleaned('Conta 1: sessão disponível; visível=true', { private: names }), 'Conta 1: sessão disponível; visível=true', 'o número da conta é como o registro identifica a conta');
  assert.equal(cleaned('Conta 01: DARKSLAYER precisa de atenção', { private: names }), 'Conta 01: <conta> precisa de atenção');
  assert.equal(cleaned("sessao-hunt:darkslayer lida em 'x'", { private: names }), "sessao-hunt:<conta> lida em 'x'");
  assert.equal(cleaned('Farm voltou; Farming e surtofarm seguem; a conta e o Farm.', { private: names }), '<conta> voltou; Farming e surtofarm seguem; a conta e o <conta>.',
    'palavra inteira: uma letra só não troca artigos, e o que vem colado no nome fica');
  assert.equal(cleaned('x a.b y c+d z ab cd', { private: names }), 'x <conta> y <conta> z ab cd', 'caractere especial do nome é procurado como texto');
  assert.equal(cleaned('nick quebrado ' + String.fromCharCode(0xD83D) + ' fim', { private: [String.fromCharCode(0xD83D), 'quebrado'] }), 'nick <conta> ' + String.fromCharCode(0xD83D) + ' fim',
    'metade de par substituto não quebra a limpeza');
  assert.equal(cleaned('DarkSlayer continua', { private: 'não é lista' }), 'DarkSlayer continua', 'lista que não é lista não apaga nada');
});

test('vão só os últimos 50 eventos do registro, na ordem em que estão; o que não é texto fica de fora', () => {
  assert.equal(MAX_EVENTS, 50);
  const log = [...Array.from({ length: 60 }, (_, i) => '2026 [info] [app] linha ' + (i + 1)), null, 42, {}, ['x'], undefined];
  const out = events({ log });
  assert.equal(out.length, 50);
  assert.deepEqual([out[0], out.at(-1)], ['2026 [info] [app] linha 11', '2026 [info] [app] linha 60']);
  assert.ok(lines({ log }).includes('Últimos eventos do Registro de erros (50)'));
  assert.deepEqual(events({ log: ['2026 [info] [app] antes', '', '   ', '2026 [info] [app] depois'] }), ['2026 [info] [app] antes', '2026 [info] [app] depois'], 'linha vazia não vira linha do relatório');
  assert.equal(lines({ log: [...log, '2026 [info] [app] última'] }).filter(line => line.startsWith('2026 [info] [app] linha ')).length, 49,
    'os 50 últimos eventos já contam a linha nova: a mais antiga sai');
});

test('o pulso de cada conta é o da barra: desativada, problema da página ou do jogo, ritmo caindo, caçando, ocupada e aguardando dados', () => {
  assert.equal(state({ on: false }), 'Conta 1: desativada');
  const game = (extra, more = {}) => state({ game: { problem: null, slow: false, place: 'hunt', ...extra }, ...more });
  assert.equal(game({}), 'Conta 1: pulso caçando');
  assert.equal(game({ slow: true }), 'Conta 1: pulso ritmo caindo');
  assert.equal(game({ place: 'centro' }), 'Conta 1: pulso ocupada');
  assert.equal(game({ place: 'torre' }), 'Conta 1: pulso ocupada');
  assert.equal(game({ problem: 'Sem conexão com o servidor do jogo há mais de 1 minuto.', slow: true }), 'Conta 1: pulso problema', 'o problema vence a lentidão');
  assert.equal(game({}, { pageProblem: true }), 'Conta 1: pulso problema', 'problema da página (falha de carregamento, por exemplo)');
  assert.equal(game({}, { pageProblem: true, game: { problem: '   ', slow: false, place: 'hunt' } }), 'Conta 1: pulso problema', 'a página manda mesmo com o jogo aparentando caça');
  assert.equal(state({ game: null }), 'Conta 1: pulso aguardando dados');
});

test('a última leitura diz há quanto tempo (segundos, minutos, horas) e fica explícita quando nunca houve', () => {
  const ago = ms => state({ readMs: ms }, 1);
  for (const [ms, expected] of [[0, 'última leitura há 0 s'], [4000, 'última leitura há 4 s'], [59_999, 'última leitura há 59 s'], [60_000, 'última leitura há 1 min'],
    [185_000, 'última leitura há 3 min'], [3_599_000, 'última leitura há 59 min'], [3_600_000, 'última leitura há 1 h'], [7_500_000, 'última leitura há 2 h 05 min'],
    [86_400_000, 'última leitura há 24 h'], [-5000, 'última leitura há 0 s']]) assert.equal(ago(ms), expected, String(ms) + ' ms');
  for (const never of [Infinity, NaN, undefined, null, '4000']) assert.equal(ago(never), 'nenhuma leitura até agora', 'readMs: ' + String(never));
});

test('com métricas quando ao menos uma das taxas (XP/h ou Gold/h) foi medida, zero incluído; sem métricas quando nenhuma foi', () => {
  const metrics = rates => state({ rates }, 2);
  for (const rates of [[120, 0], [null, 300], [0, 0], [45.5, undefined], [undefined, 7]]) assert.equal(metrics(rates), 'com métricas', JSON.stringify(rates));
  for (const rates of [null, undefined, [null, null], [-1, 'x'], [], '120', { xpH: 1 }, NaN]) assert.equal(metrics(rates), 'sem métricas', JSON.stringify(rates));
});

test('a conta diz se o jogo está visível ou oculto (ou que o app não conseguiu saber)', () => {
  assert.equal(state({ visible: true }, 3), 'visível');
  assert.equal(state({ visible: false }, 3), 'oculta');
  assert.equal(state({ visible: undefined }, 3), 'visibilidade desconhecida');
});

test('a contagem de contas é a informada, com quantas estão ligadas; conta fora do modo não aparece e nem conta como ligada', () => {
  const count = accounts => lines({ accounts }).find(line => line.startsWith('Contas configuradas:'));
  assert.equal(count([account(1), account(2)]), 'Contas configuradas: 4 (2 ligadas)');
  assert.equal(count([account(1), account(2, { on: false }), account(3)]), 'Contas configuradas: 4 (2 ligadas)');
  assert.equal(count([account(1, { on: false })]), 'Contas configuradas: 4 (0 ligadas)');
  assert.equal(lines({ accounts: [account(1)], accountCount: undefined }).find(line => line.startsWith('Contas configuradas:')), 'Contas configuradas: 1 (1 ligada)',
    'sem contagem informada, conta as contas do modo');
  assert.equal(count([account(1), account(2), account(3), account(4)]), 'Contas configuradas: 4 (4 ligadas)');
  assert.equal(lines({ accounts: [account(1), account(2), account(3), account(4, { inMode: false })], accountCount: undefined }).find(line => line.startsWith('Contas configuradas:')),
    'Contas configuradas: 3 (3 ligadas)', 'sem contagem informada, conta as do modo');
  const out = lines({ accounts: [account(1), account(2), account(3), account(4, { inMode: false })] });
  assert.ok(!out.some(line => line.startsWith('Conta 4:')), 'a quarta conta no modo de 3 não tem linha');
  assert.equal(count([]), 'Contas configuradas: 4 (0 ligadas)');
});

test('opções de desempenho dizem ligado ou desligado e o nome da vista; a janela vem em largura × altura, com maximizada quando for', () => {
  const line = (key, value) => lines({ [key]: value }).find(item => item.startsWith(key === 'performance' ? 'Desempenho:' : 'Janela:'));
  assert.equal(line('performance', { light: true, economy: false, view: 'grid' }), 'Desempenho: modo leve ligado; economia desligada; vista Grid');
  assert.equal(line('performance', { light: false, economy: false, view: 'colunas' }), 'Desempenho: modo leve desligado; economia desligada; vista Colunas');
  assert.equal(line('performance', { view: 'foco' }), 'Desempenho: modo leve desconhecido; economia desconhecida; vista Foco');
  for (const view of ['tela', 'GRID', '', undefined, null, 'constructor', '__proto__']) {
    assert.equal(line('performance', { light: true, economy: true, view }), 'Desempenho: modo leve ligado; economia ligada; vista desconhecido', 'vista: ' + String(view));
  }
  assert.equal(line('window', { width: 1360, height: 900 }), 'Janela: 1360 × 900');
  assert.equal(line('window', { width: 1360, height: 900, maximized: true }), 'Janela: 1360 × 900 (maximizada)');
  for (const bounds of [null, undefined, {}, { width: '1360', height: 900 }, { width: 1360, height: 0 }, { width: -1, height: 900 }, { width: 1.5, height: 900 }]) {
    assert.equal(line('window', bounds), 'Janela: desconhecido', 'janela: ' + JSON.stringify(bounds));
  }
  assert.equal(line('window', { width: 1360, height: 900, maximized: 'sim' }), 'Janela: 1360 × 900');
});

test('sistema, versões e memória que não vêm como se espera aparecem como desconhecido, nunca como vieram', () => {
  const system = os => lines({ os }).slice(3, 8);
  assert.deepEqual(system({ platform: 'darwin', release: '24.1.0', arch: 'arm64' }), ['Versão do app: 1.0.0-beta.5', 'Electron: 44.12.0', 'Sistema operacional: macOS 24.1.0', 'Arquitetura: arm64', 'RAM total: 15,9 GB']);
  assert.deepEqual(system({ platform: 'linux', release: '6.8.0-WSL2', arch: 'x64' }).slice(2, 3), ['Sistema operacional: Linux 6.8.0-WSL2']);
  assert.deepEqual(system({ platform: 'win32', release: '10.0.26100 <b>' }).slice(2), ['Sistema operacional: Windows', 'Arquitetura: desconhecido', 'RAM total: 15,9 GB'],
    'versão fora do formato fica de fora; o nome do sistema, não');
  assert.deepEqual(system({ platform: 'win32', release: 'a'.repeat(41) }).slice(2, 3), ['Sistema operacional: Windows'], 'versão longa demais fica de fora');
  for (const os of [{}, null, undefined, { platform: 'plan9', release: '1.2', arch: 'mips' }, { platform: 'meu sistema <x>', release: '1' }, { platform: 7, release: {} },
    { platform: 'constructor', release: 'toString' }]) {
    assert.deepEqual(system(os).slice(2), ['Sistema operacional: desconhecido', 'Arquitetura: desconhecido', 'RAM total: 15,9 GB'],
      'sistema que não é um dos conhecidos do Node não entra como veio: ' + JSON.stringify(os));
  }
  for (const bad of ['<img src=x>', '44.12', 'v44.12.0', '44.12.0.1.2', '1.0.0 beta.5', '1'.repeat(49), '1.' + '0'.repeat(60) + '.0']) {
    assert.deepEqual(lines({ app: { version: bad, electron: bad } }).slice(3, 5), ['Versão do app: desconhecido', 'Electron: desconhecido'], bad);
  }
  assert.deepEqual(lines({ app: { version: '1.2.3', electron: '44.12.0.1-nightly.20261211' } }).slice(3, 5), ['Versão do app: 1.2.3', 'Electron: 44.12.0.1-nightly.20261211'],
    'três ou quatro números, com o sufixo que o Electron usa em versões de teste');
  assert.deepEqual(lines({ app: null }).slice(3, 5), ['Versão do app: desconhecido', 'Electron: desconhecido']);
  const ram = total => lines({ memory: { total } })[7];
  for (const [total, expected] of [[4294967296, 'RAM total: 4,0 GB'], [68719476736, 'RAM total: 64,0 GB'], [34359738368 + 536870912, 'RAM total: 32,5 GB']]) assert.equal(ram(total), expected, String(total));
  for (const total of [0, -1, NaN, Infinity, 'x', null, undefined]) assert.equal(ram(total), 'RAM total: desconhecido', 'total: ' + String(total));
});

test('dado faltando, de outro tipo ou hostil nunca derruba o relatório: sai o que dá, com desconhecido no lugar', () => {
  const hostile = new Proxy({}, { get() { throw new Error('quebrou'); }, ownKeys() { throw new Error('quebrou'); } });
  const broken = Object.defineProperty({}, 'accounts', { get() { throw new Error('quebrou'); } });
  const cases = [undefined, null, 7, 'texto', hostile, broken,
    { ...base(), log: 'não é lista', accounts: [null, 7, hostile, { get on() { throw new Error('quebrou'); } }], home: hostile, private: hostile, now: () => { throw new Error('relógio quebrado'); } }];
  for (const data of cases) {
    const out = buildProblemReport(data);
    assert.ok(out.startsWith(TITLE + '\n'), JSON.stringify(out.slice(0, 60)));
    assert.ok(out.endsWith('\nFim do relatório.'), JSON.stringify(out.slice(-40)));
    assert.ok(!out.includes('quebrou'), 'erro interno não vira texto do relatório');
  }
  const empty = buildProblemReport(hostile).split('\n');
  assert.match(empty[1], /^Gerado em: \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}(?:[+-]\d{2}:\d{2}|Z)$/, 'sem relógio informado, usa o do computador');
  assert.deepEqual(empty.slice(2), ['', 'Versão do app: desconhecido', 'Electron: desconhecido', 'Sistema operacional: desconhecido', 'Arquitetura: desconhecido', 'RAM total: desconhecido',
    'Contas configuradas: 0 (0 ligadas)', 'Desempenho: modo leve desconhecido; economia desconhecida; vista desconhecido', 'Janela: desconhecido', '', 'Estado das contas', '',
    'Últimos eventos do Registro de erros: nenhum evento registrado ainda.', '', 'Fim do relatório.'], 'sem dado nenhum, o relatório vem inteiro em desconhecido');
  assert.match(buildProblemReport({ now: () => NaN }), /Gerado em: data-inválida\n/);
  assert.match(buildProblemReport({ now: () => { throw new Error('x'); } }), /Gerado em: data-inválida\n/, 'sem relógio, o carimbo fica inválido em vez de quebrar');
});

test('se a limpeza falhar para uma linha do registro, só essa linha sai do relatório; se nada da limpeza funcionar, o relatório avisa', () => {
  const picky = withFilter(line => { if (/perigo/.test(String(line))) throw new Error('filtro quebrado'); return sanitize(line); });
  const out = picky(base({ log: ['2026 [info] [app] linha comum', '2026 [erro] [x] linha perigosa token=abc', '2026 [info] [app] outra linha'] })).split('\n');
  assert.deepEqual(out.filter(line => line.startsWith('2026')), ['2026 [info] [app] linha comum', '2026 [info] [app] outra linha'], 'a linha que não pôde ser limpa não sai sem limpar');
  assert.ok(out.includes('Últimos eventos do Registro de erros (2)'));
  assert.deepEqual(withFilter(() => { throw new Error('filtro quebrado'); })(base()).split('\n'),
    [TITLE, 'Gerado em: ' + localStamp(NOW), '', 'O app não conseguiu montar o diagnóstico deste relatório.']);
});

test('é puro: mesma entrada dá o mesmo texto, os dados recebidos não mudam e o módulo não chama o Electron', () => {
  const data = base({ log: ['2026 [info] [app] linha', '2026 [erro] [x] token=abc'], private: ['Farm'], accounts: [account(1, { name: 'Farm', nick: 'x' })] }), before = JSON.stringify(data);
  assert.equal(buildProblemReport(data), buildProblemReport(data));
  assert.equal(JSON.stringify(data), before, 'os dados recebidos não mudam');
  const source = fs.readFileSync(path.join(__dirname, '../src/problem-report.js'), 'utf8');
  assert.doesNotMatch(source, /require\(['"]electron['"]\)/);
  assert.match(source, /const \{ sanitize, localStamp \} = require\('\.\/app-log'\);/, 'a limpeza é a do registro, importada de app-log.js');
});

test('cada linha do relatório já saiu do filtro do registro: passar sanitize de novo não muda nada', () => {
  const out = report({ private: ['TreinadorX'], home: win('C:', 'Users', 'Yuri Silva'), log: [
    "2026-12-12T01:50:00.000-03:00 [erro] [conta] loading 'https://pokeidle.io/?token=abc' nick TreinadorX",
    '2026-12-12T01:50:01.000-03:00 [aviso] [janela] em ' + win('C:', 'Users', 'Yuri Silva', 'AppData', 'x') + ' <usuario> ' + PROFILE + ' e-mail a@b.cc',
    '2026-12-12T01:50:02.000-03:00 [info] [app] UNABLE_TO_VERIFY_LEAF_SIGNATURE ERR_HTTP2_PROTOCOL_ERROR em requestSingleInstanceLock'
  ] }).split('\n');
  assert.ok(out.length > 20);
  for (const line of out) if (line) assert.equal(sanitize(line, 2200), line, JSON.stringify(line));
});

test('ponta a ponta com o registro de verdade: as últimas linhas gravadas entram no relatório sem dado pessoal nenhum', () => {
  const log = createAppLog({ dir: path.join(path.sep, 'dados', 'logs'), fs: fakeDisk(), now: () => NOW, stamp: localStamp });
  log.info('app', 'Início do PokeIdle Multi 1.0.0-beta.5 (Electron 44.12.0, Node 22.21.1, win32 x64, desenvolvimento)');
  log.error('preferencias', 'Não foi possível salvar as preferências: Error: EACCES: permission denied, open \'' + win('C:', 'Users', 'Yuri Silva', 'AppData', 'Roaming', 'PokeIdleMulti', 'preferences.json.tmp') + '\'');
  log.error('processo', 'Promessa rejeitada sem tratamento: TypeError: fetch failed; cause: ConnectTimeoutError; email: maria@mail.com; token=abc');
  log.info('vigia', 'Conta 2: consulta pendente; visível=false área=676x440 leve=false economia=false vigia=true');
  const stored = log.read(MAX_EVENTS);
  assert.equal(stored.length, 4);
  const out = events({ log: log.read(MAX_EVENTS), private: ['Yuri Silva'] });
  assert.deepEqual(out, stored.map(line => line.replace(/<usuario>/g, PROFILE)), 'o que o registro gravou entra igual, só com a notação da pasta do usuário');
  const text = out.join('\n');
  for (const secret of ['Yuri', 'Silva', 'maria', 'mail.com', 'token=abc', '<usuario>']) assert.ok(!text.includes(secret), secret + ' vazou');
  for (const kept of ['[app] Início do PokeIdle Multi 1.0.0-beta.5 (Electron 44.12.0, Node 22.21.1, win32 x64, desenvolvimento)', '[vigia] Conta 2: consulta pendente',
    'open \'' + PROFILE + win('', 'AppData', 'Roaming', 'PokeIdleMulti', 'preferences.json.tmp') + '\'', 'email: <e-mail>', 'token=<oculto>']) {
    assert.ok(text.includes(kept), 'o que ajuda no diagnóstico continua: ' + kept);
  }
});
