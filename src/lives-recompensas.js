// Só política e expressões constantes. Um clique é uma tentativa, não prova de crédito.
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
  return actions.includes(action) && config.acceptedRisk === true && config.enabled === true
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

// Funções abaixo serializadas no mundo isolado. Não aceitar botão coberto,
// fora da área visível, de submissão ou dentro de link.
function safeButton(button, clickable) {
  if (!clickable(button) || button.form || button.closest('a, [inert], [aria-hidden="true" i]')) return false;
  const { left, top, width, height } = button.getBoundingClientRect();
  const hit = document.elementFromPoint(left + width / 2, top + height / 2);
  return !!hit && button.contains(hit);
}

function chest(isKick, safe, clickable) {
  const root = document.querySelector(isKick
    ? '[data-testid="channel-points"], [data-testid="channel-points-summary"], [class~="channel-points"]'
    : '[data-test-selector="community-points-summary"]');
  if (!root) return 'missing';
  let found = false;
  const bonus = /^(claim (bonus|channel points|bonus points)|resgatar (b[oô]nus|pontos do canal|pontos de b[oô]nus))$/i;
  for (const button of root.querySelectorAll('button[aria-label]')) {
    const label = (button.getAttribute('aria-label') || '').trim();
    if (!bonus.test(label) || button.closest('[role="dialog"], [role="menu"]')) continue;
    const text = button.textContent.trim();
    if (text && !bonus.test(text)) continue;
    found = true;
    if (!safe(button, clickable)) continue;
    button.click();
    return 'clicked';
  }
  return found ? 'idle' : 'missing';
}

function daily(follow, safe, clickable, pick) {
  const dailyName = /^(daily rewards?|recompensas? di[aá]rias?)$/i;
  const items = [];
  let found = false;
  for (const el of document.querySelectorAll('button')) {
    const text = el.textContent.trim();
    const label = (el.getAttribute('aria-label') || el.getAttribute('title') || '').trim();
    const tracker = dailyName.test(label || text) && (!text || dailyName.test(text));
    // Um "Claim" genérico em outra parte da página não é o prêmio diário.
    if (!tracker && !/^(claim reward|resgatar recompensa|coletar recompensa|reivindicar recompensa)$/i.test(text)) continue;
    if (!tracker && label && label.toLowerCase() !== text.toLowerCase()) continue;
    const panel = el.closest('[role="dialog"], [aria-modal="true"], [data-testid="daily-reward"], section');
    const title = panel?.getAttribute('aria-label') || panel?.querySelector('h1,h2,h3,h4,[role="heading"]')?.textContent;
    const context = dailyName.test(title?.trim()) ? title : '';
    if (!tracker && context) found = true;
    if ((tracker || context) && safe(el, clickable)) items.push({ el, text, label, context });
  }
  const { claim, tracker } = pick(items);
  if (claim >= 0) {
    items[claim].el.click();
    return 'clicked';
  }
  if (!follow && tracker >= 0) {
    items[tracker].el.click();
    return 'tracker';
  }
  return found ? 'idle' : 'missing';
}

function rewardScript(platform, action, follow = false) {
  const isKick = platform === 'kick';
  if (!isKick && platform !== 'twitch') throw Error('Plataforma inválida.');
  if (action === 'mostrarPontos') return isKick
    ? `((parsePoints) => (${kick.screenPoints})()?.value ?? null)(${kick.parsePoints})`
    : `(${twitch.parsePoints})(document.querySelector('[data-test-selector="community-points-summary"]')?.textContent)`;
  if (action === 'autoBau') return `(${chest})(${isKick}, ${safeButton}, ${twitch.clickable})`;
  if (isKick && action === 'dailyKick') return `(${daily})(${follow === true}, ${safeButton}, ${twitch.clickable}, ${kick.dailyPick})`;
  throw Error('Recompensa inválida.');
}

module.exports = { actions, interval, initial, empty, due, failure, missingWarning, finish, rewardScript };
