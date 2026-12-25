// Gera fixtures/lives_memory.json: roteiros de src/lives-memory.js com métricas sintéticas.
'use strict';
const { createLivesMemory } = require('../../../../src/lives-memory');
const { memoryMb } = require('../../../../src/process-usage');
const { sorteio, copia, gravar } = require('./gerar-comum.cjs');

function roteiro(platform) {
  const passos = [], efeitos = [];
  let amb;
  const falhar = v => { if (v === 'lanca') throw Error('lançou'); return v; };
  const guarda = createLivesMemory({
    platform, now: () => amb.agora, os: { totalmem: () => falhar(amb.so).total, freemem: () => amb.so.livre },
    metrics: () => falhar(amb.metricas).map(m => ({ pid: m.pid, ...(m.kb === undefined ? {} : { memory: { workingSetSize: m.kb } }) })),
    privateSet: { get: m => amb.metricas.find(x => x.pid === m.pid)?.privado },
    warn(m) { efeitos.push(['aviso', m]); if (amb.avisoLanca) throw Error('lançou'); }
  });
  const passo = (op, a) => {
    amb = a; efeitos.length = 0;
    const ativas = new Map((a.ativas ?? []).map(j => [j.id, { window: j.semJanela ? undefined : { pid: () => falhar(j.pid), reload() { efeitos.push(['recarregar', j.id]); return falhar(j.recarga ?? true); } } }]));
    const saida = op === 'tick' ? guarda.tick(ativas) : guarda[op]();
    passos.push({ op, amb: copia(a), efeitos: copia(efeitos), aviso: guarda.warning(), ...(op === 'tick' ? { saida } : {}) });
  };
  return { passos, passo };
}
const roteiros = [];
for (const [windows, platform] of [[false, 'linux'], [true, 'win32']]) for (let s = 1; s <= 60; s++) {
  const r = sorteio(s + (windows ? 1000 : 0)), { passos, passo } = roteiro(platform);
  roteiros.push({ windows, passos });
  let agora = r.inteiro(0, 5) * 1000;
  const cheio = r.chance(0.5);
  for (let k = 0; k < 40; k++) {
    agora += r.um([5000, 10000, 29999, 30000, 30001, 300000, 600000]);
    const pids = [11, 22, 33, 33];
    const amb = { agora, so: r.chance(0.05) ? 'lanca' : r.um([{ total: 1000, livre: cheio ? 149 : 150 }, { total: 1000, livre: r.inteiro(0, 400) }, { total: 0, livre: 0 }, { total: 1000, livre: -1 }]),
      metricas: r.chance(0.05) ? 'lanca' : pids.map(pid => ({ pid, ...(r.chance(0.9) ? { kb: r.um([512000, 512001, 700000, 100, 0, -1]) } : {}), ...(r.chance(0.9) ? { privado: r.um([500, 500.1, 900, 0, -1, null]) } : {}) })),
      ativas: ['twitch:a', 'twitch:b', 'kick:c', 'kick:d'].slice(0, r.inteiro(0, 4)).map((id, i) => ({ id, pid: r.chance(0.8) ? pids[i % 3] : r.um([null, 0, -1, 1.5, 99, 'lanca']), recarga: r.chance(0.8) ? true : r.um([false, 'lanca']), ...(r.chance(0.03) ? { semJanela: true } : {}) })) };
    if (r.chance(0.05)) amb.avisoLanca = true;
    // O PID repetido (33) precisa do mesmo conjunto privado nas duas linhas, como o Map real por métrica.
    if (Array.isArray(amb.metricas)) amb.metricas[2].privado = amb.metricas[3].privado = amb.metricas[3].privado ?? null;
    passo(k === 0 ? 'start' : r.chance(0.9) ? 'tick' : r.um(['start', 'start', 'reset']), amb);
  }
}
const mb = [];
for (const windows of [true, false]) for (const n of [undefined, 0, -1, 500, 512000, 512001.5]) mb.push({ windows, n, saida: memoryMb({ memory: { workingSetSize: n } }, windows ? 'win32' : 'linux', new Map()), privado: memoryMb({}, windows ? 'win32' : 'linux', { get: () => n }) });
gravar('lives_memory', { mb, roteiros });
