// Nome da pasta do usuário do Windows e apelido: não podem sair no relatório de problema nem, no caso da pasta, ficar no registro gravado
// no PC. Só dados inventados. As entradas passam pelo caminho real: app-log.js grava em um disco de mentira e problem-report.js lê.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createAppLog, sanitize } = require('../src/app-log');
const { profileFolder } = require('../src/personal-folders');
const { buildProblemReport } = require('../src/problem-report');

const DIR = path.join(path.sep, 'dados', 'logs'), FILE = path.join(DIR, 'app.log');
const ZW = String.fromCharCode(0x200b), FILLER = String.fromCharCode(0x3164), CUT = String.fromCharCode(0x2026);
function fakeDisk() {
  const files = new Map();
  return { files, mkdirSync() {}, appendFileSync: (name, text) => files.set(name, (files.get(name) ?? '') + text),
    readFileSync: name => { if (!files.has(name)) throw new Error('ENOENT'); return files.get(name); },
    statSync: () => ({ size: 0 }), renameSync() {}, rmSync() {} };
}
// O que o registro grava no disco para esta mensagem.
function stored(message, home) {
  const disk = fakeDisk();
  createAppLog({ dir: DIR, fs: disk, now: () => 0, stamp: () => '2026', home: () => home }).error('app', message);
  return disk.files.get(FILE).trimEnd();
}
// A linha do relatório para uma linha de registro como ela está (pode ter sido gravada por uma versão anterior).
const reported = (line, data = {}) => buildProblemReport({ ...data, log: [line], now: () => 0 }).split('\n').find(item => item.includes('[erro]')) ?? '';
const raw = message => '2026 [erro] [app] ' + message;
const leaks = (text, parts) => parts.some(part => text.toLowerCase().includes(part));
const sample = list => list.length + ' vazamento(s): ' + JSON.stringify(list.slice(0, 12), null, 1);

// Cada caso: nome, mensagem, pedaços que não podem sobrar (em minúsculas) e os dados que só o processo principal conhece.
const D = { home: 'D:\\Perfis\\Zacarias' }, C = { home: 'C:\\Users\\Zacarias' }, SPACED = { home: 'D:\\Perfis\\Zaca  Rias' };
const FOLDERS = [
  ['pasta padrão', 'em C:\\Users\\Zacarias\\x', ['zacarias'], C],
  ['duas pastas na linha', 'erro C:\\Users\\Public e C:\\Users\\Zacarias\\x', ['zacarias'], C],
  ['duas pastas, sem saber a do perfil', 'erro C:\\Users\\Public e C:\\Users\\Zacarias\\x', ['zacarias'], {}],
  ['três pastas coladas', 'C:\\Users\\Beto;C:\\Users\\Zaca Rias,C:/Users/Ana Lima/x', ['beto', 'zaca', 'rias', 'ana', 'lima'], {}],
  ['duas pastas, a segunda fora de C:\\Users', 'erro C:\\Users\\Public e D:\\Perfis\\Zacarias\\x', ['zacarias'], D],
  ['barras dobradas (JSON)', JSON.stringify({ caminho: 'C:\\Users\\Zacarias\\x' }), ['zacarias'], {}],
  ['JSON dentro de JSON', JSON.stringify(JSON.stringify({ caminho: 'C:\\Users\\Zaca Rias\\x' })), ['zaca', 'rias'], {}],
  ['barras dobradas fora de C:\\Users', JSON.stringify({ caminho: 'D:\\Perfis\\Zacarias\\x' }), ['zacarias'], D],
  ['endereço de arquivo', 'at file:///C:/Users/Zacarias/app/x.js:1:2', ['zacarias'], {}],
  ['endereço de arquivo com espaço de verdade', 'at file:///C:/Users/Zaca Rias/app/x.js:1:2', ['zaca', 'rias'], {}],
  ['endereço de arquivo com espaço, fora de C:\\Users', 'at file:///D:/Perfis/Zaca Rias/app/x.js', ['zaca', 'rias'], SPACED],
  ['endereço de rede com espaço', 'at file://srv/Users/Zaca Rias/x', ['zaca', 'rias'], {}],
  ['caminho com %20 sem o file:', 'em D:/Perfis/Zac%C3%A1%20Rias/x', ['zac', 'rias'], { home: 'D:\\Perfis\\Zacá Rias' }],
  ['espaço duplo no nome', 'open D:\\Perfis\\Zaca  Rias\\x', ['zaca', 'rias'], SPACED],
  ['tabulação no nome', 'open D:\\Perfis\\Zaca\tRias\\x', ['zaca', 'rias'], SPACED],
  ['invisível no meio do caminho', 'em C:\\Us' + ZW + 'ers\\Zaca' + ZW + 'rias\\x', ['zaca', 'rias'], {}],
  ['invisível só na pasta informada', 'em D:\\Perfis\\Zacarias\\x', ['zacarias'], { home: 'D:\\Perfis\\Zaca' + ZW + 'rias' }],
  ['invisível fora do comum (Hangul)', 'em D:\\Perfis\\Zaca' + FILLER + 'rias\\x', ['zaca', 'rias'], D],
  ['acento em caractere separado', 'em D:\\Perfis\\Zaca\u0301rias\\x', ['zac', 'rias'], { home: 'D:\\Perfis\\Zacárias' }],
  ['pasta no fim da frase', 'falha em D:\\Perfis\\Zacarias ao ler config/app.json', ['zacarias'], D],
  ['pasta seguida de e/ou', 'D:\\Perfis\\Zacarias e/ou outra', ['zacarias'], D],
  ['entre aspas', "EPERM: operation not permitted, scandir 'D:\\Perfis\\Zacarias'", ['zacarias'], D],
  ['outra unidade', 'em E:\\copia\\Zacarias\\x', ['zacarias'], D],
  ['caminho relativo', 'em Zacarias\\AppData\\x e ..\\Zacarias\\y', ['zacarias'], D],
  ['Users sem a unidade', 'em \\Users\\Zaca Rias\\x e Users\\Beto\\y', ['zaca', 'rias', 'beto'], {}],
  ['pasta depois de palavra de segredo', 'key=C:\\Users\\Zaca Rias\\x', ['zaca', 'rias'], {}],
  ['pasta de rede', 'em \\\\srv\\perfis\\Zacarias\\x', ['zacarias'], { home: '\\\\srv\\perfis\\Zacarias' }],
  ['pasta informada com barra no fim', 'em D:\\Perfis\\Zacarias\\x', ['zacarias'], { home: 'D:\\Perfis\\Zacarias\\' }],
  ['endereço depois da pasta', 'C:\\Users\\Public e https://site.example/cofre/zacarias?token=q1w2e3', ['zacarias', 'q1w2e3'], {}],
  ['pasta de usuário no caminho do endereço', 'GET https://example.org/C:/Users/Ana/game?code=abc123', ['ana', 'abc123'], {}]
];

test('endereço da internet com pasta do usuário no caminho é encurtado até o servidor, sem sobrar caminho nem consulta', () => {
  for (const [message, data, expected] of [
    ['https://example.org/C:/Users/Ana/game?code=abc123', {}, 'https://example.org'],
    ['veja https://example.org/C:/Users/Ana/game?code=abc123 fim', {}, 'veja https://example.org fim'],
    ['(https://example.org/c:/users/Beto Lima/x?token=segredo).', {}, '(https://example.org).'],
    ['https://example.org/D:/Perfis/Zaca Rias/game?code=abc123', SPACED, 'https://example.org'],
    ['já gravado: https://example.org<usuario>/game?code=abc123', {}, 'já gravado: https://example.org']
  ]) {
    const folder = profileFolder(data.home);
    assert.equal(sanitize(message, 500, folder), expected, 'sanitize: ' + message);
    const line = stored(message, data.home);
    assert.equal(line, raw(expected), 'registro: ' + message);
  }
});

test('o registro gravado no PC não guarda o nome da pasta do usuário', () => {
  const failed = FOLDERS.filter(([, message, parts, data]) => leaks(stored(message, data.home), parts)).map(([name, message, , data]) => name + ' => ' + stored(message, data.home));
  assert.deepEqual(failed, [], sample(failed));
});

test('o relatório não leva o nome da pasta: nem da linha nova, nem de uma gravada sem este filtro', () => {
  const failed = [];
  for (const [name, message, parts, data] of FOLDERS) {
    for (const line of [raw(message), stored(message, data.home), stored(message)]) {
      const out = reported(line, data);
      assert.ok(out, name + ': a linha entrou no relatório');
      if (leaks(out, parts)) failed.push(name + ' => ' + out);
    }
  }
  assert.deepEqual(failed, [], sample(failed));
});

test('linha que uma versão anterior já gravou pela metade também sai limpa', () => {
  for (const [line, parts, data] of [
    ['erro <usuario>\\Users\\Zacarias\\x', ['zacarias'], {}],
    ['erro <usuario>\\Perfis\\Zacarias\\x', ['zacarias'], D],
    ['erro file:// Rias/x', ['rias'], SPACED],
    ['erro https://a.example Rias/x', ['rias'], SPACED],
    ['erro <usuario>// Rias/x', ['rias'], SPACED],
    ['key=<oculto> Rias\\x', ['rias'], SPACED],
    ['x em D:\\Perfis\\Zacar' + CUT, ['zacar'], D],
    ['x em D:\\Perfis\\Zaca ' + CUT, ['zaca'], SPACED]
  ]) assert.ok(!leaks(reported(raw(line), data), parts), line + ' => ' + reported(raw(line), data));
});

test('apelido e nome escolhido somem com espaço duplo, tabulação, invisível, acento separado, corte do registro e em pedaços do filtro', () => {
  const failed = [];
  for (const [nick, message, parts] of [
    ['Zaca  Rias', 'Conta Zaca  Rias caiu', ['zaca', 'rias']],
    ['Zaca  Rias', 'Conta Zaca Rias caiu', ['zaca', 'rias']],
    ['Zaca\tRias', 'Conta Zaca\tRias caiu', ['zaca', 'rias']],
    ['Zaca' + ZW + 'rias', 'Conta Zaca' + ZW + 'rias caiu', ['zaca', 'rias']],
    ['Zacarias', 'Conta Za' + ZW + 'carias caiu', ['carias']],
    ['Zaca' + FILLER + 'rias', 'Conta Zacarias caiu', ['zacarias']],
    ['Zacári', 'Conta Zaca\u0301ri caiu', ['zac']],
    ['Zaca\u0301ri', 'Conta ZACÁRI caiu', ['zac']],
    ['ZACARIAS I', 'conta zacarias ı caiu', ['zacarias']],
    ['ZACARİAS', 'sessao-hunt:' + 'ZACARİAS'.toLowerCase() + ' caiu', ['zacar']],
    ['Zacarias', 'perfil de Zacar' + CUT, ['zacar']],
    ['Zaca Rias', 'perfil de Zaca ' + CUT, ['zaca']],
    ['zaca@mail.com rias', 'conta zaca@mail.com rias caiu', ['zaca', 'rias']],
    ['.*(Zaca)+$', 'nick .*(Zaca)+$ caiu', ['zaca']],
    ['Zacarias' + String.fromCharCode(0xd83d), 'nick Zacarias' + String.fromCharCode(0xfffd) + ' caiu', ['zacarias']]
  ]) for (const line of [raw(message), stored(message)]) { const out = reported(line, { private: [nick] }); if (!out || leaks(out, parts)) failed.push(message + ' => ' + out); }
  assert.deepEqual(failed, [], sample(failed));
  assert.equal(reported(raw('conta Conta e oculto'), { private: ['Conta', 'oculto'] }), raw('<conta> <conta> e <conta>'), 'apelido igual a uma marca do filtro não estraga a marca');
});

test('as linhas de diagnóstico passam pela mesma limpeza', () => {
  const out = buildProblemReport({ ...D, private: ['Zé  Nick'], diagnostics: ['Conta Zé Nick caiu', '', 'D:\\Perfis\\Zacarias\\x'], now: () => 0 });
  assert.ok(!leaks(out, ['nick', 'zacarias']), out);
  assert.match(out, /\nConta <conta> caiu\n\n%USERPROFILE%\\x\n/);
});

test('o que ajuda no diagnóstico continua, e outra pasta de nome parecido não é confundida', () => {
  assert.equal(stored(JSON.stringify({ a: 'C:\\Users\\Zacarias\\x', b: 'D:\\Perfis\\Ana\\y' }), 'D:\\Perfis\\Ana'), raw('{"a":"<usuario>\\\\x","b":"<usuario>\\\\y"}'), 'barras dobradas: a pasta inteira vira a marca');
  assert.equal(sanitize('erro C:\\Users\\Public e C:\\Users\\Zaca Rias\\AppData\\x.js:10'), 'erro <usuario> <usuario>\\AppData\\x.js:10', 'o "e" sai junto: o nome da pasta pode ter espaço');
  assert.equal(sanitize('GET https://pokeidle.io/api/users/abc caiu; 3 users/min no site'), 'GET https://pokeidle.io caiu; 3 users/min no site');
  assert.equal(reported(raw('em D:\\Perfis\\Zacarias2\\x e E:\\a\\Zacarias\\y'), D), raw('em D:\\Perfis\\Zacarias2\\x e E:\\a\\<nome>\\y'));
  assert.equal(reported(raw('oi Zacarias'), D), raw('oi Zacarias'), 'limite conhecido: fora de um caminho, o nome da pasta não é reconhecido');
});

test('pasta em qualquer escrita, com qualquer coisa antes e depois: nada escapa do registro nem do relatório', () => {
  const homes = [['C:\\Users\\Zacarias', ['zacarias']], ['C:\\Users\\Zaca  Rias', ['zaca', 'rias']], ['D:\\Perfis\\Zacarias', ['zacarias']], ['D:\\Zacárias Ções', ['zac', 'rias', '%c3%a7', 'ções']],
    ['\\\\srv\\perfis\\Zaca.Rias', ['zaca', 'rias']]];
  const before = ['', 'em ', '(', '"', 'x=', 'key=', '\\\\?\\', 'C:\\Users\\Public e ', 'c:/users/Beto Lima -> ', 'file:///C:/Users/Public, ', 'D:\\Dados;', 'https://a.example/b '];
  const after = ['', '\\', '.', ',', ')', "'", '"', ': não abre', ' fim', ' e/ou x', '\\x y\\z', '\\\\x\\\\y', '\n    at x', ' ao ler C:\\a\\b', ' e D:\\q\\w', CUT, ZW + '\\x', '_bak\\x'];
  const failed = [];
  let count = 0;
  for (const [home, parts] of homes) {
    const joined = home.replace(/\s+/g, ' '), slashes = joined.replaceAll('\\', '/');
    const forms = [home, joined, home.replace(/\s+/g, '\t'), home.toUpperCase(), slashes, home.replaceAll('\\', '\\\\'), joined.replaceAll('\\', '\\\\\\\\'),
      'file:///' + slashes, 'file:///' + encodeURI(slashes), encodeURI(slashes), Array.from(home).join(ZW)];
    for (const form of forms) for (const head of before) for (const tail of after) {
      count++;
      const message = head + form + tail, disk = stored(message, home), all = [...parts, 'beto', 'lima'];
      for (const [where, text] of [['registro', disk], ['relatório', reported(disk, { home })], ['relatório de linha antiga', reported(stored(message), { home })], ['relatório de linha crua', reported(raw(message), { home })]]) {
        if (leaks(text, all)) failed.push(where + ': ' + JSON.stringify(message) + ' => ' + text);
      }
    }
  }
  assert.ok(count > 10000, String(count));
  assert.deepEqual(failed.slice(0, 12), [], sample(failed));
});

test('entrada enorme ou repetitiva não trava o filtro, e limpar de novo não muda nada', () => {
  const start = Date.now();
  for (const piece of ['C:\\Users\\', 'file://', 'a-', 'file:///users/', '\\', ' ', 'users\\a ', 'C:\\Users\\Zaca Rias e ', 'Zacarias\\', 'a:/']) {
    const once = stored(piece.repeat(4000), D.home);
    assert.equal(sanitize(once, 2200), once, JSON.stringify(piece));
  }
  assert.ok(Date.now() - start < 5000, String(Date.now() - start));
});

test('sem conseguir saber a pasta do perfil, o registro continua gravando e escondendo C:\\Users', () => {
  const disk = fakeDisk();
  const log = createAppLog({ dir: DIR, fs: disk, now: () => 0, stamp: () => '2026', home: () => { throw new Error('sem pasta'); } });
  log.error('app', 'em C:\\Users\\Zacarias\\x');
  assert.equal(disk.files.get(FILE), raw('em <usuario>\\x') + '\n');
});

test('no processo principal, o registro recebe a pasta do perfil', () => {
  const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
  const source = main.split('\n').find(line => line.startsWith('const appLog = createAppLog('));
  let options;
  vm.runInNewContext(source, { createAppLog: value => { options = value; }, path, fs, Date, localStamp: () => '', app: { getPath: name => name === 'home' ? D.home : 'pasta' } });
  assert.equal(options.home(), D.home);
});
