// Gera fixtures/problem_report.json rodando src/problem-report.js com dados inventados.
// `casos`: saída igual. `hostis`: textos com dado sensível; `js` guarda o que o original faz (às vezes deixa passar)
// e o teste Rust exige que nenhum `segredo` apareça na saída dele.
'use strict';
process.env.TZ = 'America/Sao_Paulo';
const path = require('node:path');
const { sorteio, gravar } = require('./gerar-comum.cjs');
const { buildProblemReport, pulseLabel } = require('../../../../src/problem-report');
const r = sorteio(1225), B = '\\';
const AGORA = Date.parse('2026-12-12T01:59:00.123-03:00');
const lixo = () => r.um([null, true, false, 0, -1, 1.5, '', 'x', [], {}, ['grid'], 1e300, '9'.repeat(60)]);
const talvez = (o, k, v) => { if (!r.chance(0.1)) o[k] = r.chance(0.12) ? lixo() : v; };
const HOMES = ['C:\\Users\\Ana Maria', 'D:\\Perfis\\João da Silva', '/home/ana', 'D:/Perfis/ana.b+c', '\\\\srv\\perfis\\ÉRICA', '', 'C:\\', '/home/', 'pasta', 'C:\\Users\\Ana\\', '//x', 'E:\\a:b'];
const NOMES = ['Conta 1', 'conta12', 'Conta 123', 'DarkSlayer', 'Farm', 'a.b', 'C+d', 'ß', 'Straße', 'ÉRICA', 'x', 'Σίσυφος', 'Ana', 'Ana Maria', '日本', '😀', '😀x', '(z)', 'nível', '  espaço  ', 'ſir', 'K9'];
const PALAVRAS = ['DARKSLAYER', 'darkslayer', 'Farming', 'surtofarm', 'farm', 'a.b', 'aXb', 'c+D', 'STRASSE', 'STRAẞE', 'straße', 'érica', 'e\u0301rica', 'ana', 'ANA MARIA', 'Ana\u0301', '日本', '日本語', '😀', '😀x', '😀xy',
  '(z)', 'NÍVEL', 'σίσυφοσ', 'espaço', 'conta 1', 'Sir', 'k9', '\u212a9', '_farm', 'farm_', 'farm-x', 'farmⒶ', 'Ⓐfarm', 'login', 'erro', '<usuario>\\AppData', '<Usuario>', 'C:\\Users\\Beto Lima\\x.js:10', 'c:/users/bia/y',
  'C:\\Users\\', 'C:\\UsersX\\a\\b', 'D:\\Perfis\\João da Silva\\AppData\\x', 'd:/perfis/joão da silva/z', '/home/ana/.config', '/home/anabela/x', '\\\\srv/perfis\\érica\\q', 'D:/Perfis/ana.b+c/w', 'http://a.b/c?d=e',
  'senha=abc', 'token: xyz123', 'a@b.com', '[Bloqueio]', '\u200b', '\n', '\t', 'x'.repeat(300), '…', '×'];
const conta = i => {
  if (r.chance(0.04)) return lixo();
  const c = {}; talvez(c, 'number', i + 1); talvez(c, 'inMode', !r.chance(0.1)); talvez(c, 'on', !r.chance(0.2)); talvez(c, 'pageProblem', r.chance(0.1));
  talvez(c, 'game', r.chance(0.15) ? null : { problem: r.um([null, '', ' ', 'parou', 3]), slow: r.um([true, false, 1]), place: r.um(['hunt', 'casa', null]) });
  talvez(c, 'readMs', r.um([0, 999, 1000, 59999, 60000, 3599999, 3600000, 3660000, 7.5e6, 1e12, -5])); talvez(c, 'rates', r.um([[0, 0], [null, 5], [-1, null, 5], [], null])); talvez(c, 'visible', r.chance(0.5));
  c.name = 'NOME-NAO-SAI'; c.nick = 'NICK-NAO-SAI';
  return c;
};
const dados = () => {
  const d = {};
  talvez(d, 'app', { version: r.um(['1.4.0', '1.4.0-beta.2', '1.4', '1.2.3.4+x', '1.2.3-', '1.2.3-ação', ' 1.0.0 ', '1.2.3.4.5', '1..2']), electron: '44.13.2' });
  talvez(d, 'os', { platform: r.um(['win32', 'linux', 'darwin', 'toString', 'sunos']), release: r.um(['10.0.26100', '', 'a b', 'x'.repeat(41), '6.1-x_y']), arch: r.um(['x64', 'arm64', 'z80', ['x64']]) });
  talvez(d, 'memory', { total: r.um([17080737792, 2 ** 30 / 4, 2 ** 30 * 0.75, 2 ** 30 * 1.05, 2 ** 30 * 2.25, 2 ** 50, 2 ** 50 + 1024, 1, 0, 2 ** 30 * 8]) });
  talvez(d, 'accountCount', r.inteiro(1, 4)); talvez(d, 'accounts', Array.from({ length: r.inteiro(0, 4) }, (_, i) => conta(i)));
  talvez(d, 'performance', { light: r.um([true, false, null]), economy: r.um([true, false, 1]), view: r.um(['grid', 'colunas', 'foco', 'toString', ['foco'], null]) });
  talvez(d, 'window', { width: r.um([1920, 0, 10.5]), height: 1032, maximized: r.chance(0.5) });
  talvez(d, 'private', Array.from({ length: r.inteiro(0, 6) }, () => r.chance(0.06) ? lixo() : r.um(NOMES)));
  if (r.chance(0.7)) d.home = r.um(HOMES);
  talvez(d, 'log', Array.from({ length: r.chance(0.06) ? 60 : r.inteiro(0, 6) }, () => r.chance(0.05) ? lixo() : '2026 [info] [app] ' + Array.from({ length: r.inteiro(0, 6) }, () => r.um(PALAVRAS)).join(r.um([' ', ' ', '', ', ']))));
  if (r.chance(0.4)) d.diagnostics = r.um([['Opções', '', 'Conta 1: x'], null, [], [null, 0, 'a  b', 7, true, ['p', null], {}], 'ab', 5, {}, true]);
  return d;
};
// Onde o Rust difere de propósito nas linhas do registro, decidido só pela entrada: uma pasta de usuário seguida
// de outro caminho na mesma linha, ou o nome da pasta do perfil depois de uma barra, em qualquer lugar.
const ENGOLE = /[a-z]:[\\/]+users[\\/]+[^\\/<>"|?*\u0000-\u001f]*?(?:[a-z]:[\\/]|[a-z][a-z0-9+.-]*:\/\/)/i;
const maisFechado = d => {
  const nome = typeof d?.home === 'string' ? d.home.trim().split(/[\\/]/).filter(Boolean).at(-1) : undefined;
  const pasta = nome && nome.length > 1 ? new RegExp('[\\\\/]' + nome.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&') + '(?![\\p{L}\\p{N}])', 'iu') : null;
  return Array.isArray(d?.log) && d.log.some(l => typeof l === 'string' && (ENGOLE.test(l) || pasta?.test(l.replace(/\u200b/g, ''))));
};
const casos = [];
for (const d of [null, {}, [], 'x', 5]) casos.push({ d, agora: AGORA, js: buildProblemReport(d === null ? { now: () => AGORA } : { ...d, now: () => AGORA }) });
for (let i = 0; i < 900; i++) {
  const d = dados(), agora = r.chance(0.05) ? null : AGORA;
  casos.push({ d, agora, js: buildProblemReport({ ...d, now: () => { if (agora === null) throw Error(); return agora; } }), ...(maisFechado(d) ? { fechado: true } : {}) });
}
const rotulos = [];
for (let i = 0; i < 80; i++) { const c = conta(i % 4); let js; try { js = pulseLabel(c); } catch { continue; } if (c && typeof c === 'object') rotulos.push({ c, js }); }

const hostis = [];
const h = (nome, linha, segredos, extra = {}) => {
  const d = { log: ['2026 [erro] [app] ' + linha], ...extra };
  hostis.push({ nome, d, segredos, js: buildProblemReport({ ...d, now: () => AGORA }) });
};
const joao = { home: 'D:\\Perfis\\Zacarias' };
h('perfil seguido de frase', 'falha em D:\\Perfis\\Zacarias ao abrir', ['acarias'], joao);
h('perfil seguido de vírgula', 'em D:\\Perfis\\Zacarias, depois C:\\x\\y', ['acarias'], joao);
h('perfil entre parênteses', '(D:/perfis/ZACARIAS) fim', ['acarias', 'ACARIAS'], joao);
h('perfil com ponto final', 'pasta D:\\Perfis\\Zacarias.', ['acarias'], joao);
h('perfil entre aspas simples', "abrir 'D:\\Perfis\\Zacarias'", ['acarias'], joao);
h('perfil seguido de outra pasta na frase', 'D:\\Perfis\\Zacarias e /x/y', ['acarias'], joao);
h('perfil com invisível no meio', 'em D:\\Per\u200bfis\\Zaca\u00adrias\\x', ['acarias'], joao);
h('perfil Linux na frase', 'ENOENT /home/zacarias: não abre', ['acarias'], { home: '/home/zacarias' });
h('usuário do Windows com invisível', 'em C:\\Us\u200bers\\Zacarias\\x', ['acarias']);
h('usuário do Windows com quebra de linha', 'em C:\\Users\\Zacarias\n    at x', ['acarias']);
h('nick com espaço duplo', 'perfil de Zaca  Rias caiu', ['Rias', 'Zaca'], { private: ['Zaca  Rias'] });
h('nick com invisível', 'nick Zaca\u200brias caiu', ['acarias'], { private: ['Zaca\u200brias'] });
h('nick com tabulação', 'nick Zaca\trias caiu', ['rias'], { private: ['Zaca\trias'] });
h('nick com expressão regular', 'nick .*(Zaca)+$ caiu', ['Zaca'], { private: ['.*(Zaca)+$'] });
h('nick em outra caixa', 'nick ZACARIAS e zacarias', ['acarias', 'ACARIAS'], { private: ['Zacarias'] });
h('e-mail, senha e token', 'zacarias@mail.com senha="abre sesamo" token=q1w2e3 Authorization: Bearer abcdefgh1234', ['acarias', 'mail.com', 'sesamo', 'q1w2e3', 'abcdefgh']);
h('cookie e endereço', 'https://ana:segredo@pokeidle.io/conta/zacarias?token=q1w2e3 Cookie: sid=zzz9', ['segredo', 'acarias', 'q1w2e3', 'zzz9', 'ana:']);
h('hash longo', 'chave 5f4dcc3b5aa765d61d8327deb882cf99 fim', ['5f4dcc3b']);
h('cifrado do cofre', 'valor enc:AAAABBBB fim', ['AAAABBBB']);
h('dados de conta fora do contrato', 'ok', ['Zacarias', 'zaca@mail.com'], { accounts: [{ number: 1, on: true, name: 'Zacarias', nick: 'Zacarias', email: 'zaca@mail.com' }], config: { names: ['Zacarias'] } });
h('diagnóstico com dado sensível', 'ok', ['mail.com', 'q1w2e3', 'acarias'], { diagnostics: ['zaca@mail.com token=q1w2e3', 'C:\\Users\\Zacarias\\x'] });
h('campos do sistema hostis', 'ok', ['acarias'], { app: { version: 'Zacarias' }, os: { platform: 'win32', release: 'C:\\Users\\Zacarias', arch: 'zacarias' }, performance: { view: 'zacarias' }, window: { width: 'zacarias' } });
// Achados da pré-revisão de 25/12.
h('perfil seguido de frase com barra adiante', 'falha em D:\\Perfis\\Zacarias ao ler config/app.json', ['acarias'], joao);
h('perfil seguido de e/ou', 'D:\\Perfis\\Zacarias e/ou outra pasta', ['acarias'], joao);
h('perfil seguido de endereço', 'D:\\Perfis\\Zacarias - ver http://x.y/z', ['acarias'], joao);
h('perfil com espaço duplo já junto no registro', 'open D:\\Perfis\\Zaca Rias\\x', ['Zaca', 'Rias'], { home: 'D:\\Perfis\\Zaca  Rias' });
h('perfil com espaço duplo como é', 'open D:\\Perfis\\Zaca  Rias\\x', ['Zaca', 'Rias'], { home: 'D:\\Perfis\\Zaca  Rias' });
h('perfil com invisível no nome', 'open D:\\Perfis\\Zacarias\\x', ['acarias'], { home: 'D:\\Perfis\\Zaca\u200brias' });
h('perfil em JSON', JSON.stringify({ caminho: 'D:\\Perfis\\Zacarias\\x' }), ['acarias'], joao);
h('perfil em JSON dentro de JSON', JSON.stringify(JSON.stringify({ caminho: 'D:\\Perfis\\Zacarias\\x' })), ['acarias'], joao);
h('perfil de rede em JSON', JSON.stringify({ caminho: '\\\\srv\\perfis\\Zacarias\\x' }), ['acarias'], { home: '\\\\srv\\perfis\\Zacarias' });
h('usuário do Windows em JSON', JSON.stringify({ caminho: 'C:\\Users\\Zacarias\\x' }), ['acarias']);
h('usuário do Windows em JSON, com home', JSON.stringify({ caminho: 'C:\\Users\\Zacarias\\x' }), ['acarias'], { home: 'C:\\Users\\Zacarias' });
h('usuário do Windows em JSON com invisível', JSON.stringify({ caminho: 'C:\\Us\u200bers\\Zacarias\\x' }), ['acarias']);
h('usuário do Windows em JSON no diagnóstico', 'ok', ['acarias'], { diagnostics: [JSON.stringify('C:\\Users\\Zacarias\\x')] });
h('perfil no diagnóstico', 'ok', ['acarias'], { ...joao, diagnostics: ['D:\\Perfis\\Zacarias\\x'] });
h('perfil cortado pelo limite do registro', 'x em D:\\Perfis\\Zacar…', ['Zacar'], joao);
h('nick cortado pelo limite do registro', 'perfil de Zacar…', ['Zacar'], { private: ['Zacarias'] });
h('perfil em endereço de arquivo', 'at file:///D:/Perfis/Zac%C3%A1%20Rias/app/x.js:1:2', ['Zac', 'Rias'], { home: 'D:\\Perfis\\Zacá Rias' });
h('perfil informado com barra no fim', 'em D:\\Perfis\\Zacarias\\x', ['acarias'], { home: 'D:\\Perfis\\Zacarias\\' });
h('perfil do Linux com barra no fim', 'em /home/zacarias/x', ['acarias'], { home: '/home/zacarias/' });
// Revisão do Omega de 25/12: a primeira pasta levava junto a unidade da segunda.
const zac = { home: 'C:\\Users\\Zacarias' };
h('duas pastas', 'erro C:\\Users\\Public e C:\\Users\\Zacarias\\x', ['Zacarias'], zac);
h('duas pastas sem home', 'erro C:\\Users\\Public e C:\\Users\\Zacarias\\x', ['Zacarias']);
h('duas pastas, a segunda fora de C:\\Users', 'erro C:\\Users\\Public e D:\\Perfis\\Zacarias\\x', ['Zacarias'], joao);
h('uma pasta', 'erro C:\\Users\\Zacarias\\x', ['Zacarias'], zac);
h('já filtrada', 'erro <usuario>\\Users\\Zacarias\\x', ['Zacarias'], zac);
h('já filtrada, de outra pessoa', 'erro <usuario>\\Users\\Zacarias\\x', ['Zacarias']);
h('já filtrada, fora de C:\\Users', 'erro <usuario>\\Perfis\\Zacarias\\x', ['Zacarias'], joao);
h('perfil de rede em endereço', 'erro file://server/Perfis/Zacarias/x', ['Zacarias'], { home: '\\\\server\\Perfis\\Zacarias' });
h('endereço depois da pasta', 'erro C:\\Users\\Public e https://site.example/conta/Zacarias?token=q1w2e3', ['Zacarias', 'q1w2e3'], zac);
h('caminho do endereço depois da pasta', 'erro C:\\Users\\Public e https://site.example/cofre/segredinho', ['segredinho'], zac);
h('endereço de arquivo com espaço, já filtrado', 'erro file:// Rias/x', ['Rias'], { home: 'D:\\Perfis\\Zaca Rias' });
h('nick de um emoji', 'nick 😀 caiu', ['😀'], { private: ['😀'] });
h('nick no diagnóstico', 'ok', ['Zacarias'], { private: ['Zacarias'], diagnostics: ['Conta Zacarias caiu'] });
h('outra pasta com o nome e sublinhado', 'erro D:\\Perfis\\Zacarias_bak\\x', ['Zacarias'], joao);
const vazam = hostis.filter(c => c.segredos.some(s => c.js.includes(s))).map(c => c.nome);
console.log('mais fechados: ' + casos.filter(c => c.fechado).length);
console.log('o original deixa passar: ' + vazam.join('; '));
gravar(path.join(__dirname, 'fixtures'), 'problem_report', { fuso: -180, casos, rotulos, hostis });
