'use strict';
// Leitores reais do estoque (LEITORES_CONFIRMADOS) com fixture sintética no
// formato da amostra real de 23/12: balls e items são objetos id->número;
// automation tem ballIds, reviveIds, potionIds (listas de número) e os
// interruptores autoRevive e autoPotion (booleanos). Bolas segue sem
// interruptor confirmado e fica indisponível.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGameState } = require('../src/game-watch');
const { criarEstoque } = require('../src/estoque-monitor');
const { supportLines } = require('../src/diagnostics');

const T0 = Date.UTC(2026, 11, 23, 20, 44, 0);
const frame = message => JSON.stringify(message);
const indisponivel = { disponivel: false, ativo: null, duracaoMs: null, duracaoTexto: 'indisponível', aviso: null };

function conta(fixture) {
  let t = T0;
  const game = createGameState({ now: () => t });
  game.socketOpened();
  game.onFrame(frame({ t: 'welcome', estado: fixture }));
  const estoque = criarEstoque();
  const avancar = ms => { t += ms; };
  const ler = (ligado = false) => estoque.ler(game.entradaEstoque(), t, ligado);
  const painel = () => estoque.painel(game.entradaEstoque());
  const estado = delta => game.onFrame(frame({ t: 'estado', estado: delta }));
  ler();
  return { avancar, ler, painel, estado, game };
}

test('quatro contas no formato da amostra: poções e revives confirmados, bolas indisponível', () => {
  // Conta 1: listas comuns; um ID de poção com zero e outro com 5; item fora das listas não conta.
  const c1 = conta({
    balls: { 1: 50 },
    items: { 10: 5, 12: 0, 99: 9999, 20: 2 },
    automation: { ballIds: [1], autoRevive: true, reviveIds: [20], autoPotion: true, potionIds: [10, 12] }
  });
  // Conta 2: 1 bola e 1 revive nas listas; poção com interruptor desligado e quantidade zero.
  const c2 = conta({
    balls: { 4: 1 },
    items: { 7: 1, 9: 0 },
    automation: { ballIds: [4], autoRevive: true, reviveIds: [7], autoPotion: false, potionIds: [9] }
  });
  // Conta 3: listas vazias.
  const c3 = conta({
    balls: { 1: 5 },
    items: { 10: 5 },
    automation: { ballIds: [], autoRevive: true, reviveIds: [], autoPotion: true, potionIds: [] }
  });
  // Conta 4: campo ausente (autoPotion não veio); revive continua confirmado.
  const c4 = conta({
    balls: { 1: 5 },
    items: { 10: 9, 20: 4 },
    automation: { ballIds: [1], autoRevive: true, reviveIds: [20], potionIds: [10] }
  });

  for (const c of [c1, c2, c3, c4]) assert.deepEqual(c.painel().grupos.bolas, indisponivel, 'bolas sem interruptor confirmado');

  const p1 = c1.painel();
  assert.equal(p1.grupos.pocoes.disponivel, true);
  assert.equal(p1.grupos.pocoes.ativo, true);
  assert.equal(p1.grupos.pocoes.duracaoTexto, 'sem consumo medido');
  assert.equal(p1.grupos.revives.disponivel, true);
  assert.equal(p1.grupos.revives.ativo, true);
  assert.equal(p1.alerta, false);

  const p2 = c2.painel();
  assert.equal(p2.grupos.revives.disponivel, true, '1 revive na lista e quantidade 1');
  assert.equal(p2.grupos.revives.ativo, true);
  assert.equal(p2.grupos.pocoes.disponivel, true);
  assert.equal(p2.grupos.pocoes.ativo, false, 'autoPotion falso desliga');
  assert.equal(p2.grupos.pocoes.aviso, null);

  for (const chave of ['bolas', 'pocoes', 'revives']) assert.deepEqual(c3.painel().grupos[chave], indisponivel, 'lista vazia: ' + chave);

  const p4 = c4.painel();
  assert.deepEqual(p4.grupos.pocoes, indisponivel, 'sem autoPotion o grupo fica indisponível');
  assert.equal(p4.grupos.revives.disponivel, true);
  assert.equal(p4.grupos.revives.ativo, true);

  // Conta 1: só os IDs das listas contam (o item 99 fora das listas não segura o estoque).
  c1.avancar(5 * 60000);
  c1.estado({
    balls: { 1: 50 },
    items: { 10: 0, 12: 0, 99: 9999, 20: 0 },
    automation: { ballIds: [1], autoRevive: true, reviveIds: [20], autoPotion: true, potionIds: [10, 12] }
  });
  const avisos = c1.ler(true);
  const p1fim = c1.painel();
  assert.equal(p1fim.grupos.pocoes.aviso, 'zerado');
  assert.equal(p1fim.grupos.revives.aviso, 'zerado');
  assert.ok(avisos.includes('Estoque de poções zerado.'));
  assert.ok(avisos.includes('Estoque de revives zerado.'));
});

test('zero confirmado vira aviso; ausência de quantidade ou de formato não vira zero', () => {
  // Zero de verdade em poção (com autoPotion ligado); revive selecionado sem chave em items.
  const c = conta({
    balls: { 1: 0 },
    items: { 10: 0 },
    automation: { ballIds: [1], autoRevive: true, reviveIds: [11], autoPotion: true, potionIds: [10] }
  });
  const p = c.painel();
  assert.deepEqual(p.grupos.bolas, indisponivel);
  assert.equal(p.grupos.pocoes.disponivel, true);
  assert.equal(p.grupos.pocoes.aviso, 'zerado');
  assert.deepEqual(p.grupos.revives, indisponivel, 'quantidade ausente não é zero');
  assert.equal(p.alerta, true);

  const casos = [
    ['quantidade texto', { balls: {}, items: { 10: '5' }, automation: { autoPotion: true, potionIds: [10] } }],
    ['quantidade negativa', { balls: {}, items: { 10: -1 }, automation: { autoPotion: true, potionIds: [10] } }],
    ['id texto na lista', { balls: {}, items: { 10: 5 }, automation: { autoPotion: true, potionIds: ['10'] } }],
    ['interruptor texto', { balls: {}, items: { 10: 5 }, automation: { autoPotion: 'true', potionIds: [10] } }],
    ['lista ausente', { balls: {}, items: { 10: 5 }, automation: { autoPotion: true } }],
    ['sem automation', { balls: {}, items: { 10: 5 } }],
    ['sem items', { balls: {}, automation: { autoPotion: true, potionIds: [10] } }]
  ];
  for (const [nome, fixture] of casos) {
    assert.deepEqual(conta(fixture).painel().grupos.pocoes, indisponivel, nome);
  }
});

test('dado velho: sem quadro recente a entrada some e o painel fica indisponível', () => {
  const c = conta({
    balls: { 1: 5 },
    items: { 10: 5, 20: 2 },
    automation: { ballIds: [1], autoRevive: true, reviveIds: [20], autoPotion: true, potionIds: [10] }
  });
  assert.equal(c.painel().grupos.pocoes.disponivel, true);
  assert.equal(c.painel().grupos.revives.disponivel, true);
  c.avancar(120001);
  assert.equal(c.game.entradaEstoque(), null, 'passou da janela de 2 min');
  for (const chave of ['bolas', 'pocoes', 'revives']) assert.deepEqual(c.painel().grupos[chave], indisponivel, 'dado velho: ' + chave);
  assert.equal(c.painel().alerta, false);
  // Quadro novo com os campos confirma de novo.
  c.estado({
    balls: { 1: 5 },
    items: { 10: 4, 20: 2 },
    automation: { ballIds: [1], autoRevive: true, reviveIds: [20], autoPotion: true, potionIds: [10] }
  });
  assert.equal(c.painel().grupos.pocoes.disponivel, true);
  assert.equal(c.painel().grupos.revives.disponivel, true);
});

test('diagnóstico mostra nome de interruptor booleano fora do vocabulário antigo, sem valores nem chaves privadas', () => {
  const stock = {
    balls: { 1: 50 },
    items: { 10: 5 },
    automation: {
      ballIds: [1], autoRevive: true, reviveIds: [10], autoPotion: true, potionIds: [10],
      autoThrow: true, NickPrivado: true, 'https://url.privada': true, token: 'MeuToken'
    }
  };
  const texto = supportLines({ rows: [{ stock }] }).join('\n');
  assert.match(texto, /autoThrow: booleano/);
  assert.match(texto, /autoRevive: booleano/);
  assert.match(texto, /autoPotion: booleano/);
  assert.doesNotMatch(texto, /NickPrivado|url\.privada|MeuToken/);
});
