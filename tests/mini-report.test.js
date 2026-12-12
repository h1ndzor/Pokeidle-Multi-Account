const test = require('node:test');
const assert = require('node:assert/strict');
const { MINI_HEIGHT, PULSE_LABELS, abbreviated, memoryText, miniReportOf, miniWidth } = require('../src/mini-report');
const format = require('../src/format');

const card = (id, extra = {}) => ({ id, name: 'Nome privado', nick: 'Nick privado', pulse: 'ok', xpH: 123456, goldH: 98765, ...extra });

test('abrevia XP e Gold com o formato da barra e preserva zero', () => {
  assert.equal(abbreviated(123456), format.compact(123456));
  assert.equal(abbreviated(0), '0');
});

test('qualquer valor ausente ou inválido vira travessão, nunca vazio, zero ou NaN', () => {
  for (const value of [undefined, null, NaN, Infinity, -Infinity, -1, '12', '', {}, [], true]) {
    assert.equal(abbreviated(value), '—', String(value));
    assert.ok(abbreviated(value).length > 0);
    assert.ok(!/NaN|Infinity/.test(abbreviated(value)));
  }
});

test('RAM total ausente não inventa medida', () => {
  assert.equal(memoryText(333.6), 'RAM 334 MB');
  assert.equal(memoryText(0), 'RAM 0 MB');
  for (const value of [undefined, null, NaN, Infinity, -1, '200']) assert.equal(memoryText(value), 'RAM —');
});

test('mantém a ordem da grade e mostra somente o número da conta', () => {
  const model = miniReportOf({ accounts: [card(2), card(0), card(1)], totalMb: 200 });
  assert.deepEqual(model.accounts.map(account => [account.id, account.number]), [[2, '03'], [0, '01'], [1, '02']]);
  assert.equal(JSON.stringify(model).includes('Nome privado'), false);
  assert.equal(JSON.stringify(model).includes('Nick privado'), false);
  assert.equal(model.accounts[0].xpH, format.compact(123456));
  assert.equal(model.accounts[0].goldH, format.compact(98765));
});

test('pulso tem texto curto acessível e desconhecido falha fechado para aguardando', () => {
  for (const pulse of ['ok', 'waiting', 'slow', 'problem', 'busy', 'off']) {
    const account = miniReportOf({ accounts: [card(0, { pulse })] }).accounts[0];
    assert.equal(account.state, PULSE_LABELS[pulse]);
    assert.ok(account.state.length > 0);
  }
  assert.equal(miniReportOf({ accounts: [card(0, { pulse: 'desconhecido' })] }).accounts[0].state, 'Aguardando dados');
});

test('privacidade remove todas as contas e deixa somente os três totais', () => {
  const model = miniReportOf({ accounts: [card(2), card(0, { xpH: 44, goldH: null })], totalMb: 321, privacy: true });
  assert.equal(model.private, true);
  assert.deepEqual(model.accounts, []);
  assert.deepEqual(model.totals, { xpH: format.compact(123500), goldH: format.compact(98765), ram: 'RAM 321 MB' });
  assert.equal(JSON.stringify(model).includes('Nome privado'), false);
  assert.equal(JSON.stringify(model).includes('Conta'), false);
});

test('totais sem nenhuma leitura ficam ausentes; leituras parciais somam só as presentes', () => {
  const model = miniReportOf({ accounts: [card(0, { xpH: null, goldH: undefined }), card(1, { xpH: NaN, goldH: 10 })], totalMb: null, privacy: true });
  assert.deepEqual(model.totals, { xpH: '—', goldH: '10', ram: 'RAM —' });
});

test('sem contas ainda há totais e ausências explícitas', () => {
  assert.deepEqual(miniReportOf(), { private: false, accounts: [], totals: { xpH: '—', goldH: '—', ram: 'RAM —' } });
  assert.deepEqual(miniReportOf({ accounts: null }).accounts, []);
});

test('ids fora das quatro posições não produzem número vazio ou NaN', () => {
  const model = miniReportOf({ accounts: [card(-1), card(4), card(1.5), card('1'), null, card(1)] });
  assert.deepEqual(model.accounts.map(account => account.number), ['02']);
});

test('altura é uma linha e largura acompanha os lugares, com limites seguros', () => {
  assert.equal(MINI_HEIGHT, 28);
  assert.deepEqual([0, 1, 2, 3, 4].map(miniWidth), [260, 266, 406, 546, 686]);
  assert.equal(miniWidth(-2), 260);
  assert.equal(miniWidth(99), 686);
  assert.equal(miniWidth('4'), 686);
});
