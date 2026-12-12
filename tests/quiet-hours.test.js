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
