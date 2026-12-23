'use strict';

// Ponte síncrona entre as ações do celular e o processo principal.
//
// Ponto único de efetivação: a trava em memória (pausa do Auto-hunt ou
// silêncio de avisos). Falha antes dele (condição falsa, exceção na trava)
// não deixa efeito. Falha depois dele (interromper o motor, observar o
// Auto-hunt, publicar a tela) é apenas registrada: o efeito já aconteceu e a
// resposta continua sendo sucesso, sem virar recusa nem repetir a ação.
function createMobileActionHost({
  getConfig, getAccounts, getGate, isClosing, isChanging, holds,
  getExecutor, getMotor, observe, publish, report = () => {}
}) {
  if ([getConfig, getAccounts, getGate, isClosing, isChanging, getExecutor, getMotor, observe, publish]
    .some(fn => typeof fn !== 'function') ||
      !holds || ['paused', 'muted', 'pause', 'resume', 'mute', 'unmute'].some(name => typeof holds[name] !== 'function'))
    throw new TypeError('Ação móvel inválida');

  function safe(fn) {
    try { fn(); } catch (error) {
      try { report(error); } catch { /* o registro não decide o efeito */ }
    }
  }

  function check(action, account) {
    if (typeof action !== 'string' || !Number.isInteger(account) || account < 0 || account >= 4) return false;
    const config = getConfig();
    if (!config || getGate().locked || isClosing()) return false;
    if (account >= config.accountCount || config.enabled[account] !== true) return false;
    if (isChanging(account)) return false;
    const wc = getAccounts()[account]?.view?.webContents;
    if (!wc || wc.isDestroyed()) return false;
    if (action === 'hunt.pause')
      return config.autoHunt[account] === true && !holds.paused(account) && !getExecutor().busy(account);
    if (action === 'hunt.resume') return holds.paused(account);
    if (action === 'alerts.mute') return !holds.muted(account);
    if (action === 'alerts.unmute') return holds.muted(account);
    return false;
  }

  function apply(action, account) {
    if (!check(action, account)) return false;
    let after;
    // A trava é o ponto de efetivação. A partir daqui o efeito está aplicado.
    if (action === 'hunt.pause') {
      if (!holds.pause(account)) return false;
      after = () => getMotor().interromper(account);
    } else if (action === 'hunt.resume') {
      if (!holds.resume(account)) return false;
      after = () => observe(account);
    } else if (action === 'alerts.mute') {
      if (!holds.mute(account)) return false;
      after = null;
    } else if (action === 'alerts.unmute') {
      if (!holds.unmute(account)) return false;
      after = null;
    } else return false;
    if (after) safe(after);
    safe(publish);
    return true;
  }

  return { check, apply };
}

module.exports = { createMobileActionHost };
