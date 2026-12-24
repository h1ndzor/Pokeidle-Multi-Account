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
  const ler = (ligado = false, resumo = null) => estoque.ler(game.entradaEstoque(), t, ligado, resumo);
  const painel = (agora = t) => estoque.painel(game.entradaEstoque(), agora);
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
    ['quantidade ausente', { balls: {}, items: {}, automation: { autoPotion: true, potionIds: [10] } }],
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

test('painel esconde grupo com items ou automation vencido e recalcula o alerta sem chamar ler', () => {
  const fixture = {
    balls: { 1: 5 },
    items: { 10: 0, 20: 2 },
    automation: { ballIds: [1], autoPotion: true, potionIds: [10], autoRevive: true, reviveIds: [20] }
  };
  // Só a automação chega aos 119 s: aos 121 s items venceu, mesmo com a sessão igual.
  const c1 = conta(fixture);
  assert.equal(c1.painel().grupos.pocoes.aviso, 'zerado');
  assert.equal(c1.painel().alerta, true);
  c1.avancar(119000);
  c1.estado({ automation: fixture.automation });
  c1.avancar(2000);
  const e1 = c1.game.entradaEstoque();
  assert.notEqual(e1, null, 'automação fresca mantém a entrada');
  assert.equal(e1.items, undefined, 'items venceu');
  assert.notEqual(e1.automation, undefined);
  const p1 = c1.painel();
  assert.deepEqual(p1.grupos.pocoes, indisponivel, 'items vencido esconde poções');
  assert.deepEqual(p1.grupos.revives, indisponivel, 'items vencido esconde revives');
  assert.equal(p1.alerta, false, 'alerta recalculado sem o grupo vencido');
  c1.estado({ items: fixture.items, automation: fixture.automation });
  c1.ler(false);
  assert.equal(c1.painel().grupos.pocoes.disponivel, true, 'quadro novo com os dois campos confirma de novo');

  // Só items chega aos 119 s: aos 121 s a automação venceu.
  const c2 = conta(fixture);
  c2.avancar(119000);
  c2.estado({ items: fixture.items });
  c2.avancar(2000);
  const e2 = c2.game.entradaEstoque();
  assert.notEqual(e2, null, 'items fresco mantém a entrada');
  assert.equal(e2.automation, undefined, 'automação venceu');
  assert.notEqual(e2.items, undefined);
  const p2 = c2.painel();
  assert.deepEqual(p2.grupos.pocoes, indisponivel, 'automação vencida esconde poções');
  assert.deepEqual(p2.grupos.revives, indisponivel, 'automação vencida esconde revives');
  assert.equal(p2.alerta, false, 'alerta recalculado sem o grupo vencido');
});

test('painel recalcula no acesso sem chamar os leitores nem gravar amostra', () => {
  let chamadas = 0;
  const leitor = () => { chamadas++; return { ativo: true, itens: [{ id: '10', qtd: 0 }] }; };
  const instancia = criarEstoque({ pocoes: leitor });
  const entrada = { sessao: 's1', balls: { 1: 5 }, items: { 10: 0 }, automation: { autoPotion: true, potionIds: [10] } };
  instancia.ler(entrada, T0, false);
  assert.equal(chamadas, 1);
  const p = instancia.painel({ ...entrada }, T0 + 60000);
  assert.equal(p.grupos.pocoes.disponivel, true);
  assert.equal(p.grupos.pocoes.duracaoTexto, 'zerado');
  assert.equal(p.grupos.pocoes.aviso, 'zerado');
  assert.equal(p.alerta, true);
  assert.equal(chamadas, 1, 'painel não chama leitor nem grava amostra');
  // Sem automação fresca, o grupo some e o alerta é recalculado sem consultar nem gravar.
  const semAutomacao = instancia.painel({ sessao: 's1', balls: { 1: 5 }, items: { 10: 0 } }, T0 + 61000);
  assert.deepEqual(semAutomacao.grupos.pocoes, indisponivel);
  assert.equal(semAutomacao.alerta, false);
  assert.equal(chamadas, 1);
});

test('zero exato vira zerado no resumo e sem alerta quando a automação está desligada', () => {
  let tokens = 0;
  const resumo = () => ({ ligado: true, destinoOk: true, silenciado: false, ultimo: null, pendenteEm: null, emVoo: false,
    marcarTentativa: () => 't' + (++tokens), confirmar: () => {} });
  // Só poções, zeradas e ligadas: o resumo diz zerado, sem grupos ausentes.
  const c = conta({ balls: {}, items: { 10: 0 }, automation: { autoPotion: true, potionIds: [10] } });
  const comAviso = c.ler(false, resumo());
  assert.equal(c.painel().grupos.pocoes.aviso, 'zerado');
  assert.ok(comAviso.includes('Estoque — Poções: zerado'), comAviso.join('|'));
  assert.ok(comAviso.every(m => !/Bolas|Revives|menos de 1 h/.test(m)));
  // Automação desligada com zero: continua aparece zerado, mas não vira alerta.
  const off = conta({ balls: {}, items: { 10: 0 }, automation: { autoPotion: false, potionIds: [10] } });
  const po = off.painel();
  assert.equal(po.grupos.pocoes.disponivel, true);
  assert.equal(po.grupos.pocoes.ativo, false);
  assert.equal(po.grupos.pocoes.duracaoMs, 0);
  assert.equal(po.grupos.pocoes.duracaoTexto, 'zerado');
  assert.equal(po.grupos.pocoes.aviso, null, 'sem alerta com automação desligada');
  assert.equal(po.alerta, false);
  const semAviso = off.ler(false, resumo());
  assert.ok(semAviso.includes('Estoque — Poções: zerado'), semAviso.join('|'));
});

test('grupo com quantidade fracionária, acima do teto ou soma excedente fica indisponível', () => {
  const casos = [
    ['fracionária', { 10: 1.5 }, { autoPotion: true, potionIds: [10] }],
    ['acima do teto', { 10: 1e12 + 1 }, { autoPotion: true, potionIds: [10] }],
    ['soma excedente', { 10: 6e11, 11: 6e11 }, { autoPotion: true, potionIds: [10, 11] }]
  ];
  for (const [nome, items, automation] of casos) {
    const c = conta({ balls: {}, items, automation });
    assert.deepEqual(c.painel().grupos.pocoes, indisponivel, nome);
  }
  // Soma exatamente no teto é aceita; a excedente não contamina outro grupo.
  const noTeto = conta({ balls: {}, items: { 10: 6e11, 11: 4e11 }, automation: { autoPotion: true, potionIds: [10, 11] } });
  assert.equal(noTeto.painel().grupos.pocoes.disponivel, true);
  const misto = conta({
    balls: {}, items: { 10: 6e11, 11: 6e11, 20: 2 },
    automation: { autoPotion: true, potionIds: [10, 11], autoRevive: true, reviveIds: [20] }
  });
  assert.deepEqual(misto.painel().grupos.pocoes, indisponivel, 'soma excedente rejeita o grupo');
  assert.equal(misto.painel().grupos.revives.disponivel, true);
  assert.equal(misto.painel().alerta, false);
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
  // Quadro novo com valores diferentes: a leitura velha não reaparece sem ler.
  c.estado({
    balls: { 1: 5 },
    items: { 10: 4, 20: 2 },
    automation: { ballIds: [1], autoRevive: true, reviveIds: [20], autoPotion: true, potionIds: [10] }
  });
  assert.deepEqual(c.painel().grupos.pocoes, indisponivel, 'retorno diferente antes de ler não reapresenta a leitura');
  assert.deepEqual(c.painel().grupos.revives, indisponivel, 'retorno diferente antes de ler não reapresenta a leitura');
  assert.equal(c.painel().alerta, false, 'sem leitura válida não há alerta');
  // A leitura seguinte com o quadro novo confirma de novo.
  c.ler(false);
  assert.equal(c.painel().grupos.pocoes.disponivel, true);
  assert.equal(c.painel().grupos.revives.disponivel, true);
});

test('painel não reapresenta leitura vencida quando o quadro volta diferente antes de ler', () => {
  const estoque = criarEstoque();
  const t = T0;
  const entrada = { sessao: 1, items: { 10: 0 }, automation: { autoPotion: true, potionIds: [10] } };
  estoque.ler(entrada, t, false);
  // Ainda vale: mesmos campos → zerado com alerta.
  const p0 = estoque.painel(entrada, t);
  assert.equal(p0.grupos.pocoes.aviso, 'zerado');
  assert.equal(p0.alerta, true);
  // Campo some → indisponível.
  assert.deepEqual(estoque.painel({ ...entrada, items: undefined }, t + 1000).grupos.pocoes, indisponivel);
  // Reposição chega no quadro ANTES de ler: a leitura vencida não reaparece.
  const repost = { ...entrada, items: { 10: 50 } };
  const p1 = estoque.painel(repost, t + 122000);
  assert.deepEqual(p1.grupos.pocoes, indisponivel);
  assert.equal(p1.alerta, false);
  // Interruptor que muda o grupo também vence a leitura.
  const desligada = { ...entrada, automation: { ...entrada.automation, autoPotion: false } };
  assert.deepEqual(estoque.painel(desligada, t + 1000).grupos.pocoes, indisponivel);
  // Renovação dos mesmos valores sem ler no meio: a leitura continua valendo.
  const renovado = { sessao: 1, items: { 10: 0 }, automation: { autoPotion: true, potionIds: [10] } };
  const p2 = estoque.painel(renovado, t + 60000);
  assert.equal(p2.grupos.pocoes.disponivel, true);
  assert.equal(p2.grupos.pocoes.aviso, 'zerado');
  // Depois de ler com o quadro novo: resultado atualizado sem alerta.
  estoque.ler(repost, t + 122000, false);
  const p3 = estoque.painel(repost, t + 122000);
  assert.equal(p3.grupos.pocoes.disponivel, true);
  assert.equal(p3.grupos.pocoes.aviso, null);
  assert.equal(p3.alerta, false);
});

test('quadro que muda items vence a leitura de poções e revives até a leitura seguinte', () => {
  const estoque = criarEstoque();
  const t = T0;
  const entrada = { sessao: 2, items: { 10: 0, 20: 2 },
    automation: { autoPotion: true, potionIds: [10], autoRevive: true, reviveIds: [20] } };
  estoque.ler(entrada, t, false);
  assert.equal(estoque.painel(entrada, t).grupos.revives.aviso, null);
  assert.equal(estoque.painel(entrada, t).alerta, true, 'zerado de poções segue alertando');
  // O revive zerou no quadro novo: items é comum aos dois grupos, então poções
  // e revives ficam indisponíveis até ler() — nenhuma leitura velha reaparece.
  const novo = { sessao: 2, items: { 10: 0, 20: 0 }, automation: entrada.automation };
  const p = estoque.painel(novo, t + 60000);
  assert.deepEqual(p.grupos.pocoes, indisponivel);
  assert.deepEqual(p.grupos.revives, indisponivel);
  assert.equal(p.alerta, false);
  // A leitura seguinte reavalia os dois grupos com os valores novos.
  estoque.ler(novo, t + 60000, false);
  const depois = estoque.painel(novo, t + 60000);
  assert.equal(depois.grupos.pocoes.aviso, 'zerado');
  assert.equal(depois.grupos.revives.aviso, 'zerado');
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
