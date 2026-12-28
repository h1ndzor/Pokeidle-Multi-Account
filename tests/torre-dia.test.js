// Torre do dia: leitura passiva e lembrete. Nada entra na página.
const test = require('node:test');
const assert = require('node:assert/strict');
const torre = require('../src/torre-dia');

function setup({ settings = () => ({ remind: true, remindHour: 16 }), start = '2026-12-05T18:00:00Z' } = {}) { // 15h em Brasília
  let now = Date.parse(start);
  const days = ['', '', '', ''], reminders = [], floors = [null, null];
  const dia = torre.createTorreDia({ accounts: () => [{ id: 0 }, { id: 1 }], settings, now: () => now, remind: (...a) => reminders.push(a),
    done: { get: id => days[id], set: (id, day) => { days[id] = day; } },
    // Da versão antiga, passados de propósito: ninguém pode chamá-los.
    run: () => assert.fail('nada roda na página'), reloadToHunt: () => assert.fail('nada recarrega') });
  // Só tower() existe: qualquer outra coisa pedida ao jogo quebraria o teste.
  const see = id => dia.observe(id, { tower: () => floors[id] && { andar: floors[id] } });
  return { dia, days, reminders, floors, see, at: iso => { now = Date.parse(iso); } };
}

test('a conta vista na Torre conta como feita no dia da Torre; sem ver, o app diz que não sabe', () => {
  const x = setup();
  x.see(0); x.see(1);
  assert.deepEqual([x.dia.dayState(0), x.dia.dayState(1)], ['desconhecida', 'desconhecida']);
  x.floors[0] = 3; x.see(0);
  assert.equal(x.dia.dayState(0), 'andamento');
  x.floors[0] = null;
  assert.deepEqual([x.dia.dayState(0), x.days[0]], ['feita', '2026-12-04'], 'antes das 18h ainda é o dia da Torre que começou ontem');
  x.at('2026-12-05T21:00:00Z'); // 18h: renovou
  assert.equal(x.dia.dayState(0), 'desconhecida');
});

test('lembrete: uma vez por dia, no horário de cada conta, só de quem não foi vista e com texto que não afirma o que não sabe', () => {
  const x = setup({ settings: id => ({ remind: true, remindHour: id ? 17 : 16 }) });
  x.see(0); x.see(1);
  x.dia.tick(); assert.deepEqual(x.reminders, []);
  x.at('2026-12-05T19:01:00Z'); x.dia.tick(); x.dia.tick(); // 16h01
  assert.deepEqual(x.reminders.map(([ids]) => ids), [[0]]);
  assert.match(x.reminders[0][1], /não viu/);
  x.floors[1] = 1; x.see(1); x.floors[1] = null;
  x.at('2026-12-05T20:01:00Z'); x.dia.tick(); // 17h01: a conta 2 já foi vista
  assert.equal(x.reminders.length, 1);
});

test('lembrete desligado, conta sem leitura e opções antigas de entrada automática não fazem nada', () => {
  const x = setup({ settings: () => ({ remind: false, enabled: true, alvo: 100, hour: 18 }), start: '2026-12-05T20:30:00Z' });
  x.see(0); x.dia.tick();
  assert.deepEqual(x.reminders, []);
  const y = setup({ start: '2026-12-05T20:30:00Z' });
  y.dia.tick();
  assert.deepEqual(y.reminders, [], 'conta que o vigia ainda não leu');
  assert.deepEqual(Object.keys(y.dia).sort(), ['dayState', 'forget', 'observe', 'tick'], 'não existe entrar, conferir, trocar nem escolher');
  assert.deepEqual([torre.validHour(0), torre.validHour(23), torre.validHour(24), torre.validHour('16')], [true, true, false, false]);
});

test('desconexão nunca marca a Torre de um dia novo como feita; o lembrete continua até ver de verdade', () => {
  const { createGameState } = require('../src/game-watch');
  const msg = value => JSON.stringify(value);
  let now = Date.parse('2026-12-05T20:59:00Z'); // 17h59 de Brasília: ainda vale o dia da Torre que começou dia 4
  const jogo = createGameState({ now: () => now });
  const days = { 0: '2026-12-04' }, reminders = [];
  const dia = torre.createTorreDia({ accounts: () => [{ id: 0 }], settings: () => ({ remind: true, remindHour: 16 }), now: () => now,
    done: { get: id => days[id], set: (id, day) => { days[id] = day; } }, remind: (...a) => reminders.push(a) });
  jogo.socketOpened();
  jogo.onFrame(msg({ t: 'welcome', estado: { nick: 'Ash', torre: { andar: 3, alvo: 10 } } }));
  dia.observe(0, jogo);
  jogo.socketClosed(); // a conexão caiu antes da virada das 18h
  now += 80000; // 18h00 e 20 s: o dia da Torre virou (2026-12-05) sem nenhuma leitura nova
  dia.tick();
  assert.equal(days[0], '2026-12-04', 'campo de conexão caída não marca o dia novo como feito');
  assert.equal(dia.dayState(0), 'desconhecida');
  // Reconectou fora da Torre e chegou a hora do lembrete: continua sem prova do dia novo.
  jogo.socketOpened();
  jogo.onFrame(msg({ t: 'welcome', estado: { nick: 'Ash', huntSlug: 'rota-1' } }));
  dia.observe(0, jogo);
  now = Date.parse('2026-12-06T19:01:00Z'); // 16h01 de Brasília de 06/12: o dia da Torre atual ainda é 05/12
  dia.tick();
  assert.equal(days[0], '2026-12-04', 'a desconexão de ontem não vira Torre feita de hoje');
  assert.equal(dia.dayState(0), 'desconhecida');
  assert.deepEqual(reminders.map(([ids]) => ids), [[0]], 'o lembrete sai: sem evidência atual, o app não sabe');
});

test('silêncio de 180 s na virada: campo antigo não marca o dia novo; lembrete sai', () => {
  const { createGameState } = require('../src/game-watch');
  const msg = value => JSON.stringify(value);
  let now = Date.parse('2026-12-05T20:59:00Z'); // 17h59 de Brasília de 05/12: ainda vale o dia da Torre 04/12
  const jogo = createGameState({ now: () => now });
  const days = { 0: '2026-12-04' }, reminders = [];
  const dia = torre.createTorreDia({ accounts: () => [{ id: 0 }], settings: () => ({ remind: true, remindHour: 16 }), now: () => now,
    done: { get: id => days[id], set: (id, day) => { days[id] = day; } }, remind: (...a) => reminders.push(a) });
  jogo.socketOpened();
  jogo.onFrame(msg({ t: 'welcome', estado: { nick: 'Ash', torre: { andar: 3, alvo: 10 } } }));
  dia.observe(0, jogo);
  assert.equal(days[0], '2026-12-04', 'a leitura de 17h59 ainda é do dia da Torre de ontem');
  now += 180000; // 18h02 de Brasília de 05/12: dia novo, sem socketClosed e sem nenhum frame novo
  dia.tick();
  assert.equal(days[0], '2026-12-04', 'silêncio não marca o dia novo como feito');
  assert.equal(dia.dayState(0), 'desconhecida');
  now = Date.parse('2026-12-06T19:01:00Z'); // 16h01 de 06/12: o dia da Torre atual ainda é 05/12
  dia.tick();
  assert.equal(days[0], '2026-12-04');
  assert.equal(dia.dayState(0), 'desconhecida');
  assert.deepEqual(reminders.map(([ids]) => ids), [[0]], 'o lembrete sai: sem leitura atual, o app não sabe');
});

test('reconexão com boas-vindas sem estado: Torre fica desconhecida; fora da Torre, o lembrete sai', () => {
  const { createGameState } = require('../src/game-watch');
  const msg = value => JSON.stringify(value);
  let now = Date.parse('2026-12-05T20:59:00Z'); // 17h59 de Brasília
  const jogo = createGameState({ now: () => now });
  const days = { 0: '2026-12-04' }, reminders = [];
  const dia = torre.createTorreDia({ accounts: () => [{ id: 0 }], settings: () => ({ remind: true, remindHour: 16 }), now: () => now,
    done: { get: id => days[id], set: (id, day) => { days[id] = day; } }, remind: (...a) => reminders.push(a) });
  jogo.socketOpened();
  jogo.onFrame(msg({ t: 'welcome', estado: { nick: 'Ash', torre: { andar: 3, alvo: 10 } } }));
  dia.observe(0, jogo);
  jogo.socketClosed();
  now += 80000; // 18h00 e 20 s: o dia da Torre virou (2026-12-05)
  jogo.socketOpened(); // reconectou
  jogo.onFrame(msg({ t: 'welcome', estado: null })); // boas-vindas sem estado válido: não confirma nada
  dia.observe(0, jogo);
  dia.tick();
  assert.equal(days[0], '2026-12-04', 'boas-vindas inválidas não marcam o dia novo');
  assert.equal(dia.dayState(0), 'desconhecida');
  // Reconectou normalmente fora da Torre: continua desconhecida até a hora do lembrete.
  jogo.onFrame(msg({ t: 'welcome', estado: { nick: 'Ash', huntSlug: 'rota-1' } }));
  dia.observe(0, jogo);
  assert.equal(dia.dayState(0), 'desconhecida');
  now = Date.parse('2026-12-06T19:01:00Z'); // 16h01 de 06/12 (dia da Torre 05/12)
  dia.tick();
  assert.equal(days[0], '2026-12-04');
  assert.equal(dia.dayState(0), 'desconhecida');
  assert.deepEqual(reminders.map(([ids]) => ids), [[0]], 'o lembrete sai');
});

test('campo da Torre recebido em conexão que muda não marca o dia novo; sem confirmação, desconhecida', () => {
  const { createGameState } = require('../src/game-watch');
  const msg = value => JSON.stringify(value);
  let now = Date.parse('2026-12-05T20:59:30Z'); // 17h59:30 de Brasília
  const jogo = createGameState({ now: () => now });
  const days = { 0: '2026-12-04' }, reminders = [];
  const dia = torre.createTorreDia({ accounts: () => [{ id: 0 }], settings: () => ({ remind: true, remindHour: 16 }), now: () => now,
    done: { get: id => days[id], set: (id, day) => { days[id] = day; } }, remind: (...a) => reminders.push(a) });
  jogo.socketOpened();
  jogo.onFrame(msg({ t: 'welcome', estado: { nick: 'Ash', torre: { andar: 2, alvo: 10 } } }));
  dia.observe(0, jogo);
  now += 40000; // 18h00:10, dia novo; a conexão é trocada (novo soquete) sem boas-vindas nem frame
  jogo.socketOpened();
  dia.tick();
  assert.equal(days[0], '2026-12-04', 'a conexão mudou: a confirmação antiga não vale para o dia novo');
  assert.equal(dia.dayState(0), 'desconhecida');
  now = Date.parse('2026-12-06T19:01:00Z');
  dia.tick();
  assert.deepEqual(reminders.map(([ids]) => ids), [[0]], 'o lembrete sai: sem confirmação atual, o app não sabe');
});
