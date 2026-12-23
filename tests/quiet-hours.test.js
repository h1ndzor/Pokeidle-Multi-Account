// "Não incomodar" e modo privacidade dos avisos: as regras puras do src/quiet-hours.js, sem Electron, sem disco e sem DOM.
const test = require('node:test');
const assert = require('node:assert/strict');
const q = require('../src/quiet-hours');
const { createGameState } = require('../src/game-watch');

const at = (hour, minute = 0) => new Date(2026, 11, 12, hour, minute); // 12/12/2026 no relógio local de quem roda o teste.
const night = { enabled: true, start: '23:00', end: '07:00' };
const everyMinute = fn => Array.from({ length: 1440 }, (_, minute) => minute).filter(fn);
// Tamanho esperado de uma janela, por outro caminho: quanto o relógio anda do início até o fim, dando a volta se precisar.
const walk = (from, to) => (((to - from) % 1440) + 1440) % 1440;
const shown = value => { try { return String(value); } catch { return Object.prototype.toString.call(value); } }; // Objeto sem conversão em texto não derruba a mensagem do teste.
const BAD_TIMES = [undefined, null, '', ' ', '7:00', '07:0', '24:00', '12:60', '04:00:00', ' 04:00', '04:00 ', '04:00\n', '2300', 'ab:cd', 400, '4', {}, ['04:00'], new String('04:00'), Symbol('04:00'), true];

test('minutos depois da meia-noite: só "HH:MM" com o zero à esquerda', () => {
  assert.deepEqual(['00:00', '00:01', '07:30', '12:00', '23:59'].map(q.minutesOf), [0, 1, 450, 720, 1439]);
  for (const value of BAD_TIMES) assert.equal(q.minutesOf(value), null, String(value));
});

test('janela normal (08:00 às 12:00): silencia das 08:00 até 11:59, com os limites exatos', () => {
  const inside = everyMinute(m => q.inWindow('08:00', '12:00', m));
  assert.deepEqual([inside[0], inside.at(-1), inside.length], [480, 719, 240]);
  for (const m of [479, 720, 0, 1439, 300, 1200]) assert.equal(q.inWindow('08:00', '12:00', m), false, String(m));
  assert.deepEqual([7, 8, 9, 10, 11, 12].map(h => q.inWindow('08:00', '12:00', h * 60)), [false, true, true, true, true, false], 'o início entra, o fim sai');
});

test('janela que atravessa a meia-noite (23:00 às 07:00): silencia 23:00 a 23:59 e 00:00 a 06:59, com os limites exatos', () => {
  const inside = everyMinute(m => q.inWindow('23:00', '07:00', m));
  assert.deepEqual([inside[0], inside[419], inside[420], inside.at(-1), inside.length], [0, 419, 1380, 1439, 480], 'de 00:00 a 06:59 e de 23:00 a 23:59, na ordem do relógio');
  assert.deepEqual([[22, 59], [23, 0], [23, 59], [0, 0], [3, 30], [6, 59], [7, 0], [7, 1], [12, 0]].map(([h, m]) => q.inWindow('23:00', '07:00', h * 60 + m)),
    [false, true, true, true, true, true, false, false, false]);
});

test('janelas que tocam a meia-noite: até 00:00 para à meia-noite; de 00:00 começa à meia-noite', () => {
  assert.deepEqual([everyMinute(m => q.inWindow('22:00', '00:00', m)), everyMinute(m => q.inWindow('00:00', '06:00', m))].map(list => [list[0], list.at(-1), list.length]),
    [[1320, 1439, 120], [0, 359, 360]]);
  assert.equal(q.inWindow('22:00', '00:00', 0), false, '00:00 é o fim: já não silencia');
  assert.equal(q.inWindow('00:00', '06:00', 0), true, '00:00 é o início: já silencia');
});

test('janela de um minuto e janela de quase o dia inteiro', () => {
  assert.deepEqual(everyMinute(m => q.inWindow('03:00', '03:01', m)), [180]);
  assert.deepEqual(everyMinute(m => !q.inWindow('07:00', '06:59', m)), [419], '07:00 às 06:59: só 06:59 fica de fora');
});

test('início igual ao fim não é janela: nunca silencia', () => {
  for (const hour of ['00:00', '12:30', '23:59']) {
    assert.equal(everyMinute(m => q.inWindow(hour, hour, m)).length, 0, hour);
    assert.equal(q.isQuiet({ enabled: true, start: hour, end: hour }, at(23, 30)), false, hour);
  }
});

test('para qualquer janela, entram exatamente os minutos entre o início e o fim no sentido do relógio', () => {
  for (let from = 0; from < 1440; from += 60) for (let to = 0; to < 1440; to += 30) {
    const start = String(from / 60).padStart(2, '0') + ':00', end = String(Math.floor(to / 60)).padStart(2, '0') + ':' + String(to % 60).padStart(2, '0');
    const size = walk(from, to);
    assert.equal(everyMinute(m => q.inWindow(start, end, m)).length, size, start + '–' + end);
    for (const [m, expected] of [[from, size > 0], [(from + size) % 1440, false], [(from + size - 1 + 1440) % 1440, size > 0]]) {
      assert.equal(q.inWindow(start, end, m), expected, start + '–' + end + ' em ' + m);
    }
  }
});

test('horário ou minuto estranho nunca conta como dentro da janela, e nada lança', () => {
  for (const m of [NaN, Infinity, -Infinity, -1, 1440, 600.5, '600', null, undefined, {}, [], Symbol('x'), 10n]) assert.equal(q.inWindow('23:00', '07:00', m), false, String(m));
  for (const bad of BAD_TIMES) {
    assert.equal(q.inWindow(bad, '07:00', 300), false, 'início ' + String(bad));
    assert.equal(q.inWindow('23:00', bad, 300), false, 'fim ' + String(bad));
  }
});

test('isQuiet usa as horas locais do instante recebido: vale à noite e deixa de valer às 07:00', () => {
  assert.deepEqual([[22, 59], [23, 0], [3, 30], [6, 59], [7, 0], [12, 0]].map(([h, m]) => q.isQuiet(night, at(h, m))), [false, true, true, true, false, false]);
  // Duas horas de diferença no instante absoluto, no mesmo horário local: o relógio do computador é o que manda.
  assert.equal(q.isQuiet(night, new Date(at(23, 30).getTime() - 2 * 3600000)), false);
  assert.equal(q.isQuiet(night, new Date(at(23, 30).getTime() + 12 * 3600000)), false);
});

test('desligada, inválida ou sem instante válido, a janela nunca silencia', () => {
  const evening = at(23, 30);
  for (const settings of [null, undefined, 'x', 7, {}, { ...night, enabled: false }, { ...night, enabled: undefined }, { ...night, enabled: 1 }, { ...night, enabled: 'true' },
    { ...night, start: '25:00' }, { ...night, end: 'ab:cd' }, { ...night, start: undefined, end: undefined }]) assert.equal(q.isQuiet(settings, evening), false, String(settings?.enabled));
  for (const date of [undefined, null, new Date(NaN), '2026-12-12T23:30:00', 1797045000000, {}, { getTime: () => NaN }, { getTime() { throw Error('quebrado'); } }]) {
    assert.equal(q.isQuiet(night, date), false);
  }
});

test('exceção: shiny e lendário sempre passam; os outros tipos são silenciados na janela e livres fora dela', () => {
  const evening = at(23, 30), noon = at(12, 0);
  for (const types of [['shiny'], ['lenta', 'shiny'], ['shiny', 'p5', 'quedas'], 'shiny']) assert.equal(q.silences(night, types, evening), false, String(types));
  for (const types of [['p5'], ['quedas'], ['lenta'], ['drop'], ['sniper'], ['reminders'], ['lives'], ['kick'], ['objetivos'], ['torre-dia'], [], undefined, null, 'lenta']) {
    assert.equal(q.silences(night, types, evening), true, String(types));
    assert.equal(q.silences(night, types, noon), false, String(types));
  }
  assert.equal(q.silences({ ...night, enabled: false }, ['quedas'], evening), false);
});

test('a exceção é o tipo que o app usa para shiny e para lendário; P5 e drop, que vêm dos mesmos frames, ficam de fora', () => {
  const g = createGameState();
  g.onFrame(JSON.stringify({ t: 'welcome', estado: { nick: 'Ash', huntSlug: 'x' } }));
  const frame = message => g.onFrame(JSON.stringify(message));
  const shiny = frame({ t: 'batalha', ev: [{ k: 'capturado', pokemon: { nome: 'Pikachu', level: 5, shiny: true } }] });
  const legendary = frame({ t: 'lendario.captura', nick: 'Ash', pokemon: { nome: 'Mew' } });
  const others = [...frame({ t: 'batalha', ev: [{ k: 'capturado', pokemon: { nome: 'Ditto', level: 50, potencia: 5 } }, { k: 'morte', quem: 'selvagem', drops: [{ itemId: 70000, qtd: 1 }] }] }),
    ...frame({ t: 'drop.raro', nick: 'Ash', tipo: 'casa', raridade: 'lendária' })];
  assert.deepEqual([[...shiny, ...legendary].map(e => e.type), [...shiny, ...legendary].map(e => q.silences(night, [e.type], at(23, 30)))], [['shiny', 'shiny'], [false, false]]);
  assert.deepEqual(others.map(e => [e.type, q.silences(night, [e.type], at(23, 30))]), [['p5', true], ['drop', true], ['drop', true]]);
  assert.equal(q.ALWAYS_PASS, 'shiny');
});

test('modo privacidade: o aviso sai com o texto genérico, sem número, nome ou espécie; desligado, sai como veio', () => {
  const title = 'PokeIdle · Conta 3 (Farm)', text = '✨ Shiny capturado: Pikachu Nv 5';
  assert.deepEqual(q.outing(true, title, text), { title: 'PokeIdle Multi', text: 'Aviso de uma conta' });
  const out = JSON.stringify(q.outing(true, title, text));
  for (const leak of ['Conta 3', 'Farm', 'Pikachu', 'Nv 5', '✨', '3']) assert.ok(!out.includes(leak), leak);
  assert.deepEqual(q.outing(false, title, text), { title, text });
  for (const value of [undefined, null, 'true', 1, 'yes', {}, []]) assert.deepEqual(q.outing(value, title, text), { title, text }, 'só true liga: ' + String(value));
  // Sem título nem texto (aviso de teste, por exemplo): também vale.
  assert.deepEqual(q.outing(true, undefined, undefined), { title: 'PokeIdle Multi', text: 'Aviso de uma conta' });
});

test('o texto genérico é sempre um objeto novo e a constante não se deixa alterar', () => {
  const first = q.outing(true, 'a', 'b');
  assert.notEqual(first, q.PRIVATE, 'cópia, nunca a constante');
  first.title = 'mudou'; first.text = 'mudou';
  assert.deepEqual([q.outing(true, 'a', 'b'), q.PRIVATE, Object.isFrozen(q.PRIVATE)], [{ title: 'PokeIdle Multi', text: 'Aviso de uma conta' }, { title: 'PokeIdle Multi', text: 'Aviso de uma conta' }, true]);
});

test('preferência da janela: os dois começam desligados, com a noite padrão', () => {
  assert.deepEqual(q.DEFAULTS, { enabled: false, start: '23:00', end: '07:00' });
  assert.equal(q.DEFAULTS.enabled, false);
  assert.deepEqual([q.quietOf(undefined).enabled, q.privacyOf(undefined)], [false, false]);
});

test('horários inválidos no arquivo viram a janela padrão desligada: sem saber a janela, nada é silenciado', () => {
  assert.deepEqual(q.quietOf({ enabled: true, start: '22:30', end: '05:15' }), { enabled: true, start: '22:30', end: '05:15' });
  assert.deepEqual(q.quietOf({ start: '22:30', end: '05:15' }), { enabled: false, start: '22:30', end: '05:15' }, 'sem a marca de ligado, fica desligada e guarda os horários');
  for (const enabled of [undefined, null, 1, 'true', 'yes', {}, []]) assert.equal(q.quietOf({ enabled, start: '22:30', end: '05:15' }).enabled, false, 'só true liga: ' + String(enabled));
  for (const bad of BAD_TIMES) {
    assert.deepEqual(q.quietOf({ enabled: true, start: bad, end: '05:15' }), { ...q.DEFAULTS }, 'início ' + String(bad));
    assert.deepEqual(q.quietOf({ enabled: true, start: '22:30', end: bad }), { ...q.DEFAULTS }, 'fim ' + String(bad));
  }
  // Só um dos dois é inválido: a janela inteira volta ao padrão (não se mistura um horário válido com um padrão).
  for (const value of [{ enabled: true, start: '22:30' }, { enabled: true, end: '05:15' }, { enabled: true }]) assert.deepEqual(q.quietOf(value), { ...q.DEFAULTS }, JSON.stringify(value));
});

test('janela vazia (início igual ao fim) e valor que não é a preferência também viram o padrão desligado', () => {
  for (const value of [{ enabled: true, start: '07:00', end: '07:00' }, { start: '00:00', end: '00:00' }]) assert.deepEqual(q.quietOf(value), { ...q.DEFAULTS });
  for (const value of [null, undefined, '', '23:00', 7, true, [], ['23:00', '07:00'], () => {}, new Date(), Object.create(null)]) assert.deepEqual(q.quietOf(value), { ...q.DEFAULTS }, shown(value));
  assert.deepEqual(q.quietOf({ enabled: true, start: '23:00', end: '07:00', extra: 'ignorado' }), { enabled: true, start: '23:00', end: '07:00' }, 'o que não é da preferência fica de fora');
});

test('a preferência carregada é uma cópia: não é a constante, não divide objetos com o arquivo e não guarda o objeto recebido', () => {
  const saved = { enabled: true, start: '22:00', end: '06:00' };
  const loaded = q.quietOf(saved);
  assert.notEqual(loaded, saved); assert.notEqual(q.quietOf(null), q.DEFAULTS); assert.notEqual(q.quietOf(null), q.quietOf(null));
  saved.start = '01:00';
  assert.equal(loaded.start, '22:00');
  for (const value of [true, 'yes', 1, null, undefined, {}, new Boolean(true)]) assert.equal(q.privacyOf(value), value === true, String(value));
});

test('objeto hostil não derruba o carregamento: vira o padrão desligado', () => {
  const hostile = new Proxy({}, { get() { throw Error('quebrado'); }, ownKeys() { throw Error('quebrado'); } });
  for (const value of [hostile, { get start() { throw Error('quebrado'); }, end: '07:00' }, { start: '23:00', get end() { throw Error('quebrado'); } }, { start: '23:00', end: '07:00', get enabled() { throw Error('quebrado'); } }]) {
    assert.deepEqual(q.quietOf(value), { ...q.DEFAULTS });
  }
});

test('comando quiet-options: só objeto com as chaves conhecidas e o valor certo em cada uma', () => {
  for (const value of [{ enabled: true }, { enabled: false }, { start: '22:00' }, { end: '06:00' }, { privacy: true }, { privacy: false }, { enabled: true, start: '22:00', end: '06:00', privacy: true }]) {
    assert.equal(q.validOptions(value), true, JSON.stringify(value));
    assert.deepEqual(q.optionsOf(value), value);
  }
  for (const value of [undefined, null, '', 'enabled', 7, true, false, [], ['enabled'], {}, { enabled: 1 }, { enabled: 'true' }, { enabled: null }, { privacy: 'yes' }, { privacy: 0 },
    { other: true }, { enabled: true, extra: 1 }, { enabled: true, start: 2300 }, JSON.parse('{"enabled":true,"__proto__":{"x":1}}'), new Date(), () => {}]) {
    assert.equal(q.validOptions(value), false, JSON.stringify(value) ?? String(value));
    assert.equal(q.optionsOf(value), null);
  }
  for (const bad of BAD_TIMES) assert.equal(q.validOptions({ start: bad }), false, 'start ' + String(bad));
  for (const bad of BAD_TIMES) assert.equal(q.validOptions({ end: bad }), false, 'end ' + String(bad));
});

test('a cópia do comando é simples, não leva o objeto recebido e recusa objeto hostil', () => {
  const value = Object.assign(Object.create({ enabled: true }), { privacy: true });
  const copy = q.optionsOf(value);
  assert.deepEqual(copy, { privacy: true });
  assert.deepEqual([Object.getPrototypeOf(copy), Object.hasOwn(copy, 'enabled'), copy.privacy], [Object.prototype, false, true]);
  assert.equal(q.optionsOf(new Proxy({}, { ownKeys() { throw Error('quebrado'); } })), null);
  assert.equal(q.optionsOf({ get enabled() { throw Error('quebrado'); } }), null);
  assert.equal(q.optionsOf(Object.create({ get enabled() { throw Error('quebrado'); } })), null);
});

test('comando aplicado: só o que veio muda e o resto fica como estava', () => {
  const settings = { quietHours: { enabled: false, start: '23:00', end: '07:00' }, privateAlerts: false };
  assert.deepEqual(q.withOptions(settings, { enabled: true }), { quietHours: { enabled: true, start: '23:00', end: '07:00' }, privateAlerts: false });
  assert.deepEqual(q.withOptions(settings, { start: '22:30' }), { quietHours: { enabled: false, start: '22:30', end: '07:00' }, privateAlerts: false });
  assert.deepEqual(q.withOptions(settings, { end: '06:15' }), { quietHours: { enabled: false, start: '23:00', end: '06:15' }, privateAlerts: false });
  assert.deepEqual(q.withOptions(settings, { privacy: true }), { quietHours: { enabled: false, start: '23:00', end: '07:00' }, privateAlerts: true });
  const on = q.withOptions(settings, { enabled: true, start: '22:00', end: '06:00', privacy: true });
  assert.deepEqual(on, { quietHours: { enabled: true, start: '22:00', end: '06:00' }, privateAlerts: true });
  assert.deepEqual(q.withOptions(on, { enabled: false, privacy: false }), { quietHours: { enabled: false, start: '22:00', end: '06:00' }, privateAlerts: false }, 'desligar não perde os horários');
  // Comando que só fala da janela não desliga a privacidade que estava ligada, nem o contrário.
  assert.deepEqual(q.withOptions({ ...on, quietHours: OFF }, { start: '21:00' }), { quietHours: { enabled: false, start: '21:00', end: '07:00' }, privateAlerts: true });
  assert.deepEqual(q.withOptions(on, { privacy: false }), { quietHours: { enabled: true, start: '22:00', end: '06:00' }, privateAlerts: false });
});

test('comando recusado: valor que não serve ou janela que ficaria vazia (início igual ao fim, mesmo vindo em dois comandos)', () => {
  const settings = { quietHours: { enabled: true, start: '22:00', end: '06:00' }, privateAlerts: true };
  for (const value of [undefined, null, {}, 'enabled', { enabled: 'yes' }, { start: '6:00' }, { privacy: 1 }, { outra: true }]) assert.equal(q.withOptions(settings, value), null, JSON.stringify(value));
  assert.equal(q.withOptions(settings, { start: '06:00' }), null, 'só o início mudou e caiu em cima do fim');
  assert.equal(q.withOptions(settings, { end: '22:00' }), null, 'só o fim mudou e caiu em cima do início');
  assert.equal(q.withOptions(settings, { start: '05:00', end: '05:00' }), null, 'os dois no comando');
});

test('comando aplicado não altera as preferências atuais, não divide objetos com elas e aceita preferência ausente ou inválida', () => {
  const settings = { quietHours: { enabled: false, start: '23:00', end: '07:00' }, privateAlerts: false }, before = structuredClone(settings);
  const next = q.withOptions(settings, { enabled: true, start: '22:00', privacy: true });
  next.quietHours.end = '01:00'; next.privateAlerts = false;
  assert.deepEqual(settings, before);
  assert.notEqual(next.quietHours, settings.quietHours);
  for (const missing of [undefined, null, {}, { quietHours: 'lixo' }, { quietHours: { enabled: true, start: '05:00', end: '05:00' }, privateAlerts: 'sim' }]) {
    assert.deepEqual(q.withOptions(missing, { enabled: true }), { quietHours: { enabled: true, start: '23:00', end: '07:00' }, privateAlerts: false }, JSON.stringify(missing));
  }
});

// Entradas aleatórias e hostis pelas quatro funções que o processo principal usa: nenhuma lança, e o resultado é sempre o esperado.
test('robustez: entradas aleatórias e hostis nunca lançam e nunca devolvem silêncio nem vazamento por engano', () => {
  let seed = 20261212;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const pick = list => list[Math.floor(random() * list.length)];
  const times = ['00:00', '07:00', '23:00', '23:59', '12:30', '6:00', '24:00', '', 2300, null, undefined, true, {}, [], '23:00\n'];
  const junk = [null, undefined, 0, 1, -1, NaN, Infinity, '', 'x', 'Pikachu', true, false, {}, [], () => {}, Symbol('s'), 10n, new Date(NaN), at(23, 30), new Proxy({}, { get() { throw Error('quebrado'); } })];
  const holes = ['shiny', 'p5', 'quedas', undefined, null, 'x', 0, {}, []];
  for (let round = 0; round < 4000; round++) {
    const quiet = pick(junk.concat([{ enabled: pick([true, false, 'true']), start: pick(times), end: pick(times) }]));
    const date = pick(junk), types = pick(holes.concat([holes.slice(0, 3)]));
    const silenced = q.silences(quiet, types, date);
    assert.equal(typeof silenced, 'boolean');
    // Só silencia com a opção ligada de verdade, dentro de uma janela válida e sem shiny nem lendário entre os tipos.
    if (silenced) assert.ok(quiet?.enabled === true && date instanceof Date && Number.isFinite(date.getTime()) && q.inWindow(quiet.start, quiet.end, date.getHours() * 60 + date.getMinutes()) && ![].concat(types).includes('shiny'));
    const out = q.outing(pick(junk), pick(junk), pick(junk));
    assert.ok(out && typeof out === 'object');
    const loaded = q.quietOf(quiet);
    assert.ok(loaded && Object.keys(loaded).length === 3 && (loaded.enabled === false || q.minutesOf(loaded.start) !== q.minutesOf(loaded.end)));
    const value = pick(junk.concat([{ enabled: pick([true, 'true', 1]) }, { start: pick(times), end: pick(times), privacy: pick([true, 1]) }, { lixo: pick(times) }]));
    const next = q.withOptions({ quietHours: quiet, privateAlerts: pick(junk) }, value);
    if (next) assert.ok(Object.keys(next.quietHours).length === 3 && next.quietHours.start !== next.quietHours.end && typeof next.privateAlerts === 'boolean');
  }
});

// A integração no processo principal (src/main.js), com os trechos rodando como estão e o Electron substituído.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { EventEmitter } = require('node:events');
const { createMonitor } = require('../src/monitor');
const { DEFAULT_TYPES } = require('../src/remote-alerts');
const { allowed, QUIET_COMMANDS } = require('../src/command-guard');
const { outing, silences, withOptions } = q;
const mainOf = () => fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
const OFF = { enabled: false, start: '23:00', end: '07:00' }, NIGHT = { enabled: true, start: '23:00', end: '07:00' };
const GENERIC = { title: 'PokeIdle Multi', body: 'Aviso de uma conta' }, GENERIC_LIST = ['PokeIdle Multi', 'Aviso de uma conta'];
// Os objetos e as listas que nascem dentro do trecho executado são de outro contexto do vm: a comparação passa por JSON.
const json = value => JSON.parse(JSON.stringify(value));
// Trecho que vai do texto de início (inclusive) até antes do texto de fim.
function until(main, start, end) {
  const at = main.indexOf(start);
  assert.ok(at > 0, 'falta ' + start);
  const stop = main.indexOf(end, at);
  assert.ok(stop > at, 'falta ' + end);
  return main.slice(at, stop);
}
// Relógio de mentira no lugar do Date do trecho: sem argumento devolve o instante controlado; com argumentos, a data de verdade.
function fakeDate(clock) {
  return class extends Date { constructor(...args) { if (args.length) super(...args); else super(clock.now); } static now() { return clock.now; } };
}
// Página de uma conta com o depurador do jogo, como no teste do vigia.
function fakePage() {
  const dbg = new EventEmitter(), inGame = { inGame: true, taken: false, alert: null, vote: false, nick: 'Ash', session: null, purchases: [] };
  let attached = false;
  Object.assign(dbg, { attach: () => { attached = true; }, isAttached: () => attached, detach: () => { attached = false; }, sendCommand: async () => ({}) });
  const page = { debugger: dbg, isDestroyed: () => false, getURL: () => 'https://pokeidle.io/', executeJavaScript: async () => inGame };
  page.open = () => dbg.emit('message', {}, 'Network.webSocketCreated', { requestId: 'ws1', url: 'wss://pokeidle.io/ws' });
  page.frame = message => dbg.emit('message', {}, 'Network.webSocketFrameReceived', { requestId: 'ws1', response: { opcode: 1, payloadData: JSON.stringify(message) } });
  return page;
}

test('no processo principal, a notificação do Windows de um aviso de conta sai genérica no modo privacidade; os avisos do próprio app e os testes saem como vieram', () => {
  function world({ privateAlerts = false, closing = false, supported = true } = {}) {
    const shown = [], focused = [];
    class Notification { constructor(options) { this.options = options; this.handlers = {}; } on(name, fn) { this.handlers[name] = fn; } show() { shown.push(this); } }
    Notification.isSupported = () => supported;
    const config = { names: ['Principal', 'Farm', 'Conta 3', 'Conta 4'], privateAlerts, accountAlerts: { windows: [true, false, true, true], remote: [true, true, true, true] } };
    const context = { gate: {locked:false}, Notification, notifications: new Set(), closing, config, outing, focused, focusAccount: account => focused.push(account), setTimeout: () => ({ unref() {} }) };
    vm.runInNewContext(until(mainOf(), 'function showNotification(', '  notification.show();\n}') + '  notification.show();\n}\nglobalThis.show = showNotification;', context);
    return { show: context.show, shown, focused, context };
  }
  const UPDATE = 'Versão 1.0.0-beta.7 baixada. Ela instala sozinha quando você fechar o app.', TEST = 'Teste: as notificações do Windows estão funcionando.';
  const plain = world();
  plain.show('Principal', '✨ Shiny capturado: Pikachu Nv 5', 0, true);
  plain.show('PokeIdle Multi', UPDATE);
  plain.show('PokeIdle Multi', TEST);
  assert.deepEqual(json(plain.shown.map(n => n.options)), [{ title: 'Principal', body: '✨ Shiny capturado: Pikachu Nv 5' }, { title: 'PokeIdle Multi', body: UPDATE }, { title: 'PokeIdle Multi', body: TEST }]);
  assert.equal(plain.context.notifications.size, 3, 'ficam guardadas até fechar, para o clique não se perder');
  plain.shown[0].handlers.click();
  assert.deepEqual([plain.focused, plain.context.notifications.size], [[0], 2], 'clicar abre a conta e solta a notificação');
  const locked = world({ privateAlerts: true });
  locked.context.gate.locked = true;
  locked.show('Principal', 'shiny secreto', 0, true);
  assert.deepEqual(json(locked.shown[0].options), { title: 'PokeIdle Multi', body: 'Há uma atualização de atividade no aplicativo.' });
  locked.shown[0].handlers.click();
  assert.deepEqual(locked.focused, [null]);
  const hidden = world({ privateAlerts: true });
  hidden.show('Principal precisa de atenção', 'Página sem responder', 0, true);
  hidden.show('PokeIdle Multi', '🗳 Voto disponível no IdleHub: Principal, Farm.', null, true);
  hidden.show('PokeIdle Multi', UPDATE);
  hidden.show('PokeIdle Multi', TEST);
  assert.deepEqual(json(hidden.shown.map(n => n.options)), [GENERIC, GENERIC, { title: 'PokeIdle Multi', body: UPDATE }, { title: 'PokeIdle Multi', body: TEST }],
    'só o aviso de conta fica genérico: o teste e o aviso do app não têm detalhes de conta');
  assert.ok(!JSON.stringify(hidden.shown.slice(0, 2).map(n => n.options)).includes('Principal'), 'sem nome da conta');
  // Conta com os avisos do Windows desligados, app fechando ou sistema sem notificações: nada sai.
  for (const silent of [world(), world({ closing: true }), world({ supported: false })]) {
    silent.show('Farm', '✨ Shiny capturado: Mew Nv 5', 1, true);
    assert.deepEqual(silent.shown, [], 'conta com o aviso do Windows desligado em "Por conta"');
  }
  for (const blocked of [world({ closing: true }), world({ supported: false })]) {
    blocked.show('Principal', '✨ Shiny capturado: Mew Nv 5', 0, true);
    assert.deepEqual(blocked.shown, [], 'app fechando ou sistema sem notificações');
  }
});

test('ponta a ponta no processo principal: na janela, o aviso fica na Atividade marcado e não sai para o Windows nem para o celular; shiny passa; sem canal ligado, não há marca', async () => {
  const main = mainOf(), monitorCall = until(main, 'const monitor = createMonitor({', '\nconst objectiveAlerts = createObjectiveAlerts(');
  const notify = 'notify: ({ title, body, account }) => showNotification(title, body, account, true),';
  const forward = until(monitorCall, '  forward: ({ account, type, text, fixedTitle, confirmar }, at) => {', '\n  muted:').trim().replace(/,$/, '');
  const muted = until(monitorCall, '  muted: (account, type) =>', '\n});').trim().replace(/,$/, '');
  assert.ok(monitorCall.includes(notify), 'o aviso do vigia é um aviso de conta na notificação do Windows');
  // A notificação do Windows é a de verdade (showNotification do main.js), com a notificação do Electron substituída.
  const clock = { now: at(23, 30).getTime() }, windows = [], phone = [], timers = [], focused = [];
  class Notification { constructor(options) { this.options = options; this.handlers = {}; } on(name, fn) { this.handlers[name] = fn; } show() { windows.push(this); } }
  Notification.isSupported = () => true;
  const config = { names: ['Principal', 'Farm', 'Conta 3', 'Conta 4'], alerts: true, accountAlerts: { windows: [true, true, true, true], remote: [true, true, true, true] },
    notify: { quedas: true, lenta: true, shiny: true, p5: true, drop: true, sniper: false, reminders: true },
    remote: { channel: 'off', secret: '', chat: '', types: { ...DEFAULT_TYPES } }, quietHours: { ...NIGHT }, privateAlerts: false };
  const forwarded = [];
  const mobileHolds = require('../src/mobile-actions').createMobileHolds();
  const context = { gate: {locked:false}, config, silences, outing, mobileHolds, Date: fakeDate(clock), mobile: { forward: row => forwarded.push(row) }, remote: { forward: alert => phone.push(alert) }, Notification, notifications: new Set(), closing: false,
    focused, focusAccount: account => focused.push(account), setTimeout: () => ({ unref() {} }) };
  vm.runInNewContext(until(main, 'function alertChannels(', '\nconst remote = createRemoteAlerts({') + '\n' + until(main, 'function showNotification(', '  notification.show();\n}') +
    '  notification.show();\n}\nglobalThis.wired = {\n' + notify + '\n' + forward + ',\n' + muted + '\n};', context);
  const lines = () => windows.map(n => [n.options.title, n.options.body]);
  const page = fakePage();
  const monitor = createMonitor({ accounts: () => [{ id: 0, wc: page }], label: id => config.names[id], options: () => config, ...context.wired,
    reload: () => {}, memory: () => new Map(), changed: () => {}, now: () => clock.now, at: fn => { timers.push(fn); return timers.length; }, cancel() {} });
  const fire = async () => { while (timers.length) await timers.shift()(); };
  const capture = (nome, extra) => ({ k: 'capturado', pokemon: { nome, level: 5, ...extra } }), drop = { k: 'morte', quem: 'selvagem', drops: [{ itemId: 70000, qtd: 1 }] };
  const frame = ev => page.frame({ t: 'batalha', ev });
  const DROP_TEXT = '🎁 Drop raro: Boss Token';
  const marks = () => monitor.state().recent.map(r => r.silenced === true);
  monitor.attach(0, page); page.open();
  page.frame({ t: 'welcome', estado: { nick: 'Ash', huntSlug: 'rota-1' } });
  // 23:30, com os avisos do Windows ligados: o drop e o P5 ficam só na Atividade; o shiny sai pelos dois canais.
  frame([capture('Pikachu', { shiny: true }), capture('Ditto', { potencia: 5 }), drop]);
  await fire();
  assert.deepEqual([lines(), json(phone.map(alert => [alert.type, alert.title, alert.text]))],
    [[['Principal', '✨ Shiny capturado: Pikachu Nv 5']], [['shiny', 'PokeIdle · Principal', '✨ Shiny capturado: Pikachu Nv 5']]]);
  windows.at(-1).handlers.click();
  assert.deepEqual(focused, [0], 'clicar na notificação abre a conta do aviso, mesmo com o título genérico');
  assert.deepEqual(marks(), [true, true, false]);
  assert.deepEqual(json(forwarded), [{ account: 0, type: 'shiny', at: clock.now }]);
  assert.deepEqual([monitor.state().recent[0].type, monitor.state().recent[0].text], ['drop', DROP_TEXT]);
  // Modo privacidade junto: o shiny continua passando, mas sem nome da conta nem espécie.
  config.privateAlerts = true; clock.now += 60000;
  frame([capture('Mew', { shiny: true }), drop]);
  await fire();
  assert.deepEqual([lines().at(-1), json(phone.at(-1))], [GENERIC_LIST, { type: 'shiny', account: 0, title: 'PokeIdle Multi', text: 'Aviso de uma conta' }]);
  assert.deepEqual(marks(), [true, false, true, true, false]);
  // Meio-dia: tudo volta a sair, com os detalhes de sempre.
  config.privateAlerts = false; clock.now = at(12, 0).getTime();
  frame([drop]);
  await fire();
  assert.deepEqual([lines().at(-1), json(phone.at(-1))], [['Principal', DROP_TEXT], { type: 'drop', account: 0, title: 'PokeIdle · Principal', text: DROP_TEXT }]);
  assert.equal(marks()[0], false);
  // De novo à noite, sem canal que avisaria (Windows e celular desligados): não há o que segurar, e a Atividade não ganha a marca.
  clock.now = at(23, 30).getTime(); config.alerts = false;
  frame([drop]);
  await fire();
  assert.deepEqual([marks()[0], windows.length], [false, 3], 'o Windows está desligado: nada sai por ele');
  // O celular é o único canal ligado: o aviso é segurado e marcado, e o celular não recebe.
  config.remote = { channel: 'telegram', secret: 'enc:' + 'x'.repeat(24), chat: '123456', types: { ...DEFAULT_TYPES } };
  frame([drop]);
  await fire();
  assert.deepEqual([marks()[0], phone.length], [true, 4]);
  context.gate.locked = true;
  config.privateAlerts = true;
  frame([capture('Oculto', { shiny:true }), drop]);
  await fire();
  assert.equal(phone.length, 4, 'nem shiny sai para o celular com o app bloqueado');
  assert.equal(marks()[0], false, 'o canal remoto já pausado não produz marca de silêncio');
  context.gate.locked = false;
  // ...a menos que o tipo esteja desligado lá também.
  config.remote.types.drop = false;
  frame([drop]);
  await fire();
  assert.deepEqual([marks()[0], phone.length], [false, 5], 'sem canal para este tipo, não há marca');
  // Conta com os dois avisos desligados em "Por conta": idem. Com só o do Windows ligado, é segurado e marcado.
  config.remote.types.drop = true; config.accountAlerts.windows = [false, true, true, true]; config.accountAlerts.remote = [false, true, true, true]; config.alerts = true;
  frame([drop]);
  await fire();
  assert.deepEqual([marks()[0], phone.length], [false, 5], 'o envio ao celular é cortado antes do canal: a conta não tem aviso lá');
  // O tipo desligado nas duas opções (Windows e celular desligado): também não há canal, e a Atividade não ganha a marca.
  config.accountAlerts.windows = [true, true, true, true]; config.accountAlerts.remote = [false, true, true, true]; config.remote.channel = 'off'; config.notify.drop = false;
  frame([drop]);
  await fire();
  assert.deepEqual([marks()[0], windows.length], [false, 3]);
  config.notify.drop = true;
  frame([drop]);
  await fire();
  assert.deepEqual([marks()[0], phone.length, windows.length], [true, 5, 3], 'só o Windows ligado: é segurado e marcado, e nada sai para nenhum canal durante a janela');
  // Silêncio temporário do celular: fora da janela, segura os avisos da conta (Windows e celular), mas shiny passa.
  clock.now = at(12, 0).getTime(); config.alerts = true; config.remote.channel = 'telegram';
  config.remote.secret = 'enc:' + 'x'.repeat(24); config.remote.chat = '123456'; config.remote.types = { ...DEFAULT_TYPES };
  config.accountAlerts.windows = [true, true, true, true]; config.accountAlerts.remote = [true, true, true, true]; config.notify.drop = true;
  mobileHolds.mute(0);
  frame([drop]);
  await fire();
  assert.deepEqual([marks()[0], phone.length, windows.length], [true, 5, 3], 'avisos da conta silenciada não saem nem para o Windows nem para o celular');
  config.privateAlerts = false;
  frame([capture('Mew', { shiny: true })]);
  await fire();
  assert.deepEqual([marks()[0], phone.at(-1).type, windows.at(-1).options.body], [false, 'shiny', '✨ Shiny capturado: Mew Nv 5']);
  mobileHolds.unmute(0);
  frame([drop]);
  await fire();
  assert.deepEqual([marks()[0], phone.length, windows.length], [false, 7, 5], 'sem o silêncio, o aviso volta a sair');
});

test('no processo principal, o alerta de saúde da página respeita o "Não incomodar" (fica na Atividade, marcado) e o modo privacidade', () => {
  const text = until(mainOf(), 'notify: message => {\n        if (accounts[i] !== account) return;', '      log: (kind, text, detail) =>').trim().replace(/,$/, '');
  const held = [], shown = [], asked = [], account = {}, accounts = [account];
  const mobileHolds = require('../src/mobile-actions').createMobileHolds();
  let quiet = true;
  const config = { names: ['Principal'], alerts: true, accountAlerts: { windows: [true] } };
  // A decisão de mentira respeita o canal: só segura quando a janela vale (quiet) e o aviso sairia pelo canal recebido.
  const context = { accounts, i: 0, account, config, mobileHolds, quietHolds: (...args) => { asked.push(args); return quiet && args[2]; }, monitor: { held: (...args) => held.push(args) }, showNotification: (...args) => shown.push(args) };
  vm.runInNewContext('globalThis.notify = ({\n' + text + '\n}).notify;', context);
  context.notify('Página sem responder');
  assert.deepEqual([asked, held, shown], [[[0, 'quedas', true, false]], [[0, 'quedas', '⚠️ Página sem responder']], []], 'na janela: só a Atividade, marcado');
  // Conta com o aviso do Windows desligado em "Por conta": não há canal, e a notificação de sempre é chamada (e barrada lá).
  config.accountAlerts.windows = [false];
  context.notify('Rede indisponível no Windows');
  assert.deepEqual([asked.at(-1), held.length, shown], [[0, 'quedas', false, false], 1, [['Principal precisa de atenção', 'Rede indisponível no Windows', 0, true]]]);
  // Sem os alertas do app, o canal do Windows também não contaria.
  config.accountAlerts.windows = [true]; config.alerts = false;
  context.notify('Servidor respondeu HTTP 500');
  assert.deepEqual(asked.at(-1), [0, 'quedas', false, false]);
  // Fora da janela: a notificação de sempre, como aviso de conta.
  config.alerts = true; quiet = false;
  context.notify('Página sem responder');
  assert.deepEqual([held.length, shown.length, shown.at(-1)], [1, 3, ['Principal precisa de atenção', 'Página sem responder', 0, true]]);
  accounts[0] = {}; // A conta já foi fechada ou recriada: o alerta antigo não faz nada.
  context.notify('Página interrompida');
  assert.deepEqual([asked.length, held.length, shown.length], [4, 1, 3]);
  // Silêncio temporário da conta: a saúde também fica só na Atividade, marcada.
  accounts[0] = account; mobileHolds.mute(0);
  context.notify('Página sem responder');
  assert.deepEqual([held.length, shown.length, held.at(-1)], [2, 3, [0, 'quedas', '⚠️ Página sem responder']]);
  mobileHolds.unmute(0);
  context.notify('Página sem responder');
  assert.equal(shown.length, 4);
});

test('no processo principal, o comando do "Não incomodar" e do modo privacidade chega só pela interface principal, grava por save() e desfaz se a gravação falhar', () => {
  const main = mainOf(), start = main.indexOf("else if (command === 'quiet-options') {");
  assert.ok(start > 0);
  assert.ok(main.indexOf("throw new Error('Origem inválida')") < start, 'a origem é conferida antes');
  const block = until(main, "else if (command === 'quiet-options') {", "      else if (command === 'memory-options') {");
  const config = { names: ['A', 'B', 'C', 'D'], quietHours: { ...OFF }, privateAlerts: false };
  const saves = [], pauses = []; let fails = false;
  const context = { allowed, QUIET_COMMANDS, withOptions, config, remote: { pause: () => pauses.push(1) }, save: () => { saves.push(1); if (fails) throw new Error('disco cheio'); } };
  vm.runInNewContext('function run(command, value) {\n  if (command === "state") return "estado";\n' + block + '\n}', context);
  assert.equal(context.run('state', undefined), 'estado', 'outro comando segue o caminho de sempre');
  for (const value of [undefined, null, {}, 'enabled', { enabled: 1 }, { start: '7:00' }, { outra: true }]) assert.throws(() => context.run('quiet-options', value), /Opções inválidas\.$/, JSON.stringify(value) ?? String(value));
  assert.deepEqual([saves.length, config.quietHours, config.privateAlerts], [0, OFF, false], 'comando recusado não grava nem muda nada');
  context.run('quiet-options', { enabled: true });
  assert.deepEqual([config.quietHours, config.privateAlerts, saves.length], [{ ...NIGHT }, false, 1]);
  context.run('quiet-options', { start: '22:30', end: '06:15', privacy: true });
  assert.deepEqual([config.quietHours, config.privateAlerts], [{ enabled: true, start: '22:30', end: '06:15' }, true], 'só o que veio muda');
  assert.deepEqual(pauses, [1], 'mudar a privacidade invalida as pendências da fila de avisos');
  assert.throws(() => context.run('quiet-options', { start: '06:15' }), /O início e o fim não podem ser iguais: a janela ficaria vazia\.$/, 'janela vazia é recusada');
  assert.equal(config.quietHours.start, '22:30');
  fails = true;
  const before = structuredClone({ quietHours: config.quietHours, privateAlerts: config.privateAlerts });
  assert.throws(() => context.run('quiet-options', { enabled: false, privacy: false }), /disco cheio$/, 'o erro da gravação chega à tela');
  assert.deepEqual({ quietHours: config.quietHours, privateAlerts: config.privateAlerts }, before, 'e as duas preferências voltam ao que eram');
  assert.equal(pauses.length, 1, 'gravação que falhou não invalida nada');
});

test('no processo principal, o estado da interface leva a janela (e se vale agora) e a marca de privacidade; o aviso de atualização respeita o "Não incomodar"; os testes não', () => {
  const main = mainOf();
  assert.match(main, /const \{ DEFAULTS: QUIET_DEFAULTS, quietOf, privacyOf, isQuiet, silences, outing, withOptions \} = require\('\.\/quiet-hours'\);\n/);
  assert.match(main, /  quietHours: \{ \.\.\.QUIET_DEFAULTS \}, privateAlerts: false,\n/, 'os dois começam desligados, com a janela padrão do módulo');
  assert.match(main, /  loaded\.quietHours = quietOf\(saved\.quietHours\); loaded\.privateAlerts = privacyOf\(saved\.privateAlerts\);\n/, 'o carregamento passa os dois pelo filtro do módulo (no rascunho, aplicado só no fim)');
  assert.match(main.match(/function state\(\) \{[\s\S]*?\n\}\n/)[0], /notify: \{ \.\.\.config\.notify \}, quietHours: \{ \.\.\.config\.quietHours, active: isQuiet\(config\.quietHours, new Date\(\)\) \}, privateAlerts: config\.privateAlerts,\n/);
  assert.match(main, /else if \(command === 'notify-test' && value === undefined\) showNotification\('PokeIdle Multi', 'Teste: as notificações do Windows estão funcionando\.'\);\n/, 'o teste do Windows não é segurado nem fica genérico');
  assert.match(main, /else if \(command === 'remote-test'\) \{ await remote\.test\(\); \}\n/, 'o teste do celular idem');
  // O aviso de "versão baixada" é um aviso do Windows: na janela ele não aparece (continua em Atualizações até a pessoa pedir a instalação).
  const announce = until(main, 'announce: next => {', '      prepareInstall:').trim().replace(/,$/, '');
  const logged = [];
  for (const [quietHours, alerts, shown] of [[NIGHT, true, 0], [OFF, true, 1], [NIGHT, false, 0], [{ enabled: true, start: '08:00', end: '09:00' }, true, 1], [{ enabled: false, start: '23:00', end: '23:30' }, true, 1]]) {
    const calls = [];
    const context = { appLog: { info: (...args) => logged.push(args) }, config: { alerts, quietHours }, silences, showNotification: (...args) => calls.push(args), Date: fakeDate({ now: at(23, 30).getTime() }) };
    vm.runInNewContext('globalThis.announce = ({\n' + announce + '\n}).announce;', context);
    context.announce('1.0.0-beta.7');
    assert.equal(calls.length, shown, JSON.stringify([quietHours, alerts]));
    if (calls.length) assert.match(calls[0].join(' '), /^PokeIdle Multi Versão 1\.0\.0-beta\.7 baixada\. Clique em/, 'o aviso sai como veio: não é aviso de conta');
  }
  assert.equal(logged.length, 5, 'a linha do registro sai sempre, com ou sem aviso');
});
