// Gera tests/fixtures/compatibilidade.json: os arquivos que o JS original grava num cenário fixo.
// O teste compatibilidade.rs repete o cenário em disco real e compara byte a byte.
process.env.TZ = 'UTC';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const p = require('../../../../src/period-summary');
const h = require('../../../../src/history');
const e = require('../../../../src/estoque');
const { createResumoEstoque } = require('../../../../src/estoque-resumo');
const { gravar } = require('./gerar-comum.cjs');

const T0 = Date.UTC(2026, 11, 10, 23, 59, 0);
const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'compat-'));
const arquivo = path.join(pasta, 'period-stats.json');
const store = p.open(arquivo, fs);
for (let i = 0; i <= 6; i++) {
  for (let conta = 0; conta < 2; conta++) {
    store.sample(conta, { inGame: true, nick: 'sintético', session: { ms: i * 20000, gold: 50 + i * (conta + 1), xpTreinador: 900 + i * 1000 } }, true, T0 + i * 20000, 1);
  }
}
store.record(0, 2, T0); store.record(1, 0, T0 + 120000);
store.flush();
store.claim('daily', ['2026-12-10']);
const periodStats = fs.readFileSync(arquivo, 'utf8');
const csv = h.csv(store.snapshot(), { now: new Date(T0 + 86400000), accountCount: 2 });
fs.rmSync(pasta, { recursive: true });

const prefs = { accountCount: 2, names: ['Conta 1', 'Conta 2'] };
const resumo = createResumoEstoque({ prefs });
resumo.confirmar(0, resumo.marcarTentativa(0, T0), true, T0 + 2000);
resumo.confirmar(1, resumo.marcarTentativa(1, T0 + 1000), false, T0 + 3000);

let estado = e.estadoInicial();
for (let i = 0; i < 8; i++) {
  estado = e.registrar(estado, { balls: { 1: 500 - i * 7 }, items: { 10: 90 - i }, automation: { ballIds: [1], potionIds: [10] },
    catalogoBolas: { 1: 'Poké "Bola"' } }, T0 + i * 4 * 60000 + 0.5);
}

gravar('compatibilidade', { periodStats, csv, preferencias: JSON.stringify(prefs), estoque: e.serializar(estado) });
