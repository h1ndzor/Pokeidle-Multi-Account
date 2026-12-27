// Gera fixtures/process_usage.json rodando src/process-usage.js com processos inventados.
'use strict';
const path = require('node:path');
const { sorteio, gravar } = require('./gerar-comum.cjs');
const uso = require('../../../../src/process-usage');
const r = sorteio(64);
const usos = [];
for (let i = 0; i < 300; i++) {
  const itens = Array.from({ length: r.inteiro(0, 6) }, () => ({ pid: r.inteiro(1, 5), creationTime: 1, cpu: { percentCPUUsage: r.inteiro(0, 1000) / 10 }, ...(r.chance(0.9) ? { memory: { workingSetSize: r.um([0, 1, 1024, 12345, -5, 987654]) } } : {}) }));
  const privado = Object.fromEntries([1, 2, 3, 4, 5].flatMap(p => r.chance(0.9) ? [[p, r.um([0, 1.5, 200.25, -1, 0.1])]] : []));
  const plataforma = r.um(['win32', 'linux']), set = r.chance(0.9) ? { get: m => privado[m.pid] } : undefined;
  usos.push({ itens, privado: set ? privado : {}, plataforma, sai: uso.summarize(itens, plataforma, set), cada: itens.map(m => uso.memoryMb(m, plataforma, set)) });
}
gravar(path.join(__dirname, 'fixtures'), 'process_usage', { usos });
