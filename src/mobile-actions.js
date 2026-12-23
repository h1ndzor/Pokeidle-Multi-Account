'use strict';

// Ações nomeadas do celular (fase 2). Só a lista fechada abaixo existe e nada
// é ligado por padrão: exige opt-in local, pedido assinado pelo aparelho,
// confirmação nativa no PC e uso único. Na dúvida, erro ou dado inválido, não age.
const crypto = require('node:crypto');
const { performance } = require('node:perf_hooks');

const TTL = 30_000;
const ID = /^[A-Za-z0-9_-]{22}$/;
const LABELS = Object.freeze({
  'hunt.pause': 'Pausar hunt automática',
  'hunt.resume': 'Retomar hunt automática',
  'alerts.mute': 'Silenciar avisos',
  'alerts.unmute': 'Reativar avisos'
});
const NAMES = Object.freeze(Object.keys(LABELS));

const validAccount = n => Number.isInteger(n) && n >= 0 && n <= 3;
const validAction = (action, account) => typeof action === 'string' &&
  Object.hasOwn(LABELS, action) && validAccount(account);

// O op vai na mensagem assinada. Os parâmetros (ação e conta, ou o id do
// pedido) entram nele, então a assinatura cobre exatamente o que será feito.
// Sem ":" porque o parser v1 recusa valores com dois-pontos.
function intentOp(action, account) {
  return validAction(action, account) ? 'acao-intencao/' + action + '/' + account : null;
}
function confirmOp(id) {
  return typeof id === 'string' && ID.test(id) ? 'acao-confirmar/' + id : null;
}
function parseIntentOp(op) {
  if (typeof op !== 'string') return null;
  const match = /^acao-intencao\/([a-z.]+)\/([0-3])$/.exec(op);
  if (!match) return null;
  const account = Number(match[2]);
  return validAction(match[1], account) ? { action: match[1], account } : null;
}
function parseConfirmOp(op) {
  if (typeof op !== 'string') return null;
  const match = /^acao-confirmar\/([A-Za-z0-9_-]{22})$/.exec(op);
  return match ? match[1] : null;
}
const validOp = op => op === 'snapshot' || parseIntentOp(op) !== null || parseConfirmOp(op) !== null;

// Texto fixo para o diálogo e para a auditoria. Nunca inclui texto do pedido.
function summary(action, account) {
  return validAction(action, account) ? LABELS[action] + ' da conta ' + (account + 1) : '';
}

// Travas temporárias em memória. Valem só enquanto o app estiver aberto, não
// editam preferências e não somem ao desligar ou revogar o acesso do celular:
// pausa/ silêncio não se desfazem sozinhos por perda de acesso.
function createMobileHolds() {
  const paused = new Set(), muted = new Set();
  return {
    paused: account => validAccount(account) && paused.has(account),
    muted: account => validAccount(account) && muted.has(account),
    pause(account) { if (!validAccount(account) || paused.has(account)) return false; paused.add(account); return true; },
    resume(account) { return validAccount(account) && paused.delete(account); },
    mute(account) { if (!validAccount(account) || muted.has(account)) return false; muted.add(account); return true; },
    unmute(account) { return validAccount(account) && muted.delete(account); }
  };
}

// Instância por sessão do servidor móvel. `enabled` e `active` são funções de
// confiança do processo principal; `check`/`apply` são síncronas. Um pedido por
// vez: novo pedido enquanto outro está pendente é recusado, não enfileirado.
function createMobileActions({
  enabled, check, apply, confirm, active = () => true, audit,
  now = Date.now, monotonic = () => performance.now(), randomBytes = crypto.randomBytes,
  dialogSlot = { busy: false }
}) {
  if (typeof enabled !== 'function' || typeof check !== 'function' || typeof apply !== 'function' ||
      typeof confirm !== 'function' || typeof active !== 'function' ||
      !dialogSlot || typeof dialogSlot !== 'object') throw new TypeError('Ação móvel inválida');
  let pending = null;
  let previous = null;

  const isEnabled = () => { try { return enabled() === true; } catch { return false; } };
  const isActive = () => { try { return active() === true; } catch { return false; } };
  const label = (action, account) => summary(action, account);
  const record = (event, deviceId, detail) => { try { audit?.record?.(event, deviceId, detail); } catch { /* auditoria não decide a ação */ } };
  // Um único desfecho auditado por pedido: não repetir a negação já registrada.
  const settle = (entry, event) => {
    if (entry.settled) return false;
    entry.settled = true;
    record(event, entry.deviceId, label(entry.action, entry.account));
    return true;
  };
  const refuse = (event, deviceId, detail, status = 403) => {
    record(event, deviceId, detail);
    return { ok: false, status };
  };
  const allowed = (action, account) => {
    try { return check(action, account) === true; } catch { return false; }
  };

  function invalidatePending() {
    if (!pending) return false;
    const old = pending;
    pending = null;
    settle(old, 'action-expired');
    return true;
  }

  // Prazo medido pelos dois relógios: vence o primeiro. Leitura inválida ou
  // regressiva (qualquer um dos relógios) invalida o pedido pendente.
  function tick() {
    let wall, mono;
    try {
      wall = now();
      mono = monotonic();
    } catch {
      invalidatePending();
      return null;
    }
    if (!Number.isSafeInteger(wall) || wall < 0 || !Number.isFinite(mono) || mono < 0 ||
        (previous && (wall < previous.wall || mono < previous.mono))) {
      invalidatePending();
      return null;
    }
    previous = { wall, mono };
    return previous;
  }

  const remaining = (entry, t) =>
    Math.min(entry.start.wall + TTL - t.wall, entry.start.mono + TTL - t.mono);

  function expire(t) {
    if (!pending || remaining(pending, t) > 0) return false;
    const old = pending;
    pending = null;
    settle(old, 'action-expired');
    return true;
  }

  function intent({ action, account, deviceId }) {
    const t = tick();
    if (t === null) return refuse('action-denied', deviceId, 'pedido inválido');
    expire(t);
    if (!validAction(action, account)) return refuse('action-denied', deviceId, 'pedido inválido');
    const detail = label(action, account);
    if (!isEnabled() || !isActive()) return refuse('action-off', deviceId, detail);
    if (pending) return refuse('action-denied', deviceId, detail, 409);
    if (dialogSlot.busy) return refuse('action-denied', deviceId, detail, 409);
    if (!allowed(action, account)) return refuse('action-denied', deviceId, detail);
    const id = randomBytes(16).toString('base64url');
    if (!ID.test(id)) return refuse('action-denied', deviceId, detail);
    const entry = { id, action, account, deviceId, state: 'pending', settled: false,
      start: { wall: t.wall, mono: t.mono } };
    pending = entry;
    record('action-asked', deviceId, detail);
    // O diálogo no PC corre em paralelo; a resposta imediata só diz que o
    // pedido existe. Um único diálogo de ação em voo: o slot só sai quando a
    // promessa termina (resposta, erro, ou pedido inválido antes de abrir).
    Promise.resolve().then(() => {
      if (pending !== entry || entry.state !== 'pending') return;
      dialogSlot.busy = true;
      let asked = false;
      return Promise.resolve().then(() => {
        // Conferir e invocar o diálogo no mesmo passo: cancelar entre a
        // reserva do slot e a abertura não chama confirm.
        if (pending !== entry || entry.state !== 'pending') return;
        asked = true;
        return confirm('Permitir ação pelo celular?',
          detail + '. Confirme somente se foi você que pediu no celular. Cancelar ou negar não executa nada.');
      })
        .then(yes => {
          if (!asked || pending !== entry || entry.state !== 'pending') return;
          const at = tick();
          if (at === null || expire(at)) return;
          if (!isEnabled() || !isActive()) return;
          if (yes !== true || !allowed(action, account)) {
            entry.state = 'denied';
            settle(entry, 'action-denied');
            return;
          }
          entry.state = 'approved';
        }, () => {
          if (asked && pending === entry && entry.state === 'pending') {
            entry.state = 'denied';
            settle(entry, 'action-denied');
          }
        }).finally(() => { dialogSlot.busy = false; });
    });
    return { ok: true, status: 202, effect: true,
      body: { id, action, account, summary: detail, expiresIn: TTL / 1000 } };
  }

  // Consome o pedido uma única vez. Só age se o PC aprovou e a condição continua
  // válida; qualquer erro, mudança ou dúvida devolve recusa sem efeito.
  function confirmIntent({ id, deviceId }) {
    if (typeof id !== 'string' || !ID.test(id)) return refuse('action-denied', deviceId, 'pedido inválido');
    const t = tick();
    if (t === null) return refuse('action-denied', deviceId, 'pedido inválido');
    const entry = pending;
    if (!entry || entry.id !== id || entry.deviceId !== deviceId)
      return refuse('action-denied', deviceId, 'pedido inválido', 409);
    if (expire(t)) return { ok: false, status: 409 };
    if (!isEnabled() || !isActive()) {
      pending = null;
      settle(entry, 'action-off');
      return { ok: false, status: 403 };
    }
    if (entry.state === 'pending') return { ok: true, status: 202, body: { state: 'pending',
      expiresIn: Math.max(1, Math.ceil(remaining(entry, t) / 1000)) } };
    pending = null; // uso único, inclusive quando a recusa vem agora
    if (entry.state !== 'approved') return { ok: false, status: 403 };
    if (!allowed(entry.action, entry.account)) {
      settle(entry, 'action-denied');
      return { ok: false, status: 409 };
    }
    let done = false;
    try { done = apply(entry.action, entry.account) === true; } catch { done = false; }
    if (!done) {
      settle(entry, 'action-denied');
      return { ok: false, status: 409 };
    }
    settle(entry, 'action-done');
    return { ok: true, status: 200, effect: true,
      body: { state: 'done', action: entry.action, account: entry.account } };
  }

  // Invalidar um pendente registra um único desfecho fixo na auditoria.
  function cancel(event = 'action-cancelled') {
    if (!pending) return false;
    const old = pending;
    pending = null;
    settle(old, event === 'action-off' ? 'action-off' : 'action-cancelled');
    return true;
  }
  // Encerra o pendente apenas quando ele pertence ao aparelho que perdeu o
  // acesso; revogar outro aparelho não cancela a intenção alheia.
  function cancelForDevice(deviceId) {
    if (!pending || pending.deviceId !== deviceId) return false;
    return cancel();
  }
  return { intent, confirm: confirmIntent, cancel, cancelForDevice };
}

module.exports = { TTL, LABELS, NAMES, validAction, intentOp, confirmOp, parseIntentOp, parseConfirmOp,
  validOp, summary, createMobileHolds, createMobileActions };
