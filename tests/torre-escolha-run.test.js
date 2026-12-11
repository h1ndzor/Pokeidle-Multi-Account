const test = require('node:test');
const assert = require('node:assert/strict');
const { createChoiceRunner } = require('../src/torre-escolha-run');
const { createGameState } = require('../src/game-watch');
const { saveChoice, choicePrefs } = require('../src/torre-escolha-pref');
const { allowed } = require('../src/command-guard');
const flush = () => new Promise(resolve => setImmediate(resolve));

function simulation() {
  let time = 1000;
  const timers = [], events = [], actions = [], states = [], flags = [true,true,false,false];
  for (let i = 0; i < 4; i++) states.push({ online: true, inside: false, outside: true, active: 11, clock: { offset: 0, error: 100 } });
  const games = states.map(s => ({ choiceWindow: () => s, activeId: () => s.active, choiceClock: () => s.clock,
    choicePolicyInput: principalId => ({ principalId, tipoAndar: s.tipo, equipe: [11,12].map(id => ({ id, hp: 100, hpMax: 100, caido: false, temAoE: s.seloAusente ? null : false })) }) }));
  const runner = createChoiceRunner({ enabled: i => flags[i], now: () => time, random: () => 0, later: (fn, ms) => timers.push({ fn, ms }),
    changed() {}, remember: (i,t) => events.push([i,t]), run: async (i, code) => {
      const pos = code.lastIndexOf(')(');
      const [mode,p] = JSON.parse('[' + code.slice(pos + 2, -1) + ']');
      if (mode === 'esperar' && states[i].loot) await states[i].loot;
      if (mode === 'agir') actions.push([i,p.op,p.id]);
      return 'ok';
    } });
  const update = (i, patch) => { Object.assign(states[i], patch); runner.observe(i,games[i]); };
  const start = i => { update(i, {}); update(i, { outside: false, inside: true, andar: 1 }); };
  const choice = (i, patch) => update(i, { andar: 10, active: 12, ate: 16000, pending: true, tipo: 'chefe', ...patch });
  const tick = async () => { time += 2000; for (const t of timers.splice(0)) { assert.equal(t.ms, 2000); await t.fn(); } };
  return { update, start, choice, tick, actions, events, states, flags, timers, runner };
}

test('duas contas, principal congelado, uma tentativa e trava até o novo andar', async () => {
  const a = simulation();
  for (const i of [0,1,2]) { a.start(i); a.choice(i, i === 1 ? {tipo:'comum'} : {}); a.update(i, {}); }
  await flush(); await a.tick();
  assert.deepEqual(a.actions, [[0,'aoe',11],[1,'dano',undefined]]);
  assert.equal(a.runner.blocked(0), true);
  a.update(0, { pending:false }); assert.equal(a.runner.blocked(0),true);
  a.update(0, { andar:11 }); assert.equal(a.runner.blocked(0),false);
  a.choice(0,{ andar:20, ate:24000 }); await flush(); await a.tick(); assert.deepEqual(a.actions.at(-1),[0,'aoe',12]);
  a.choice(0,{andar:30, ate:32000, seloAusente:true}); await flush(); await a.tick(); assert.equal(a.actions.length,3);
});

test('sem folga ou relógio, saída, reconexão, navegação e desativação não clicam', async () => {
  for (const scenario of ['prazo','relogio','saída','reconexão','navegação','desligar']) {
    const a = simulation(); a.start(0);
    a.choice(0, scenario === 'prazo' ? { ate:5999 } : scenario === 'relogio' ? { clock:null } : {});
    await flush();
    if (scenario === 'saída') a.update(0,{ inside:false, outside:true });
    if (scenario === 'reconexão') a.update(0,{ online:false });
    if (scenario === 'navegação') a.runner.forget(0);
    if (scenario === 'desligar') a.flags[0] = false;
    await a.tick(); assert.deepEqual(a.actions, [], scenario);
  }
});
test('espera a fila de loot antes de iniciar a espera aleatória', async () => {
  const a = simulation(); let release;
  a.start(0); a.choice(0,{ loot: new Promise(r => { release = r; }) });
  await flush(); assert.equal(a.timers.length,0); release(); await flush(); assert.equal(a.timers.length,1);
  await a.tick(); assert.equal(a.actions.length,1);
});
test('relógio exige handshake da mesma conexão e welcome com instante do servidor', () => {
  let time = 10000;
  const g = createGameState({ now: () => time });
  const welcome = () => g.onFrame(JSON.stringify({ t:'welcome',estado:{servidorAgora:15000} }));
  g.socketOpened(); welcome(); assert.equal(g.choiceClock(),null);
  g.socketOpened(); g.choiceHandshake(9800); welcome(); assert.deepEqual(g.choiceClock(), { offset:5100,error:350 });
  time += 4000; assert.equal(g.choiceClock(),null); // salto do relógio de parede
  g.socketClosed(); g.socketOpened(); assert.equal(g.choiceClock(),null);
});
test('trava por evento de loot, inclusive com troca ligada e escolha desligada', () => {
  const g = createGameState(), send = m => g.onFrame(JSON.stringify(m));
  send({ t:'welcome',estado:{ noCentro:false,torre:{ andar:2 } } });
  send({ t:'batalha', ev:[{ k:'torreLimpo',andar:2,escolha:{ tipo:'comum' } }] });
  assert.equal(g.choiceBlocksSwap(),true);
  send({ t:'estado',estado:{ torre:{ andar:2, subirEm:15000 } } }); assert.equal(g.choiceBlocksSwap(),true);
  send({ t:'estado',estado:{ torre:{ andar:3 } } }); assert.equal(g.choiceBlocksSwap(),false);
});
test('IPC privativo e persistência booleana com rollback', () => {
  const v = {id:1,enabled:true};
  for (const origin of ['status','rail','focus-column','recovery','game']) assert.equal(allowed(origin,'torre-escolha',v),false);
  for (const bad of [null,{id:-1,enabled:true},{id:4,enabled:true},{id:1,enabled:'true'}]) assert.equal(allowed('ui','torre-escolha',bad),false);
  assert.equal(allowed('ui','torre-escolha',v),true);
  assert.deepEqual(choicePrefs(), [false,false,false,false]); assert.deepEqual(choicePrefs([false,'true',1,true]),[false,false,false,true]);
  const c = { torreEscolha:choicePrefs() }; let saved;
  saveChoice(c,v,() => { saved = JSON.stringify(c); });
  assert.deepEqual(choicePrefs(JSON.parse(saved).torreEscolha), [false,true,false,false]);
  assert.throws(() => saveChoice(c,{id:1,enabled:false},() => { throw Error('disco'); }));
  assert.equal(c.torreEscolha[1],true);
});
