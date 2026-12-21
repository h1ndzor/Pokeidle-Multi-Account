const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createMonitor } = require('../src/monitor');
const { createChoiceRunner } = require('../src/torre-escolha-run');
const { supportLines } = require('../src/diagnostics');
const { buildProblemReport } = require('../src/problem-report');
const flush = () => new Promise(resolve => setImmediate(resolve));

function setup({ handshake = 50, server = 10000, response = 'ok', late = false } = {}) {
  let time = 10000, active = !late, game;
  const warnings = [], actions = [], timers = [], events = [];
  const now = () => time;
  const runner = createChoiceRunner({ now, enabled: i => active && i === 3, random: () => 0,
    later: f => timers.push(f), warn: (i, r) => warnings.push([i, r]), remember: (_, t) => events.push(t), changed() {},
    run: async (_, code) => {
      const [mode, args] = JSON.parse('[' + code.slice(code.lastIndexOf(')(') + 2, -1) + ']');
      if (mode !== 'agir') return 'ok';
      actions.push(args.op);
      return response;
    } });
  const monitor = createMonitor({ now, observe(i, g) { game = g; runner.observe(i, g); }, disconnect: runner.forget });
  const dbg = Object.assign(new EventEmitter(), { isAttached: () => true, sendCommand() {} });
  monitor.attach(3, { debugger: dbg });
  const emit = (method, data = {}) => dbg.emit('message', {}, 'Network.webSocket' + method, { requestId: 'ws', ...data });
  emit('Created', { url: 'wss://pokeidle.io/' });
  if (handshake !== null) emit('WillSendHandshakeRequest', { wallTime: (time - handshake) / 1000 });
  emit('HandshakeResponseReceived');
  const send = message => emit('FrameReceived', { response: { opcode: 1, payloadData: JSON.stringify(message) } });
  const update = estado => send({ t: 'estado', estado });
  send({ t: 'welcome', estado: { servidorAgora: server, activeId: 11, noCentro: false,
    pokemons: [{ id: 11, slot: 1, hp: 100, maxHp: 100, level: 50, poder: 123, nome: 'Sigilo' }] } });
  active = true;
  update({ torre: { andar: 1, alvo: 30 } });
  const choice = (andar = 10, tipo = 'chefe', ate = time + 15000) =>
    update({ torre: { andar, alvo: 30, aoe: [], escolha: { ate, tipo } } });
  const tick = async () => { await flush(); for (const fn of timers.splice(0)) await fn(); };
  return { choice, send, update, game, runner, actions, warnings, events, tick, advance(ms) { time += ms; }, emit };
}

test('vigia → Conta 4: causas de relógio, prazo e entrada distintas antes de qualquer ação', async () => {
  for (const [setupArgs, age, reason] of [
    [{handshake:null}, 0, 'handshake não observado'], [{handshake:2001}, 0, 'welcome demorou mais de 2 s'],
    [{server:null}, 0, 'welcome sem carimbo válido'], [{}, 1800001, 'calibração expirada (30 min)'],
    [{}, 4000, 'salto no relógio'], [{late:true}, 0, 'entrada no andar 1 não observada']
  ]) {
    const a = setup(setupArgs); a.advance(age);
    a.choice(); a.choice(); await a.tick();
    assert.deepEqual(a.actions, []); assert.deepEqual(a.warnings, [[3, reason]]);
    assert.equal(a.runner.status(3), 'Deixou o padrão: ' + reason);
  }
  const a = setup();
  a.choice(1, 'comum', 14000); await a.tick();
  a.update({ servidorAgora: 30000 }); a.choice(); await a.tick();
  assert.deepEqual(a.warnings.map(w => w[1]), ['prazo insuficiente antes do loot', 'carimbo do servidor divergente']);
  assert.deepEqual(a.actions, []);
});

test('delta 2: HP parcial de membro identificado muda AoE para reviver; nenhum dado ausente vira zero', async () => {
  const a = setup();
  a.update({ pkParcial: [{id:11, hp:0}] }); a.choice();
  assert.deepEqual(a.game.choicePolicyInput(11).equipe[0], {id:11, hp:0, hpMax:100, caido:true, nivel:50, poder:123, temAoE:false});
  await a.tick(); assert.deepEqual(a.actions, ['reviver']);
  a.update({pkParcial:[{id:11, hp:null}]}); a.choice(11, 'comum'); await a.tick();
  assert.match(a.runner.status(3), /incompleta/);
  a.update({pkParcial:[{id:12, slot:2}]}); a.choice(20); await a.tick();
  assert.match(a.runner.status(3), /lista da equipe incompleta/);
  assert.deepEqual(a.actions, ['reviver']);
});

test('mudança de HP durante espera cancela; último andar e principal fora da equipe têm motivos próprios', async () => {
  const a = setup();
  a.choice(); await flush(); a.update({pkParcial:[{id:11, hp:0}]}); await a.tick();
  assert.match(a.runner.status(3), /decisão mudou/);
  a.choice(30); await a.tick(); assert.match(a.runner.status(3), /andar final/);
  const b = setup(); b.update({pkParcial:[{id:11,slot:null}]}); b.choice(); await b.tick();
  assert.match(b.runner.status(3), /principal fora/);
  assert.deepEqual([...a.actions, ...b.actions], []);
});

test('sonda só registra sinal; evento sem estado não autoriza clique; cancelamento não duplica', async () => {
  const a = setup();
  a.send({ t:'batalha', ev:[{ k:'torreLimpo', andar:1, escolha:{tipo:'comum', ate:25000} }] });
  a.runner.panel(3, a.game, false); await a.tick();
  assert.match(a.runner.summary(3), /sonda: painel sem escolha/);
  assert.deepEqual(a.events, []); assert.deepEqual(a.actions, []);
  a.choice(); await flush(); a.emit('Closed'); await a.tick();
  assert.equal(a.warnings.length, 2); assert.match(a.runner.summary(3), /conexão ou página alterada: 1/);
  assert.deepEqual(a.actions, []);
});

test('registro e relatório contam por motivo e conta, sem reproduzir dados da página', async () => {
  const a = setup({response:'NomePrivado'});
  a.choice(); await a.tick(); a.choice(); await a.tick();
  a.choice(11, 'comum'); await a.tick(); a.runner.forget(3);
  assert.deepEqual(a.actions, ['aoe','dano']);
  assert.deepEqual(a.warnings, [[3,'janela não confirmada'],[3,'janela não confirmada']]);
  const rows = [0,1,2,3].map(i => ({choiceEnabled:i===3, choiceSummary:a.runner.summary(i)}));
  const text = buildProblemReport({ diagnostics:supportLines({rows}) });
  assert.match(text, /Conta 4: Escolha da Torre ligada: sim; .*janela não confirmada: 2/);
  assert.match(text, /Conta 1: Escolha da Torre ligada: não; .*nenhuma ocorrência/);
  assert.doesNotMatch(text, /NomePrivado|Sigilo/);
});

test('carimbo presente não prova calibração; DOM incerto não dispara segunda tentativa', async () => {
  const b = setup({handshake:null});
  assert.equal(b.game.choiceFields().relogio, true);
  assert.equal(b.game.choiceFields().calibrado, false);
  const a = setup({response:'incerta'});
  assert.equal(a.game.choiceFields().calibrado, true);
  a.choice(); await a.tick(); a.choice(); await a.tick();
  assert.deepEqual(a.actions, ['aoe']);
  assert.deepEqual(a.warnings, [[3,'ação com confirmação incerta']]);
  assert.doesNotMatch(a.runner.status(3), /Deixou o padrão/);
});

function timed(t, opts) {
  let elapsed = 0;
  t.mock.method(performance, 'now', () => elapsed);
  const a = setup(opts);
  return { ...a, pass(ms) { elapsed += ms; a.advance(ms); }, stamp(delta = 0) { a.update({ servidorAgora: 10000 + elapsed + delta }); } };
}
const ttl = 30 * 60000;

test('estado compatível renova a idade sem mover offset ou erro; expiração é definitiva', t => {
  const a = timed(t), initial = a.game.choiceClock();
  assert.deepEqual(initial, {offset:25, error:275});
  a.pass(ttl); a.stamp(-120);
  a.pass(ttl); assert.deepEqual(a.game.choiceClock(), initial);
  a.pass(1); a.stamp();
  assert.equal(a.game.choiceClockIssue(), 'calibração expirada (30 min)');
  assert.equal(a.game.choiceClock(), null);
});

test('Conta 4: após mais de uma hora com confirmações, age uma vez na janela', async t => {
  const a = timed(t);
  for (let i = 0; i < 4; i++) { a.pass(20 * 60000); a.stamp(); }
  a.choice(); await a.tick(); a.choice(); await a.tick();
  assert.deepEqual(a.actions, ['aoe']);
  assert.deepEqual(a.warnings, []);
});

test('carimbo divergente após renovação invalida e outro estado não restaura', async t => {
  const a = timed(t);
  a.pass(ttl); a.stamp(); a.pass(2000); a.stamp(-1501); a.stamp();
  a.choice(); await a.tick();
  assert.equal(a.game.choiceClockIssue(), 'carimbo do servidor divergente');
  assert.deepEqual(a.actions, []);
});

test('reconexão não herda confirmação, nem welcome sem handshake pode ser renovado', async t => {
  const a = timed(t);
  a.pass(ttl); a.stamp(); a.emit('Closed');
  assert.equal(a.game.choiceClock(), null);
  a.emit('Created', {url:'wss://pokeidle.io/'});
  a.send({t:'welcome', estado:{servidorAgora:10000 + ttl, noCentro:false, activeId:11}});
  a.update({torre:{andar:1, alvo:30}});
  a.pass(1000); a.stamp(); a.choice(); await a.tick();
  assert.deepEqual(a.warnings, [[3,'handshake não observado']]);
  assert.deepEqual(a.actions, []);
});

test('carimbo ausente, repetido, fracionário ou fora da faixa de renovação não estende a validade', t => {
  for (const delta of [null, -100, 0.5, -251, 51]) {
    const a = timed(t);
    a.pass(100);
    if (delta === null) a.update({activeId:11}); else a.stamp(delta);
    assert.ok(a.game.choiceClock());
    a.pass(ttl - 99);
    assert.equal(a.game.choiceClockIssue(), 'calibração expirada (30 min)');
  }
});

test('renovações não mascaram saltos cumulativos e voltar o relógio não restaura a calibração', t => {
  const a = timed(t);
  a.pass(60000); a.advance(150); a.stamp();
  assert.ok(a.game.choiceClock());
  a.pass(60000); a.advance(101); a.stamp();
  a.advance(-251); a.pass(1000); a.stamp();
  assert.equal(a.game.choiceClockIssue(), 'salto no relógio');
  assert.equal(a.game.choiceClock(), null);
});
