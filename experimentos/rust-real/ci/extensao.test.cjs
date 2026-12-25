'use strict';
// Roda os scripts REAIS da extensão sintética com um `chrome` simulado e compara o que eles relatam com a fixture
// que o julgamento em Rust lê (nucleo/tests/aberturas.rs). Assim a prova inteira é conferida fora do Windows.
// Refazer a fixture: ATUALIZAR=1 node --test experimentos/rust-real/ci/extensao.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ext = f => fs.readFileSync(path.join(__dirname, 'extensao-sintetica', f), 'utf8');
const FIXTURE = path.join(__dirname, '../nucleo/tests/fixtures/aberturas.json');
const nunca = () => new Promise(() => {});
const rejeita = m => async () => { throw new Error(m); };

// Relógio acelerado: os prazos dos scripts são segundos; aqui, 1 s vira 10 ms.
const rapido = (f, ms) => setTimeout(f, ms / 100);

async function rodar({ criar, consultar = async () => [1, 2], worker = 'normal' }) {
  const api = f => f && { create: f };
  const tabs = consultar || criar ? { ...api(criar), ...(consultar && { query: consultar }) } : undefined;
  let ouvinte;
  // O vm troca o objeto global, então o "sou um service worker" é simulado pelo instanceof.
  class ServiceWorkerGlobalScope { static [Symbol.hasInstance]() { return worker !== 'falso'; } }
  const sw = vm.createContext({ ServiceWorkerGlobalScope, setTimeout: rapido, clearTimeout,
    chrome: { windows: api(criar), tabs, runtime: { onMessage: { addListener: f => { ouvinte = f; } } } } });
  sw.self = sw;
  sw.importScripts = f => vm.runInContext(ext(f), sw);
  vm.runInContext(ext('sw.js'), sw);
  const sendMessage = m => {
    if (worker === 'ausente') return Promise.reject(new Error('Could not establish connection. Receiving end does not exist.'));
    if (worker === 'mudo') return nunca();
    return new Promise(ok => { if (ouvinte(m, {}, ok) !== true) setTimeout(() => ok(undefined), 5); });
  };
  const pagina = vm.createContext({ setTimeout: rapido, clearTimeout, chrome: { windows: api(criar), tabs, runtime: { sendMessage } } });
  pagina.window = { open: () => null };
  vm.runInContext(ext('tentar.js') + ext('prova.js'), pagina);
  return JSON.parse(JSON.stringify(await pagina.provarAberturas('n1')));
}

const CENARIOS = {
  'api ausente': { criar: undefined },
  'api ausente sem contagem de abas': { criar: undefined, consultar: null },
  'aceitou': { criar: async () => ({ id: 9 }) },
  'recusou': { criar: rejeita('No current window') },
  'sem resposta': { criar: nunca },
  'worker ausente': { criar: undefined, worker: 'ausente' },
  'worker mudo': { criar: undefined, worker: 'mudo' },
  'worker falso': { criar: undefined, worker: 'falso' },
  'contagem falhou': { criar: undefined, consultar: rejeita('falhou') },
  'contagem sem resposta': { criar: undefined, consultar: nunca },
};

test('os scripts da extensão relatam cada cenário como na fixture do julgamento', async () => {
  const saida = {};
  for (const [nome, c] of Object.entries(CENARIOS)) saida[nome] = await rodar(c);
  if (process.env.ATUALIZAR) fs.writeFileSync(FIXTURE, JSON.stringify(saida, null, 1) + '\n');
  assert.deepEqual(saida, JSON.parse(fs.readFileSync(FIXTURE, 'utf8')));
});

test('falha de comunicação com o worker nunca parece recusa da API', async () => {
  for (const worker of ['ausente', 'mudo']) {
    const r = await rodar({ criar: undefined, worker });
    for (const o of [r.worker, r.operacoes['janela-worker.invalid'], r.operacoes['aba-worker.invalid']]) {
      assert.ok(o.erro && !('fim' in o) && !('api' in o) && !('worker' in o), JSON.stringify(o));
    }
  }
});
