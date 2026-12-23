'use strict';
// Resumo periódico do estoque a cada 6 h: relógio e último envio injetados; nada de timers reais.
// O contrato aqui é o mesmo que o app principal monta (main.js): opt-in, último envio CONFIRMADO,
// tentativa pendente, destino pronto e Não incomodar. A confirmação entra por resultadoResumo.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { criarEstoque, textoResumo, RESUMO_MAX, RESUMO_RETRY_MS } = require('../src/estoque-monitor');
const { createResumoEstoque } = require('../src/estoque-resumo');
const { DEFAULT_TYPES, REMOTE_TYPES } = require('../src/remote-alerts');

const T0 = Date.UTC(2026, 11, 22, 12, 0, 0);
const SEIS_H = 6 * 3600000;
const MIN = 60000;
const RETRY = RESUMO_RETRY_MS;

// Leitor confirmado de teste: entrega { ativo, itens } para cada grupo.
const leitor = (ids, qtd) => () => ({ ativo: true, itens: ids.map((id, i) => ({ id, qtd: qtd[i] })) });
const leitores = {
  bolas: leitor(['1', '2'], [10, 5]),
  pocoes: leitor(['10'], [4]),
  revives: leitor(['20'], [2])
};
const entrada = sessao => ({ sessao, balls: { 1: 10, 2: 5 }, items: { 10: 4, 20: 2 }, automation: {} });
let tokens = 0;
const soResumo = (extra = {}) => ({
  ligado: true, destinoOk: true, silenciado: false, ultimo: null, pendenteEm: null, emVoo: false,
  marcarTentativa: () => 't' + (++tokens),
  confirmar: (token, ok, agora) => { if (ok === true && typeof extra.salvar === 'function') extra.salvar(agora); },
  ...extra
});
const bloqueioDe = chave => (chave === 'destinoOk' ? false : true); // o estado que bloqueia cada chave

function resumosDe(instancia, agora, resumo) {
  const mensagens = instancia.ler(entrada('s1'), agora, false, resumo);
  return mensagens.filter(m => m.startsWith('Estoque — '));
}

test('resumo desligado por padrão: sem opt-in não sai mensagem', () => {
  const e = criarEstoque(leitores);
  assert.deepEqual(resumosDe(e, T0, soResumo({ ligado: false })), []);
  assert.deepEqual(resumosDe(e, T0 + SEIS_H, soResumo({ ligado: false })), []);
});

test('a tentativa marca a pendência; o último envio só é gravado na confirmação', () => {
  const e = criarEstoque(leitores);
  let tentativa = null, salvo = null;
  const resumo = soResumo({ marcarTentativa: ts => { tentativa = ts; return 't'; }, salvar: ts => { salvo = ts; } });
  const saida = resumosDe(e, T0, resumo);
  assert.equal(saida.length, 1);
  assert.match(saida[0], /Bolas: /);
  assert.equal(tentativa, T0, 'a tentativa entra marcada antes da mensagem');
  assert.equal(salvo, null, 'sem confirmação, nada é gravado como último envio');
  e.resultadoResumo(true, T0 + 5000);
  assert.equal(salvo, T0 + 5000, 'confirmação entrega grava o horário do resultado');
  e.resultadoResumo(false, T0 + 6000);
  e.resultadoResumo(true, T0 + 7000);
  assert.equal(salvo, T0 + 5000, 'confirmação sem tentativa em andamento é ignorada');
});

test('falha de entrega não consome as 6 h e vira retentativa depois do intervalo', () => {
  const e = criarEstoque(leitores);
  let tentativas = 0, salvo = null;
  const resumo = extra => soResumo({ marcarTentativa: () => { tentativas++; return 't'; }, salvar: ts => { salvo = ts; }, ...extra });
  assert.equal(resumosDe(e, T0, resumo()).length, 1);
  e.resultadoResumo(false, T0 + MIN);
  assert.deepEqual(resumosDe(e, T0 + MIN, resumo({ pendenteEm: T0 })), [], 'recém-falhada: espera');
  assert.deepEqual(resumosDe(e, T0 + RETRY - MIN, resumo({ pendenteEm: T0 })), [], 'ainda dentro da espera');
  assert.equal(resumosDe(e, T0 + RETRY, resumo({ pendenteEm: T0 })).length, 1, 'vencida a espera, retenta');
  assert.equal(salvo, null);
  e.resultadoResumo(true, T0 + RETRY + 1000);
  assert.equal(salvo, T0 + RETRY + 1000, 'a retentativa confirmada grava o último envio');
});

test('intervalo de 6 h: antes disso não repete; depois, sai de novo', () => {
  const e = criarEstoque(leitores);
  assert.deepEqual(resumosDe(e, T0, soResumo()).length, 1);
  e.resultadoResumo(true, T0);
  assert.deepEqual(resumosDe(e, T0 + SEIS_H - MIN, soResumo({ ultimo: T0 })), [], 'faltando 1 min para 6 h');
  assert.deepEqual(resumosDe(e, T0 + SEIS_H, soResumo({ ultimo: T0 })).length, 1, 'completou 6 h');
});

test('reinício do app: ultimo honrado; pendência recente segura o reenvio na hora', () => {
  const antes = criarEstoque(leitores);
  assert.deepEqual(resumosDe(antes, T0, soResumo()).length, 1);
  antes.resultadoResumo(true, T0);
  // App reiniciou (instância nova) 1 h depois, com o estado guardado no preferences.json:
  const depois = criarEstoque(leitores);
  assert.deepEqual(resumosDe(depois, T0 + 3600000, soResumo({ ultimo: T0 })), []);
  // Tentativa que entrou na fila antes do reinício e não teve resultado: não manda de novo já.
  const emVoo = criarEstoque(leitores);
  assert.deepEqual(resumosDe(emVoo, T0 + 3600000 + 1000, soResumo({ pendenteEm: T0 + 3600000 })), []);
  assert.equal(resumosDe(emVoo, T0 + 3600000 + RETRY, soResumo({ pendenteEm: T0 + 3600000 })).length, 1);
  // Sem horário válido salvo (preferência corrompida), o primeiro envio sai na primeira leitura.
  const corrompida = criarEstoque(leitores);
  assert.deepEqual(resumosDe(corrompida, T0 + 3600000, soResumo({ ultimo: 'x' })).length, 1);
});

test('sem destino ou em Não incomodar nada sai e as 6 h não são consumidas', () => {
  for (const [chave, liberado] of [['destinoOk', { destinoOk: true }], ['silenciado', { silenciado: false }]]) {
    const e = criarEstoque(leitores);
    assert.deepEqual(resumosDe(e, T0, soResumo({ [chave]: bloqueioDe(chave) })), []);
    assert.deepEqual(resumosDe(e, T0 + SEIS_H, soResumo({ [chave]: bloqueioDe(chave) })), [], 'continua sem consumir');
    assert.equal(resumosDe(e, T0 + SEIS_H + MIN, soResumo(liberado)).length, 1, 'liberou, sai uma vez');
  }
});

test('horário do último envio: inteiro; futuro pequeno espera, futuro absurdo recomeça', () => {
  const e = criarEstoque(leitores);
  for (const ruim of [1.5, 'x', 0, -5, Number.NaN, Infinity]) {
    assert.equal(resumosDe(e, T0, soResumo({ ultimo: ruim })).length, 1, 'inválido não paralisa: vira primeiro envio');
  }
  // Relógio que volta (ultimo 30 min no futuro): espera, sem rajada; cadência normal depois.
  const futuro = soResumo({ ultimo: T0 + 30 * MIN });
  assert.deepEqual(resumosDe(e, T0, futuro), []);
  assert.equal(resumosDe(e, T0 + 30 * MIN + SEIS_H, soResumo({ ultimo: T0 + 30 * MIN })).length, 1);
  // Futuro absurdo (2 h, além da tolerância): inválido, um envio só e a cadência recomeça.
  assert.equal(resumosDe(criarEstoque(leitores), T0, soResumo({ ultimo: T0 + 2 * 3600000 })).length, 1);
});

test('períodos perdidos não viram rajada: um resumo só', () => {
  const e = criarEstoque(leitores);
  assert.equal(resumosDe(e, T0, soResumo({ ultimo: T0 - 48 * 3600000 })).length, 1);
  assert.deepEqual(resumosDe(e, T0 + 20000, soResumo({ ultimo: T0 - 48 * 3600000, pendenteEm: T0 })), []);
  assert.deepEqual(resumosDe(e, T0 + SEIS_H - 20000, soResumo({ ultimo: T0, pendenteEm: null })), []);
});

test('fallback legado removido: sem preferência explícita não sai resumo nenhum', () => {
  const e = criarEstoque(leitores);
  assert.deepEqual(resumosDe(e, T0, null), []);
  assert.deepEqual(resumosDe(e, T0 + SEIS_H, null), []);
  assert.deepEqual(e.ler(entrada('s1'), T0 + 2 * SEIS_H, true, null).filter(m => m.startsWith('Estoque — ')), []);
});

// Contrato como o app principal monta: preferências em memória + gravação que pode falhar.
function criarContrato(falhaSave = false) {
  const prefs = { estoqueResumoAt: [0, 0, 0, 0], estoqueResumoTentativaEm: [0, 0, 0, 0] };
  const logs = [];
  const gravar = () => { if (falhaSave) throw new Error('disco cheio'); };
  const resumo = createResumoEstoque({ prefs, gravar, log: aviso => logs.push(/tentativa/.test(aviso) ? 'tentativa' : 'ultimo') });
  const contrato = id => ({ ligado: true, destinoOk: () => true, silenciado: false, ...resumo.contrato(id) });
  return { prefs, logs, contrato, resumo };
}

test('erro de gravação: mensagem sai, memória fica certa e não repete no mesmo uso', () => {
  const { prefs, logs, contrato } = criarContrato(true);
  const e = criarEstoque(leitores);
  const resumo = contrato(0);
  assert.equal(resumosDe(e, T0, resumo).length, 1, 'a tentativa sai mesmo sem conseguir gravar');
  assert.deepEqual(logs, ['tentativa']);
  logs.length = 0;
  e.resultadoResumo(true, T0 + 5000);
  assert.deepEqual(logs, ['ultimo']);
  assert.equal(prefs.estoqueResumoAt[0], T0 + 5000, 'memória com o último envio mesmo com disco falhando');
  assert.equal(prefs.estoqueResumoTentativaEm[0], 0, 'pendência limpa na memória');
  // Reinício com o disco ainda falhando: o horário velho volta do disco; no máximo um envio, sem rajada.
  const deNovo = criarContrato(true);
  const e2 = criarEstoque(leitores);
  assert.equal(resumosDe(e2, T0 + MIN, deNovo.contrato(0)).length, 1);
  assert.deepEqual(resumosDe(e2, T0 + 2 * MIN, deNovo.contrato(0)), [], 'a pendência em memória segura o reenvio');
});

test('conta sem dado fresco é pulada: leitura sem automação confirmada, nenhuma mensagem', () => {
  const e = criarEstoque(leitores);
  const mensagens = e.ler({ sessao: 's1', balls: {}, items: {}, automation: null }, T0, false, soResumo());
  assert.deepEqual(mensagens, []);
});

test('texto do resumo é limitado e só usa rótulos dos grupos', () => {
  const e = criarEstoque(leitores);
  const [msg] = resumosDe(e, T0, soResumo());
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

test('backup nunca leva a opção do resumo nem os horários operacionais', () => {
  const { exportOf, parseBackup, mergeInto } = require('../src/backup');
  const saved = { accountCount: 3, remote: { channel: 'ntfy', secret: 'https://ntfy.sh/topico', chat: '', types: { ...DEFAULT_TYPES, estoqueResumo: true } },
    estoqueResumoAt: [1, 2, 3, 4], estoqueResumoTentativaEm: [5, 6, 7, 8] };
  const fora = exportOf(saved, { version: '1.4.0', now: () => T0 });
  assert.equal(fora.preferencias.remote, undefined, 'remote inteiro (e o opt-in do resumo) fica de fora');
  assert.equal(fora.preferencias.estoqueResumoAt, undefined, 'último envio não sai');
  assert.equal(fora.preferencias.estoqueResumoTentativaEm, undefined, 'tentativa não sai');
  assert.equal(fora.preferencias.accountCount, 3, 'o que é da lista continua indo');
  // Importação: um arquivo que traga as chaves na mão as tem descartadas, e o destino mantém as suas.
  const texto = JSON.stringify({ app: 'pokeidle-multi', formato: 1, versao: '1.4.0', criadoEm: '2026-12-23T03:00:00.000Z',
    preferencias: { accountCount: 2, estoqueResumoAt: [9, 9, 9, 9], estoqueResumoTentativaEm: [9, 9, 9, 9] } });
  const lido = parseBackup(texto);
  assert.equal(lido.ok, true);
  assert.equal(lido.preferencias.estoqueResumoAt, undefined);
  assert.equal(lido.preferencias.estoqueResumoTentativaEm, undefined);
  assert.equal(lido.preferencias.accountCount, 2);
  const misturado = mergeInto({ estoqueResumoAt: [1, 0, 0, 0], estoqueResumoTentativaEm: [0, 2, 0, 0] }, lido.preferencias);
  assert.deepEqual(misturado.estoqueResumoAt, [1, 0, 0, 0], 'destino mantém o último envio dele');
  assert.deepEqual(misturado.estoqueResumoTentativaEm, [0, 2, 0, 0], 'destino mantém a pendência dele');
});

test('tentativa por token: enquanto viva não abre outra; retorno antigo ou repetido não resolve a nova', () => {
  const prefs = { estoqueResumoAt: [0, 0, 0, 0], estoqueResumoTentativaEm: [0, 0, 0, 0] };
  const r = createResumoEstoque({ prefs });
  const t1 = r.marcarTentativa(0, T0);
  assert.ok(t1 !== null);
  assert.equal(r.marcarTentativa(0, T0 + 1000), null, 'pedido ainda vivo não abre outra tentativa');
  assert.equal(r.contrato(0).emVoo, true);
  assert.equal(r.confirmar(0, t1, false, T0 + 2000), true, 'falha conclui a tentativa viva');
  assert.equal(prefs.estoqueResumoTentativaEm[0], T0, 'a pendência fica no horário da tentativa');
  assert.equal(r.contrato(0).emVoo, false);
  const t2 = r.marcarTentativa(0, T0 + RETRY);
  assert.ok(t2 !== null && t2 !== t1);
  assert.equal(r.confirmar(0, t1, true, T0 + RETRY + 1000), false, 'retorno atrasado da tentativa antiga é ignorado');
  assert.equal(prefs.estoqueResumoAt[0], 0, 'não grava o último envio pelo token antigo');
  assert.equal(r.confirmar(0, t2, true, T0 + RETRY + 2000), true);
  assert.equal(prefs.estoqueResumoAt[0], T0 + RETRY + 2000);
  assert.equal(prefs.estoqueResumoTentativaEm[0], 0, 'sucesso limpa a pendência');
  assert.equal(r.confirmar(0, t2, true, T0 + RETRY + 3000), false, 'retorno repetido não regrava');
  assert.equal(prefs.estoqueResumoAt[0], T0 + RETRY + 2000);
});

test('tentativa viva bloqueia nova tentativa mesmo com o prazo de retentativa vencido', () => {
  const e = criarEstoque(leitores);
  const t1 = soResumo({ emVoo: false });
  assert.equal(resumosDe(e, T0, t1).length, 1);
  assert.deepEqual(resumosDe(e, T0 + RETRY + 60000, soResumo({ ultimo: null, pendenteEm: T0, emVoo: true })), [], 'tentativa viva não sobrepõe');
  assert.deepEqual(resumosDe(e, T0 + RETRY + 120000, soResumo({ ultimo: null, pendenteEm: T0, emVoo: false })).length, 1, 'depois de concluída, a retentativa sai');
});

test('persistência real: tentativa e confirmação atravessam arquivo e reabertura; token antigo não resolve a nova', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pokeidle-resumo-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'preferences.json');
  const prefs = { estoqueResumoAt: [0, 0, 0, 0], estoqueResumoTentativaEm: [0, 0, 0, 0] };
  const gravarDe = dados => () => fs.writeFileSync(file, JSON.stringify(dados));
  fs.writeFileSync(file, JSON.stringify(prefs));
  const r1 = createResumoEstoque({ prefs, gravar: gravarDe(prefs) });
  const t1 = r1.marcarTentativa(0, T0);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).estoqueResumoTentativaEm[0], T0, 'a pendência já está no disco antes da mensagem');
  // "Reinício": nova instância lê o arquivo; a tentativa antiga vira pendência (sem pedido vivo) e não pode ser resolvida pelo token antigo.
  const prefs2 = JSON.parse(fs.readFileSync(file, 'utf8'));
  const r2 = createResumoEstoque({ prefs: prefs2, gravar: gravarDe(prefs2) });
  assert.deepEqual([r2.contrato(0).emVoo, r2.contrato(0).pendenteEm, r2.contrato(0).ultimo], [false, T0, null]);
  assert.equal(r2.confirmar(0, t1, true, T0 + 1000), false, 'token de antes do reinício não resolve tentativa nova');
  const t2 = r2.marcarTentativa(0, T0 + RETRY);
  assert.ok(t2 !== t1);
  assert.equal(r2.confirmar(0, t2, true, T0 + RETRY + 5000), true);
  const prefs3 = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual([prefs3.estoqueResumoAt[0], prefs3.estoqueResumoTentativaEm[0]], [T0 + RETRY + 5000, 0], 'confirmação gravada e pendência limpa');
  const r3 = createResumoEstoque({ prefs: prefs3 });
  assert.deepEqual([r3.contrato(0).ultimo, r3.contrato(0).pendenteEm, r3.contrato(0).emVoo], [T0 + RETRY + 5000, null, false]);
});

test('falha de gravação mantém a memória da sessão e só registra o motivo', () => {
  const prefs = { estoqueResumoAt: [0, 0, 0, 0], estoqueResumoTentativaEm: [0, 0, 0, 0] };
  const logs = [];
  const r = createResumoEstoque({ prefs, gravar: () => { throw new Error('disco cheio'); }, log: aviso => logs.push(aviso) });
  const token = r.marcarTentativa(0, T0);
  assert.ok(token !== null);
  assert.equal(prefs.estoqueResumoTentativaEm[0], T0, 'pendência em memória mesmo sem disco');
  assert.equal(r.contrato(0).emVoo, true);
  assert.equal(r.confirmar(0, token, true, T0 + 5000), true);
  assert.equal(prefs.estoqueResumoAt[0], T0 + 5000, 'último envio em memória mesmo sem disco');
  assert.deepEqual(logs.length, 2);
  assert.ok(logs.every(texto => typeof texto === 'string' && !/\d{4,}/.test(texto)), 'log sem dados sensíveis');
});

test('o processo principal usa o controle por conta fora do estado do jogo', () => {
  const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
  const monitor = fs.readFileSync(path.join(__dirname, '../src/monitor.js'), 'utf8');
  assert.match(main, /const resumoEstoque = createResumoEstoque\(\{\s*prefs: config,\s*gravar: \(\) => save\(\),/);
  assert.match(main, /\.\.\.resumoEstoque\.contrato\(id\)/);
  assert.match(monitor, /const token = instancia\.tentativaResumo\?\.\(\)/);
  assert.match(monitor, /base\.confirmar\(token, ok === true, now\(\)\)/);
  assert.equal(/estoques\.get\(id\); if \(instancia\) instancia\.resultadoResumo/.test(monitor), false, 'a confirmação não depende mais da instância esquecível');
});
