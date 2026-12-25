// Gera fixtures/lives_recompensas.json rodando src/lives-recompensas.js com entradas sintéticas.
'use strict';
const js = require('../../../../src/lives-recompensas');
const twitch = require('../../../../src/twitch-farm');
const kick = require('../../../../src/kick-userscript');
const { tentar, gravar } = require('./gerar-comum.cjs');

const travas = [];
for (const failures of [0, 1, 2, 3, 4]) for (const misses of [0, 2, 3]) for (const follow of [false, true]) travas.push({ next: 5000, failures, misses, follow });
const resultados = [undefined, null, 'clicked', 'tracker', 'idle', 'missing', '', 'Clicked', 0, 7, -1, 1.5, 1e12, 1e12 + 1, '7', true, false, [], {}, { points: 3 }];
const fim = [];
for (const acao of js.actions) for (const trava of travas) for (const resultado of resultados) for (const agora of [0, 1798167600123]) {
  fim.push({ acao, trava, resultado, agora, saida: js.finish(acao, trava, resultado, agora) });
}
const configs = [{ acceptedRisk: true, enabled: true, autoBau: true, mostrarPontos: true, dailyKick: true }];
for (const k of Object.keys(configs[0])) configs.push({ ...configs[0], [k]: false }, { ...configs[0], [k]: 1 });
const devidas = [];
for (const acao of js.actions) for (const config of configs) for (const trava of travas) for (const agora of [4999, 5000]) devidas.push({ acao, config, trava, agora, saida: js.due(acao, config, trava, agora) });

// Identifica a expressão pelo corpo, sem copiar o script para a fixture.
const nome = s => s.includes('document.querySelector(\'[data-test-selector="community-points-summary"]\')?.textContent') && s.includes(String(twitch.parsePoints)) ? ['saldo', false]
  : s.includes(String(kick.screenPoints)) ? ['saldo', true]
  : s.startsWith('(function chest') ? ['bau', /\)\(true, function safeButton/.test(s)]
  : s.startsWith('(function daily') ? ['daily', /\)\(true, function safeButton/.test(s)] : ['?', s];
const scripts = [];
for (const plataforma of ['twitch', 'kick', 'x', '']) for (const acao of [...js.actions, 'outra', '']) for (const follow of [true, false]) scripts.push({ plataforma, acao, follow, ...tentar(() => nome(js.rewardScript(plataforma, acao, follow))) });
gravar('lives_recompensas', {
  acoes: js.actions.map(a => ({ nome: a, intervalo: js.interval(a), falhas: [0, 1, 2, 3, 4].map(n => js.failure(a, n)), faltas: [0, 1, 2, 3, 4].map(n => js.missingWarning(a, n)) })),
  iniciais: { trava: js.initial(), vazias: js.empty() }, fim, devidas, scripts
});
