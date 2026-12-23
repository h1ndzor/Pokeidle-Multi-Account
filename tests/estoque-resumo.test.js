'use strict';
// Resumo periódico do estoque a cada 6 h: relógio e último envio injetados; nada de timers reais.
const test = require('node:test');
const assert = require('node:assert/strict');
const { criarEstoque, textoResumo, RESUMO_MAX } = require('../src/estoque-monitor');
const { DEFAULT_TYPES, REMOTE_TYPES } = require('../src/remote-alerts');

const T0 = Date.UTC(2026, 11, 22, 12, 0, 0);
const SEIS_H = 6 * 3600000;
const MIN = 60000;

// Leitor confirmado de teste: entrega { ativo, itens } para cada grupo.
const leitor = (ids, qtd) => () => ({ ativo: true, itens: ids.map((id, i) => ({ id, qtd: qtd[i] })) });
const leitores = {
  bolas: leitor(['1', '2'], [10, 5]),
  pocoes: leitor(['10'], [4]),
  revives: leitor(['20'], [2])
};
const entrada = sessao => ({ sessao, balls: { 1: 10, 2: 5 }, items: { 10: 4, 20: 2 }, automation: {} });
const soResumo = (ultimo, salvar = () => {}) => ({ ligado: true, ultimo, salvar });

function resumosDe(instancia, agora, resumo) {
  const mensagens = instancia.ler(entrada('s1'), agora, false, resumo);
  return mensagens.filter(m => m.startsWith('Estoque — '));
}

test('resumo desligado por padrão: sem opt-in não sai mensagem', () => {
  const e = criarEstoque(leitores);
  assert.deepEqual(resumosDe(e, T0, { ligado: false, ultimo: null, salvar: () => {} }), []);
  assert.deepEqual(resumosDe(e, T0 + SEIS_H, { ligado: false, ultimo: null, salvar: () => {} }), []);
});

test('primeiro resumo sai na primeira leitura com dado fresco e o salvar guarda o horário', () => {
  const e = criarEstoque(leitores);
  let salvo = null;
  const resumo = soResumo(null, ts => { salvo = ts; });
  const saida = resumosDe(e, T0, resumo);
  assert.equal(saida.length, 1);
  assert.match(saida[0], /Bolas: /);
  assert.equal(salvo, T0, 'salvar recebe o horário do envio');
});

test('intervalo de 6 h: antes disso não repete; depois, sai de novo', () => {
  const e = criarEstoque(leitores);
  assert.deepEqual(resumosDe(e, T0, soResumo(null, () => {})).length, 1);
  assert.deepEqual(resumosDe(e, T0 + SEIS_H - MIN, soResumo(T0, () => {})), [], 'faltando 1 min para 6 h');
  assert.deepEqual(resumosDe(e, T0 + SEIS_H, soResumo(T0, () => {})).length, 1, 'completou 6 h');
});

test('reinício do app antes de 6 h não repete: o ultimo persistido é honrado', () => {
  const antes = criarEstoque(leitores);
  assert.deepEqual(resumosDe(antes, T0, soResumo(null, () => {})).length, 1);
  // App reiniciou (instância nova) 1 h depois, com o ultimo guardado no preferences.json:
  const depois = criarEstoque(leitores);
  assert.deepEqual(resumosDe(depois, T0 + 3600000, soResumo(T0, () => {})), []);
  // Sem horário válido salvo (preferência corrompida), o primeiro envio sai na primeira leitura.
  const corrompida = criarEstoque(leitores);
  assert.deepEqual(resumosDe(corrompida, T0 + 3600000, soResumo('x', () => {})).length, 1);
});

test('conta sem dado fresco é pulada: leitura sem automação confirmada, nenhuma mensagem', () => {
  const e = criarEstoque(leitores);
  // Leitura sem automation confirmada: os grupos ficam indisponíveis e a conta sai do resumo.
  const mensagens = e.ler({ sessao: 's1', balls: {}, items: {}, automation: null }, T0, false, soResumo(null, () => {}));
  assert.deepEqual(mensagens, []);
});

test('texto do resumo é limitado e só usa rótulos dos grupos', () => {
  const e = criarEstoque(leitores);
  const [msg] = resumosDe(e, T0, soResumo(null, () => {}));
  assert.ok(msg.length <= RESUMO_MAX);
  assert.ok(!/[\u0000-\u001f]/.test(msg));
  assert.match(msg, /^Estoque — Bolas: .+; Poções: .+; Revives: .+$/);
  const painel = { grupos: { bolas: { disponivel: true, duracaoTexto: '9 dias' }, pocoes: { disponivel: false, duracaoTexto: 'indisponível' }, revives: { disponivel: true, duracaoTexto: 'menos de 1 h' } } };
  assert.equal(textoResumo(painel), 'Estoque — Bolas: 9 dias; Revives: menos de 1 h');
});

test('preferência nova nasce desligada e com rótulo na tela', () => {
  assert.equal(DEFAULT_TYPES.estoqueResumo, false);
  assert.equal(typeof REMOTE_TYPES.estoqueResumo, 'string');
});
