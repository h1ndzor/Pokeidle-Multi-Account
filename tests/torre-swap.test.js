const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { createTorreSwap, choose, clickScript } = require('../src/torre-swap');

const n = (id, nota, usavel = true, extra = {}) => ({ id, nome: `P${id}`, nota, ataque: 1, defesa: 1, usavel, ...extra });

test('só troca com ganho real e volta para a escolha da pessoa quando a vantagem acaba', () => {
  assert.equal(choose({ notes: [n(1, 100), n(2, 140)], activeId: 1, homeId: 1 }), null, '40% não basta');
  assert.equal(choose({ notes: [n(1, 100), n(2, 150)], activeId: 1, homeId: 1 }).target.id, 2);
  assert.equal(choose({ notes: [n(1, 100), n(2, 300, false)], activeId: 1, homeId: 1 }), null, 'bloqueado ou desmaiado não entra');
  const back = choose({ notes: [n(1, 100), n(2, 110)], activeId: 2, homeId: 1 });
  assert.equal(back.target.id, 1);
  assert.equal(back.backHome, true);
  assert.equal(choose({ notes: [n(1, 100), n(2, 200), n(3, 260)], activeId: 2, homeId: 1 }), null, 'trocar de novo exige 50% sobre quem está em campo');
  assert.equal(choose({ notes: [n(1, 100)], activeId: 9, homeId: 1 }), null, 'sem dados de quem está em campo');
});

function fakeGame() {
  const g = { center: false, active: 1, tower_: { andar: 1, alvo: 30, rotacao: 2 }, team_: [
    { id: 1, nome: 'Kricketune', hp: 100, slot: 0 }, { id: 2, nome: 'Gible', hp: 100, slot: 1 }, { id: 3, nome: 'Lapras', hp: 100, slot: 2 }] };
  return Object.assign(g, {
    tower: () => g.tower_, inCenter: () => g.center, activeId: () => g.active, trainerLevel: () => 300,
    team: () => g.team_, typeChart: () => ({ WATER: { FIRE: 2 } }), amplification: () => 1.5
  });
}
function setup(notesByFloor, { clickResult = 'ok', blocked } = {}) {
  let now = 1_000_000;
  const timers = [], calls = [], notes = [];
  const game = fakeGame();
  const swap = createTorreSwap({
    enabled: () => true, blocked,
    run: async (_i, code) => {
      if (code.includes('poke-linha[data-id]\')].find')) { calls.push(`click ${/\("(\d+)"\)\s*$/.exec(code)[1]}`); return clickResult; }
      const andar = JSON.parse(code.slice(code.lastIndexOf('})(') + 3, -1)).andar;
      calls.push(`score ${andar}`);
      return { andar, tipoAndar: 'comum', oponentes: ['Slugma'], tipos: ['FIRE'], notas: notesByFloor[andar], linhas: 3 };
    },
    remember: (_i, text) => notes.push(text), changed: () => {},
    now: () => now, later: (fn, ms) => timers.push({ fn, at: now + ms })
  });
  const tick = async ms => {
    now += ms;
    for (const t of timers.splice(0).sort((a, b) => a.at - b.at)) { if (t.at <= now) await t.fn(); else timers.push(t); }
    await new Promise(r => setImmediate(r));
  };
  return { swap, game, calls, notes, tick, timers };
}

test('na Torre: avalia cada andar uma vez, troca, volta e devolve a escolha ao sair', async () => {
  const floors = { 1: [n(1, 100), n(2, 90), n(3, 260)], 2: [n(1, 100), n(2, 95), n(3, 120)] };
  const { swap, game, calls, notes, tick } = setup(floors);
  swap.observe(0, game);
  swap.observe(0, game);
  await tick(3000);
  assert.deepEqual(calls, ['score 1', 'click 3'], 'um andar, uma avaliação');
  assert.match(swap.status(0), /trocou para P3/);
  game.active = 3; swap.observe(0, game); // o jogo confirma a troca
  game.tower_ = { andar: 2, alvo: 30, rotacao: 2 }; swap.observe(0, game);
  await tick(3000);
  assert.deepEqual(calls.slice(2), ['score 2'], 'menos de 45 s desde a troca: só avalia');
  assert.match(swap.status(0), /intervalo mínimo/);
  game.tower_ = { andar: 3, alvo: 30, rotacao: 2 }; floors[3] = floors[2]; swap.observe(0, game);
  await tick(45000);
  assert.deepEqual(calls.slice(3), ['score 3', 'click 1'], 'sem vantagem no andar: volta para a escolha da pessoa');
  assert.match(notes.at(-1), /voltou para P1, sua escolha/);
  game.active = 1; swap.observe(0, game);
  game.tower_ = { andar: 4, alvo: 30, rotacao: 2 }; floors[4] = floors[1]; swap.observe(0, game);
  await tick(50000);
  assert.deepEqual(calls.slice(5), ['score 4', 'click 3']);
  game.active = 3; swap.observe(0, game);
  game.tower_ = null; swap.observe(0, game); // a Torre terminou
  await tick(46000);
  assert.deepEqual(calls.slice(7), ['click 1'], 'devolve a escolha da pessoa depois do intervalo');
  assert.match(notes.at(-1), /Torre terminou: voltou para Kricketune/);
});

test('troca feita pela pessoa vira a nova escolha; fora da Torre e no Centro não faz nada', async () => {
  const floors = { 1: [n(1, 100), n(2, 300), n(3, 100)], 2: [n(1, 100), n(2, 300), n(3, 100)] };
  const { swap, game, calls, tick } = setup(floors);
  game.tower_ = null; swap.observe(0, game); await tick(5000);
  game.tower_ = { andar: 1, alvo: 30, rotacao: 2 }; game.center = true; swap.observe(0, game); await tick(5000);
  assert.deepEqual(calls, []);
  game.center = false; game.active = 2; swap.observe(0, game); // a pessoa escolheu o 2
  await tick(3000);
  assert.deepEqual(calls, ['score 1'], 'o 2 já é o melhor');
  assert.match(swap.status(0), /P2 já é a melhor escolha/);
});

test('desmaio na Torre não muda a escolha: no fim, depois da cura, o escolhido volta ao campo', async () => {
  const floors = { 1: [n(1, 100), n(2, 90), n(3, 95)], 2: [n(1, 100), n(2, 90), n(3, 95)] };
  const { swap, game, calls, notes, tick } = setup(floors);
  swap.observe(0, game); await tick(3000);
  assert.deepEqual(calls, ['score 1']);
  // O Kricketune (1) desmaia e o jogo põe o Lapras (3) em campo.
  game.team_[0].hp = 0; game.active = 3; swap.observe(0, game);
  game.tower_ = null; swap.observe(0, game); // derrota: a Torre terminou
  await tick(3000);
  assert.deepEqual(calls, ['score 1'], 'desmaiado: espera a cura');
  game.team_[0].hp = 100; // curado (Centro ou revive)
  await tick(10000);
  assert.deepEqual(calls, ['score 1', 'click 1']);
  assert.match(notes.at(-1), /Torre terminou: voltou para Kricketune/);
});

test('vida zerada que chega depois da troca do jogo também conta como desmaio', async () => {
  const { swap, game, calls, tick } = setup({ 1: [n(1, 100), n(2, 90), n(3, 95)] });
  swap.observe(0, game); await tick(3000);
  game.active = 2; swap.observe(0, game); // parece clique da pessoa…
  game.team_[0].hp = 0; swap.observe(0, game); // …mas a vida do 1 zerou logo depois
  game.team_[0].hp = 100;
  game.tower_ = null; swap.observe(0, game);
  await tick(3000);
  assert.deepEqual(calls.slice(1), ['click 1']);
});

test('escolhido desmaiado que não é curado: tenta por 3 min e avisa', async () => {
  const { swap, game, calls, notes, tick } = setup({ 1: [n(1, 100), n(2, 90), n(3, 95)] });
  swap.observe(0, game); await tick(3000);
  game.team_[0].hp = 0; game.active = 3; swap.observe(0, game);
  game.tower_ = null; swap.observe(0, game);
  for (let k = 0; k < 20; k++) await tick(10000);
  assert.deepEqual(calls, ['score 1']);
  assert.match(notes.at(-1), /não deu para devolver Kricketune ao campo \(desmaiado\)/);
});

test('sem a lista "Equipe" (modo ULTRA) avisa e não troca', async () => {
  const { swap, game, calls, tick } = setup({ 1: [n(1, 100), n(2, 300)] });
  const run = swap.evaluate;
  // A página responde sem linhas da equipe na tela.
  const s2 = createTorreSwap({ enabled: () => true, run: async () => ({ andar: 1, oponentes: [], tipos: [], notas: [n(1, 100), n(2, 300)], linhas: 0 }),
    remember: () => {}, changed: () => {} });
  await s2.evaluate(0, game);
  assert.match(s2.status(0), /modo ULTRA/);
  assert.equal(typeof run, 'function');
  assert.deepEqual(calls, []);
  await tick(0);
});

test('o clique usa a lista "Equipe" do jogo e respeita o bloqueio de nível', () => {
  const clicked = [];
  const row = (id, extra = []) => ({ dataset: { id: String(id) }, classList: { contains: c => extra.includes(c) }, click: () => clicked.push(id) });
  const rows = [row(1), row(2, ['pl-bloqueado'])];
  const context = vm.createContext({ document: { querySelectorAll: sel => (sel === '#time .poke-linha[data-id]' ? rows : []) } });
  assert.equal(vm.runInContext(clickScript(1), context), 'ok');
  assert.equal(vm.runInContext(clickScript(2), context), 'bloqueado');
  assert.equal(vm.runInContext(clickScript(7), context), 'sem-linha');
  assert.deepEqual(clicked, [1]);
});

test('selo aumenta a nota só em andar múltiplo; ganho mínimo continua 50%', async () => {
  const { scoreScript } = require('../src/torre-swap');
  const especie = { nome:'X', tipos:['FIRE'], golpes:[] };
  for (const [quantidade, selo, nota] of [[1,true,132],[2,false,132],[2,true,152]]) {
    const info = { tipo:'comum', especies:Array(quantidade).fill(1) };
    const linha = { dataset:{id:'2'}, classList:{contains:()=>false}, querySelector:q => selo && q === '.trr-selo-aoe' };
    const code = scoreScript({ andar:1, rotacao:1, equipe:[{id:2,speciesId:1,tipos:['FIRE'],level:2,poder:132,hp:1}] })
      .replaceAll('await import(', 'await modulo(');
    const r = await vm.runInNewContext(code, { window:{__pokeMultiCatalogo:new Map([[1,especie]])},
      document:{querySelectorAll:()=>[linha]}, modulo:async () => ({rotacaoTorreValida:()=>true,
        infoDoAndar:()=>info, efetividade:()=>1, podeUsarPokemon:()=>true}) });
    assert.equal(r.notas[0].nota, nota);
    assert.equal(Boolean(choose({notes:[n(1,100),r.notas[0]],activeId:1,homeId:1})), nota >= 150);
  }
});

test('restauração expõe pendência e revalida a trava e a conta ao acordar', async () => {
  for (const forget of [true,false]) {
    let lock = true;
    const {swap,game,tick,calls} = setup({}, {blocked:()=>lock});
    swap.observe(0,game);
    game.active=3; game.tower_=null; swap.observe(0,game);
    assert.ok(swap.restoring(0));
    await tick(10000);
    assert.ok(swap.busy(0)); assert.deepEqual(calls,[]);
    if (forget) swap.forget(0);
    lock=false; await tick(10000);
    assert.deepEqual(calls,forget ? [] : ['click 1']);
    assert.equal(swap.busy(0),false);
  }
});
