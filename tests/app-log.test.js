// Registro de erros e eventos: o que a sanitização esconde, o rodízio de arquivos, a tolerância a falhas de disco,
// o aviso de falhas repetidas e o que o processo principal faz com exceção e promessa rejeitada.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const os = require('node:os');
const path = require('node:path');
const { createAppLog, createBurstGuard, sanitize, describe, gone, localStamp } = require('../src/app-log');

const DIR = path.join(path.sep, 'dados', 'logs');
const FILE = path.join(DIR, 'app.log'), ONE = path.join(DIR, 'app.1.log'), TWO = path.join(DIR, 'app.2.log'), THREE = path.join(DIR, 'app.3.log');
const STAMP = '2026-12-10T20:00:00.000Z';
const line = (level, origin, message) => STAMP + ' [' + level + '] [' + origin + '] ' + message;
const B = String.fromCharCode(92); // Barra invertida do Windows, sem confundir com o escape do JavaScript.
const win = (...parts) => parts.join(B);

// Disco de mentira: um mapa de caminho → texto. fail(method) faz essa operação falhar como um disco sem permissão.
function fakeDisk(initial = {}) {
  const files = new Map(Object.entries(initial));
  const missing = () => Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' });
  const read = name => { if (!files.has(name)) throw missing(); return files.get(name); };
  const disk = {
    files, mkdirSync: () => {},
    appendFileSync: (name, text) => files.set(name, (files.get(name) ?? '') + text),
    readFileSync: read, statSync: name => ({ size: Buffer.byteLength(read(name)) }),
    renameSync: (from, to) => { const text = read(from); files.delete(from); files.set(to, text); },
    rmSync: (name, { force } = {}) => { if (!files.delete(name) && !force) throw missing(); },
    truncateSync: name => files.set(name, '')
  };
  disk.fail = method => { disk[method] = () => { throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' }); }; };
  return disk;
}
const open = (disk, options = {}) => createAppLog({ dir: DIR, fs: disk, now: () => 0, stamp: () => STAMP, ...options });
const nth = n => line('info', 'app', 'linha ' + n);

// Relógio controlado: now() lê o instante e now.set(ms) o muda.
function clock(start = 0) {
  let time = start;
  const now = () => time;
  now.set = ms => { time = ms; };
  return now;
}

test('sanitize esconde e-mail, tokens e chaves longas, mesmo sem nome de campo', () => {
  assert.equal(sanitize('login de maria.souza@mail.com.br recusado'), 'login de <e-mail> recusado');
  assert.equal(sanitize('token 5f4dcc3b5aa765d61d8327deb882cf99'), 'token <oculto>');
  assert.equal(sanitize('chave QmFzZTY0UGFyYQRvMTIzNDU2Nzg5MEFBUkNERUY= fim'), 'chave <oculto> fim');
  assert.equal(sanitize('telegram 110201543:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw'), 'telegram 110201543:<oculto>');
  assert.equal(sanitize('jwt eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VyX2lkIjoxMjN9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c'), 'jwt <oculto>.<oculto>.<oculto>');
  assert.equal(sanitize('hex A3F9C1D2E3F405162738495A6B7C8D9E'), 'hex <oculto>');
});

test('sanitize esconde Bearer, Basic, cookies, senha com nome de campo e valor cifrado', () => {
  assert.equal(sanitize('Authorization: Bearer abcdefgh123 fim'), 'Authorization: <oculto>');
  assert.equal(sanitize('Bearer abcdefgh123 e Basic dXNlcjpwYXNz'), 'Bearer <oculto> e Basic <oculto>');
  assert.equal(sanitize('Cookie: auth-token=abc123; Path=/; HttpOnly'), 'Cookie: <oculto>');
  assert.equal(sanitize('Set-Cookie: sid=s%3Aabc; Path=/; Secure'), 'Set-Cookie: <oculto>');
  assert.equal(sanitize('senha=senha123 key: "x y" secret=<a> pwd=x session=abc'), 'senha=<oculto> key: <oculto> secret=<oculto> pwd=<oculto> session=<oculto>');
  assert.equal(sanitize('remoto: enc:QmFzZTY0UGFyYWRvMTIzNA== resto'), 'remoto: enc:<oculto> resto');
});

test('sanitize encurta endereços: tira consulta e fragmento e guarda só o servidor', () => {
  assert.equal(sanitize("Erro: net::ERR_NAME_NOT_RESOLVED (-105) loading 'https://pokeidle.io/?token=abc'"), "Erro: net::ERR_NAME_NOT_RESOLVED (-105) loading 'https://pokeidle.io'");
  assert.equal(sanitize('wss://pokeidle.io/socket/?EIO=4&transport=websocket#x'), 'wss://pokeidle.io');
  assert.equal(sanitize('https://pokeidle.io/api/v1/estado?nick=abc'), 'https://pokeidle.io');
  assert.equal(sanitize('https://discord.com/api/webhooks/1234567890123456789/abcdefghijklmnopqrstuvwxyz0123456789AB'), 'https://discord.com');
  assert.equal(sanitize('https://ntfy.sh/pokeidle-seunome-4821 caiu'), 'https://ntfy.sh caiu');
  assert.equal(sanitize('https://usuario:senha@host.com/privado?x=1'), 'https://host.com');
  assert.equal(sanitize('veja (https://pokeidle.io/ajuda).'), 'veja (https://pokeidle.io).');
  assert.equal(sanitize('https://pokeidle.io e HTTPS://X.IO/A?b=c#d'), 'https://pokeidle.io e HTTPS://X.IO');
});

test('sanitize oculta o caminho inteiro, inclusive tópico curto do ntfy no primeiro segmento', () => {
  assert.equal(sanitize('aviso falhou em https://ntfy.sh/abc123'), 'aviso falhou em https://ntfy.sh');
  assert.equal(sanitize('https://ntfy.sh/x/y?z=1#fim'), 'https://ntfy.sh');
  assert.equal(sanitize('https://ntfy.sh/'), 'https://ntfy.sh');
});

test('sanitize troca o nome da pasta do usuário do Windows e mantém o resto do caminho', () => {
  assert.equal(sanitize('em ' + win('C:', 'Users', 'Yuri Silva', 'AppData', 'Roaming', 'x.js') + ':10:5'), 'em <usuario>' + win('', 'AppData', 'Roaming', 'x.js') + ':10:5');
  assert.equal(sanitize(win('C:', 'Users', 'Yuri')), '<usuario>');
  assert.equal(sanitize(win('C:', 'Users', 'Yuri', '')), '<usuario>' + B);
  assert.equal(sanitize('c:/users/maria-2024/Downloads/a.txt'), '<usuario>/Downloads/a.txt');
  assert.equal(sanitize('file:///C:/Users/Yuri/x.html?x=1'), 'file://');
});

test('sanitize mantém o que ajuda no diagnóstico: códigos de erro, nomes de função e caminhos do app', () => {
  const text = 'UNABLE_TO_VERIFY_LEAF_SIGNATURE ERR_HTTP2_PROTOCOL_ERROR em requestSingleInstanceLock e backgroundThrottling';
  assert.equal(sanitize(text), text);
  assert.equal(sanitize('<usuario>' + win('', 'AppData', 'Local', 'Programs', 'app', 'main.js')), '<usuario>' + win('', 'AppData', 'Local', 'Programs', 'app', 'main.js'));
  assert.equal(sanitize('em /home/node/.openclaw/workspace/projeto/src/monitor.js:12'), 'em /home/node/.openclaw/workspace/projeto/src/monitor.js:12', 'caminho sem número continua legível');
});

test('sanitize deixa a mensagem em uma linha só, sem controles nem caracteres invisíveis, e aceita qualquer valor', () => {
  assert.equal(sanitize('a\nb\r\n\tc\u0000 d\u2028e\u0085f'), 'a b c d e f');
  assert.equal(sanitize('linha\u202E 1\u200B ok\u00ad'), 'linha 1 ok');
  for (const value of [null, undefined, { toString() { throw new Error('x'); } }]) assert.equal(sanitize(value), '');
  assert.equal(sanitize(42), '42');
});

test('sanitize limita a mensagem a 500 caracteres e corta entradas enormes sem travar', () => {
  const cut = sanitize('Erro: ' + 'palavra '.repeat(200));
  assert.equal(cut.length, 500);
  assert.ok(cut.endsWith('…'));
  assert.equal(sanitize('palavra '.repeat(20), 40).length, 40);
  const start = Date.now();
  assert.equal(sanitize('a'.repeat(400000) + ' token=deadbeefdeadbeefdeadbeef'), '');
  assert.ok(Date.now() - start < 1000);
});

test('sanitize aplicada de novo não muda o resultado', () => {
  const samples = ['login maria@mail.com token=abc', "loading 'https://pokeidle.io/?token=abc'", 'https://ntfy.sh/pokeidle-seunome-4821 caiu',
    'https://discord.com/api/webhooks/1234567890123456789/abcdefghijklmnopqrstuvwxyz0123456789AB', 'https://usuario:senha@host.com/privado?x=1',
    'file:///C:/Users/Yuri/x.html?x=1', 'Cookie: auth-token=abc123; Path=/', 'em ' + win('C:', 'Users', 'Yuri Silva', 'x.js'), 'Bearer abcdefgh123', 'veja (https://x.io/a).'];
  for (const text of samples) assert.equal(sanitize(sanitize(text)), sanitize(text));
});

test('cada evento vira uma linha com data-hora, nível e origem, no arquivo e na memória', () => {
  const disk = fakeDisk(), log = open(disk);
  log.info('app', 'Início'); log.warn('windows', 'Atenção'); log.error('conta', 'Falha');
  assert.equal(disk.files.get(FILE), line('info', 'app', 'Início') + '\n' + line('aviso', 'windows', 'Atenção') + '\n' + line('erro', 'conta', 'Falha') + '\n');
  assert.deepEqual(log.read(), [line('info', 'app', 'Início'), line('aviso', 'windows', 'Atenção'), line('erro', 'conta', 'Falha')]);
  assert.deepEqual(log.read(2), [line('aviso', 'windows', 'Atenção'), line('erro', 'conta', 'Falha')]);
  assert.deepEqual(log.read(0), []);
  assert.equal(log.folder, DIR);
});

test('origem é limpa, mensagem não textual vira texto e tudo é sanitizado antes de ir ao arquivo', () => {
  const disk = fakeDisk(), log = open(disk);
  log.info('Conta 01]\n[x', 'falhou para joao@mail.com');
  log.error('atualizacao', new Error('offline'));
  const [first, second] = disk.files.get(FILE).split('\n');
  assert.equal(first, STAMP + ' [info] [Conta01x] falhou para <e-mail>');
  assert.match(second, /^\S+ \[erro\] \[atualizacao\] Error: offline\s+at /, 'erro vira mensagem com a pilha de chamadas');
  assert.doesNotThrow(() => log.error('app', { toString() { throw new Error('x'); } }));
});

test('a memória guarda só as últimas linhas, até o limite informado', () => {
  const disk = fakeDisk(), log = open(disk, { maxBuffer: 3 });
  for (let n = 1; n <= 5; n++) log.info('app', 'linha ' + n);
  assert.deepEqual(log.read(), [nth(3), nth(4), nth(5)]);
  assert.deepEqual(log.read(1), [nth(5)]);
  assert.equal(disk.files.get(FILE), [1, 2, 3, 4, 5].map(n => nth(n) + '\n').join(''), 'o arquivo guarda tudo');
});

test('app.log vira app.1.log ao encher e a cópia mais antiga é descartada ao passar de maxFiles', () => {
  const disk = fakeDisk(), log = open(disk, { maxBytes: 100, maxFiles: 2 });
  const written = (...ns) => ns.map(n => nth(n) + '\n').join('');
  log.info('app', 'linha 1'); log.info('app', 'linha 2');
  assert.equal(disk.files.get(FILE), written(1, 2));
  assert.equal(disk.files.has(ONE), false, 'ainda cabe, sem cópia');
  log.info('app', 'linha 3');
  assert.equal(disk.files.get(ONE), written(1, 2));
  assert.equal(disk.files.get(FILE), written(3));
  log.info('app', 'linha 4'); log.info('app', 'linha 5');
  assert.equal(disk.files.get(TWO), written(1, 2));
  assert.equal(disk.files.get(ONE), written(3, 4));
  assert.equal(disk.files.get(FILE), written(5));
  log.info('app', 'linha 6'); log.info('app', 'linha 7');
  assert.equal(disk.files.get(TWO), written(3, 4));
  assert.equal(disk.files.get(ONE), written(5, 6));
  assert.equal(disk.files.get(FILE), written(7));
  assert.equal(disk.files.has(THREE), false, 'nunca passa de maxFiles');
  assert.deepEqual(log.read(), [1, 2, 3, 4, 5, 6, 7].map(nth), 'a memória continua com tudo desta sessão');
});

test('nunca lança exceção: com o disco todo falhando, as linhas ficam só na memória', () => {
  const disk = fakeDisk();
  for (const method of ['mkdirSync', 'appendFileSync', 'readFileSync', 'statSync', 'renameSync', 'rmSync', 'truncateSync']) disk.fail(method);
  let log;
  assert.doesNotThrow(() => { log = open(disk); });
  assert.doesNotThrow(() => { log.error('app', 'ainda assim registrada'); log.read(10); assert.equal(log.clear(), false); });
  assert.deepEqual(log.read(), [line('erro', 'app', 'ainda assim registrada')]);
});

test('falha ao gravar no meio da sessão não derruba o app nem perde a linha da tela', () => {
  const disk = fakeDisk(), log = open(disk);
  log.info('app', 'antes');
  disk.fail('appendFileSync');
  assert.doesNotThrow(() => log.error('app', 'depois'));
  disk.fail('renameSync');
  assert.doesNotThrow(() => log.error('app', 'sem rodízio'));
  assert.deepEqual(log.read(), [line('info', 'app', 'antes'), line('erro', 'app', 'depois'), line('erro', 'app', 'sem rodízio')]);
});

test('pasta apagada durante a sessão é recriada na próxima linha', () => {
  const disk = fakeDisk(), log = open(disk);
  let missing = true;
  disk.mkdirSync = () => { missing = false; };
  disk.appendFileSync = (name, text) => { if (missing) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); disk.files.set(name, (disk.files.get(name) ?? '') + text); };
  log.info('app', 'depois da pasta sumir');
  assert.equal(disk.files.get(FILE), line('info', 'app', 'depois da pasta sumir') + '\n');
});

test('ao abrir, traz do disco as últimas linhas das sessões anteriores, inclusive de cópias antigas', () => {
  const log = open(fakeDisk({ [ONE]: 'antiga 1\nantiga 2\n', [FILE]: 'recente\n' }), { maxBuffer: 2 });
  assert.deepEqual(log.read(), ['antiga 2', 'recente']);
  assert.deepEqual(open(fakeDisk({ [FILE]: 'a\nb\nc\n' }), { maxBuffer: 2 }).read(), ['b', 'c']);
});

test('linha cortada no meio (sem quebra final) recebe a quebra antes da próxima gravação', () => {
  const disk = fakeDisk({ [FILE]: 'meia linha' }), log = open(disk);
  assert.equal(disk.files.get(FILE), 'meia linha\n');
  log.info('app', 'nova');
  assert.equal(disk.files.get(FILE), 'meia linha\n' + line('info', 'app', 'nova') + '\n');
});

test('clear apaga os arquivos e a memória; arquivo que não sai é esvaziado; se nem isso dá, devolve false e mantém a memória', () => {
  const disk = fakeDisk({ [FILE]: 'a\n', [ONE]: 'b\n' }), log = open(disk);
  assert.deepEqual(log.read(), ['b', 'a']);
  assert.equal(log.clear(), true);
  assert.equal(disk.files.size, 0);
  assert.deepEqual(log.read(), []);

  const locked = fakeDisk({ [FILE]: 'a\n' }), second = open(locked);
  locked.fail('rmSync');
  assert.equal(second.clear(), true, 'esvaziou no lugar de apagar');
  assert.equal(locked.files.get(FILE), '');
  assert.deepEqual(second.read(), []);

  const stuck = fakeDisk({ [FILE]: 'a\n' }), third = open(stuck);
  stuck.fail('rmSync'); stuck.fail('truncateSync');
  assert.equal(third.clear(), false);
  assert.deepEqual(third.read(), ['a'], 'a tela continua mostrando o que ainda está no disco');
});

test('grava de verdade em uma pasta temporária e faz o rodízio com arquivos reais', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pokeidle-log-'));
  try {
    const log = createAppLog({ dir, fs, stamp: () => STAMP, maxBytes: 100, maxFiles: 1 });
    assert.equal(log.folder, dir);
    for (let n = 1; n <= 5; n++) log.info('app', 'linha ' + n);
    assert.equal(fs.readFileSync(path.join(dir, 'app.log'), 'utf8'), nth(5) + '\n');
    assert.equal(fs.readFileSync(path.join(dir, 'app.1.log'), 'utf8'), nth(3) + '\n' + nth(4) + '\n', 'a cópia guarda as duas linhas anteriores');
    assert.deepEqual(fs.readdirSync(dir).sort(), ['app.1.log', 'app.log']);
    assert.equal(log.clear(), true);
    assert.deepEqual(fs.readdirSync(dir), []);
    log.info('app', 'de novo');
    assert.deepEqual(createAppLog({ dir, fs, stamp: () => STAMP }).read(), [line('info', 'app', 'de novo')], 'reabrindo, lê o que ficou no disco');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('describe usa a pilha do erro, o próprio texto ou um JSON curto, sem lançar exceção', () => {
  const error = new Error('algo deu errado');
  assert.equal(describe(error), error.stack.trim());
  assert.equal(describe('texto'), 'texto');
  assert.equal(describe({ code: -105 }), '{"code":-105}');
  assert.equal(describe(undefined), 'sem detalhes');
  const loop = {}; loop.eu = loop;
  assert.equal(describe(loop), 'valor não legível');
  assert.equal(describe(() => 1), '() => 1');
});

test('describe nunca lança quando o próprio erro trava a leitura: pilha que lança, Proxy hostil, conversão quebrada', () => {
  const throwing = () => { throw new Error('leitura quebrada'); };
  const broken = Object.defineProperty({ message: 'a mensagem que sobra' }, 'stack', { get: throwing });
  assert.equal(describe(broken), 'a mensagem que sobra', 'quando a pilha lança, usa a mensagem');
  const both = Object.defineProperty({}, 'stack', { get: throwing });
  Object.defineProperty(both, 'message', { get: throwing });
  assert.equal(describe(both), '{}', 'sem pilha e sem mensagem legíveis, resta o JSON do objeto');
  const hostile = new Proxy({}, { get: throwing, ownKeys: throwing, getOwnPropertyDescriptor: throwing });
  assert.equal(describe(hostile), 'valor não legível');
  assert.equal(describe(new Proxy(() => 1, { get: throwing })), 'valor não legível', 'função envolvida por Proxy: nem a pilha nem a conversão para texto funcionam');
  assert.equal(describe({ [Symbol.toPrimitive]: throwing }), '{}');
  for (const value of [null, undefined, 0, '', false, Symbol('x')]) assert.doesNotThrow(() => describe(value), String(String(value)));
});

test('gone resume o motivo e o código de um processo que terminou, sem texto estranho', () => {
  assert.equal(gone({ reason: 'crashed', exitCode: 5 }), 'motivo: crashed, código: 5');
  assert.equal(gone({ type: 'Utility', reason: 'clean-exit', exitCode: 0 }), 'tipo: Utility, motivo: clean-exit, código: 0');
  assert.equal(gone(), 'motivo: desconhecido, código: desconhecido');
  assert.equal(gone({ reason: 'a b/c', exitCode: 'x'.repeat(50) }), 'motivo: abc, código: ' + 'x'.repeat(40));
});

test('localStamp escreve o horário do computador em ISO 8601 com o fuso e representa o mesmo instante', () => {
  for (const ms of [0, 1234567890123, Date.UTC(2026, 0, 1, 0, 0, 0, 1), Date.UTC(2026, 6, 1, 12, 30, 5, 999)]) {
    assert.match(localStamp(ms), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}(?:Z|[+-]\d{2}:\d{2})$/);
    assert.equal(Date.parse(localStamp(ms)), ms);
  }
  assert.equal(localStamp(NaN), 'data-inválida');
});

test('createBurstGuard avisa na terceira falha em 60 segundos e repete só um minuto depois, com falhas novas', () => {
  const now = clock(), burst = createBurstGuard({ now });
  const at = (ms, expected, why) => { now.set(ms); assert.equal(burst(), expected, why); };
  at(0, false);
  at(0, false);
  at(59_999, true, 'terceira falha dentro da janela');
  at(59_999, false, 'depois do aviso a contagem recomeça');
  at(61_000, false);
  at(119_998, false, 'terceira falha na janela, mas falta 1 ms para um minuto do aviso');
  at(119_999, true, 'um minuto inteiro depois do aviso');
});

test('createBurstGuard não avisa quando as falhas não chegam a três em 60 segundos; com 60 s exatos, a falha já saiu da janela', () => {
  const now = clock(), burst = createBurstGuard({ now });
  for (const ms of [0, 30_000, 60_000, 90_000, 150_000, 210_000]) { now.set(ms); assert.equal(burst(), false, String(ms)); }
});

test('createBurstGuard em rajada de falhas (uma por segundo) avisa uma vez por minuto', () => {
  const now = clock(), burst = createBurstGuard({ now }), alerts = [];
  for (let ms = 0; ms < 250_000; ms += 1000) { now.set(ms); if (burst()) alerts.push(ms); }
  assert.deepEqual(alerts, [2000, 62_000, 122_000, 182_000, 242_000]);
});

test('createBurstGuard aceita limite e janela próprios; valor inválido cai no padrão', () => {
  const now = clock(1000), burst = createBurstGuard({ now, limit: 1, windowMs: 1000 }), loose = createBurstGuard({ now, limit: 0, windowMs: -5 });
  assert.equal(burst(), true, 'com limite 1, a primeira falha já avisa');
  now.set(1999);
  assert.equal(burst(), false, 'menos de uma janela do aviso');
  now.set(2000);
  assert.equal(burst(), true);
  assert.deepEqual([loose(), loose(), loose()], [false, false, true], 'limite 0 e janela negativa viram 3 em 60 s');
});

test('createBurstGuard aguenta o relógio voltar (ajuste de hora do Windows) e não lança exceção com relógio sem valor', () => {
  const now = clock(100_000), burst = createBurstGuard({ now });
  assert.deepEqual([burst(), burst(), burst()], [false, false, true]);
  now.set(40_000); // O relógio voltou 60 s: as falhas de antes ficaram "no futuro" e saem da conta; o aviso antigo não segura o próximo.
  assert.deepEqual([burst(), burst(), burst()], [false, false, true]);
  const broken = createBurstGuard({ now: () => NaN });
  assert.deepEqual([broken(), broken(), broken()], [false, false, false]);
});

test('no processo principal, exceção e rejeição só geram linhas no registro: nada é relançado, o app não é encerrado nem abre diálogo', () => {
  const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
  assert.doesNotMatch(main, /\brelayed\b/, 'nada do reenvio da rejeição ficou para trás');
  const start = main.indexOf('const repeatedFailures = createBurstGuard(');
  assert.ok(start > 0, 'o contador de falhas repetidas existe');
  const handlers = main.slice(start, main.indexOf("process.on('exit'", start));
  const written = [], fake = new EventEmitter(), never = name => () => assert.fail('falha do processo principal não usa ' + name);
  const off = { exit: never('exit'), quit: never('quit'), relaunch: never('relaunch'), showErrorBox: never('diálogo de erro') };
  let time = 0;
  // Roda os ouvintes de verdade, com o processo principal substituído: um relançamento ou um encerramento falharia o teste.
  vm.runInNewContext(handlers, { process: Object.assign(fake, { exit: never('process.exit') }), app: off, dialog: off, setImmediate: never('setImmediate'), createBurstGuard, describe,
    appLog: { error: (origin, message) => written.push('[' + origin + '] ' + message) }, Date: { now: () => time } });
  const error = new Error('deu errado'), exception = '[processo] Exceção não capturada: ' + describe(error);
  assert.doesNotThrow(() => fake.emit('unhandledRejection', error), 'rejeição não vira exceção');
  assert.deepEqual(written, ['[processo] Promessa rejeitada sem tratamento: ' + describe(error)]);
  for (let n = 0; n < 3; n++) assert.doesNotThrow(() => fake.emit('uncaughtException', error));
  assert.deepEqual(written.slice(1), [exception, exception, exception, '[processo] Falhas repetidas: o app pode estar instável. Reinicie o app.']);
  time = 61_000;
  fake.emit('uncaughtException', error);
  assert.deepEqual(written.slice(5), [exception], 'um minuto depois, uma exceção isolada volta a só registrar');
  // Um erro cuja pilha lança ao ser lida: o ouvinte continua de pé e ainda registra a falha.
  const hostile = Object.defineProperty({}, 'stack', { get() { throw new Error('stack quebrado'); } });
  assert.doesNotThrow(() => fake.emit('uncaughtException', hostile));
  assert.doesNotThrow(() => fake.emit('unhandledRejection', hostile));
  assert.deepEqual(written.slice(6), ['[processo] Exceção não capturada: {}', '[processo] Promessa rejeitada sem tratamento: {}']);
});

test('o processo principal registra início, fim e as falhas do app, das contas e das atualizações', () => {
  const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
  assert.match(main, /createAppLog\(\{ dir: path\.join\(app\.getPath\('userData'\), 'logs'\), fs,/);
  for (const wiring of ["appLog.info('app', 'Início", "process.on('uncaughtException'", "process.on('unhandledRejection'", "process.on('exit', () => appLog.info('app', 'Fim'))",
    "app.on('render-process-gone'", "app.on('child-process-gone'", "'código ' + code", "log: (kind, text, detail) => appLog",
    "onError: error => appLog.error('atualizacao'", "appLog.error('preferencias'"]) assert.ok(main.includes(wiring), wiring);
  assert.doesNotMatch(main, /appLog\.\w+\([^\n]*config\.names/, 'o nome escolhido para a conta nunca vai ao registro');
  assert.doesNotMatch(main.match(/function state\(\) \{[\s\S]*?\n\}\n/)[0], /appLog/, 'o estado público não carrega o registro');
});

test('os comandos do registro chegam só pela interface principal, sem valor e depois da conferência de origem', () => {
  const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
  const start = main.indexOf('if (LOG_COMMANDS.includes(command)) {');
  assert.ok(start > 0);
  assert.ok(main.indexOf("throw new Error('Origem inválida')") < start, 'a origem é conferida antes');
  const block = main.slice(start, main.indexOf('\n      }\n', start));
  assert.match(block, /if \(!allowed\('ui', command, value\)\) throw new Error\('Comando inválido'\);\s+if \(command === 'log-open-folder'\)/, 'valida antes de executar');
  assert.match(block, /shell\.openPath\(appLog\.folder\)/);
  assert.match(block, /appLog\.clear\(\)/);
  assert.match(block, /return appLog\.read\(150\)\.join\('\\n'\)/);
});
