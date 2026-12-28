// Só política e expressões constantes. O app não clica em recompensas; só lê o saldo.
'use strict';

const twitch = require('./twitch-farm');
const kick = require('./kick-userscript');

const labels = { autoBau: 'Baú', mostrarPontos: 'Saldo', dailyKick: 'Daily Kick' };
const actions = Object.keys(labels);
const interval = action => action === 'dailyKick' ? 600000 : 30000;
const initial = () => ({ next: 0, failures: 0, misses: 0, follow: false });
const missingLimit = 3;
function missingWarning(action, misses) {
  return misses >= missingLimit
    ? labels[action] + ': botão não encontrado em 3 buscas seguidas. Pode não haver prêmio agora.' : '';
}
const empty = () => ({ pontos: null, bauPronto: false, ultimoResgate: null, erro: '' });

function due(action, config, gate, now) {
  // Baú e Daily não têm mais ação: só a leitura do saldo continua agendada.
  return action === 'mostrarPontos' && actions.includes(action) && config.acceptedRisk === true && config.enabled === true
    && config[action] === true && gate.failures < 3 && now >= gate.next;
}

function failure(action, failures) {
  if (!failures) return '';
  return labels[action] + (failures >= 3 ? ': ação pausada após 3 falhas.' : ': falha temporária.');
}

// 'idle' indica que ainda não há prêmio disponível. Não é um erro de execução.
function finish(action, gate, result, now) {
  const daily = action === 'dailyKick';
  const points = action === 'mostrarPontos';
  const clicked = !points && result === 'clicked';
  const follow = daily && !gate.follow && result === 'tracker';
  // Abrir o painel do Daily ainda não conclui a busca pelo botão de resgate.
  const missing = !points && result === 'missing';
  const misses = follow ? gate.misses : missing ? Math.min(missingLimit, gate.misses + 1) : 0;
  const valid = points ? result === null || twitch.sanitizeReading({ points: result }).points !== null
    : clicked || follow || result === 'idle';
  const failures = missing ? gate.failures : valid ? 0 : gate.failures + 1;
  const patch = {};
  if (points) patch.pontos = valid ? result : null;
  if (action === 'autoBau') patch.bauPronto = clicked;
  if (clicked) patch.ultimoResgate = new Date(now).toISOString();
  // O rastreador apenas abre o painel. Uma única verificação no próximo ciclo,
  // sem temporizador na página; só o runner ainda autorizado pode confirmá-la.
  let delay = interval(action);
  if (daily && clicked) delay = 20 * 3600000;
  else if (follow) delay = 5000;
  else if (failures) delay = Math.max(delay, 60000);
  return { next: now + delay, failures, misses, follow, patch };
}

function rewardScript(platform, action, follow = false) {
  const isKick = platform === 'kick';
  if (!isKick && platform !== 'twitch') throw Error('Plataforma inválida.');
  if (action === 'mostrarPontos') return isKick
    ? `((parsePoints) => (${kick.screenPoints})()?.value ?? null)(${kick.parsePoints})`
    : `(${twitch.parsePoints})(document.querySelector('[data-test-selector="community-points-summary"]')?.textContent)`;
  if (actions.includes(action)) throw Error('Recompensa indisponível.');
  throw Error('Recompensa inválida.');
}

module.exports = { actions, interval, initial, empty, due, failure, missingWarning, finish, rewardScript };
