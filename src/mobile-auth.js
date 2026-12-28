'use strict';

const crypto = require('node:crypto');
const { performance } = require('node:perf_hooks');
// O celular só lê: a única operação que existe é pedir o retrato das contas.
const validOp = op => op === 'snapshot';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const SPKI_PREFIX = Buffer.from('3059301306072a8648ce3d020106082a8648ce3d03010703420004', 'hex');
const deny = status => ({ status, body: { error: 'denied' } });
const exact = (body, fields) => body && typeof body === 'object' && !Array.isArray(body) &&
  Object.keys(body).length === fields.length && fields.every(k => Object.hasOwn(body, k));

// Buffer.from tolera base64 comum, lixo e bits residuais. Exigir ida e volta.
function decode(value, size) {
  if (typeof value !== 'string' || value.length !== Math.ceil(size * 4 / 3)) return null;
  const bytes = Buffer.from(value, 'base64url');
  return bytes.length === size && bytes.toString('base64url') === value ? bytes : null;
}

function parseKey(value) {
  const der = decode(value, 91);
  if (!der || !der.subarray(0, SPKI_PREFIX.length).equals(SPKI_PREFIX)) return null;
  try {
    const key = crypto.createPublicKey({ key: der, format: 'der', type: 'spki' });
    if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails.namedCurve !== 'prime256v1') return null;
    const hash = crypto.createHash('sha256').update(der).digest('hex');
    return { key, fingerprint: hash.slice(0, 16).toUpperCase().match(/..../g).join('-') };
  } catch {
    return null;
  }
}

// Instância exclusiva por origem e execução. Injeções de confiança, nunca do JSON.
// O Map deve ser novo, privado, em RAM. Nenhum callback assíncrono na transação.
function createMobileAuth({
  origin, audit, now = Date.now, monotonic = () => performance.now(),
  randomInt = crypto.randomInt, randomBytes = crypto.randomBytes, devices = new Map(),
  onDeviceLost = null
}) {
  if (typeof origin !== 'string' || !origin.startsWith('https://') || new URL(origin).origin !== origin ||
      !(devices instanceof Map) || devices.size !== 0) throw new TypeError('Configuração móvel inválida');

  let epoch = 0;
  let locked = false;
  let disabled = false;
  let previous;
  let ticket;
  let pending;
  let penalty = 0;
  let blockedUntil = 0;

  function invalidate(all) {
    epoch++;
    cancelPair('denied');
    if (all) {
      for (const id of devices.keys()) revoke(id);
    }
    else for (const device of devices.values()) device.nonces.clear();
  }

  function cancelPair(reason) {
    if (!ticket && !pending) return;
    ticket = pending = null;
    audit?.record(reason);
  }

  // Avisa antes de apagar o último registro do aparelho, para o pedido de ação
  // pendente ser encerrado e auditado enquanto o ordinal ainda existe.
  function deviceLost(id) {
    if (typeof onDeviceLost !== 'function') return;
    try { onDeviceLost(id); } catch { /* a perda do aparelho não depende da ação */ }
  }

  function revoke(id) {
    if (!devices.has(id)) return false;
    deviceLost(id);
    if (!devices.delete(id)) return false;
    audit?.record('revoked', id);
    return true;
  }

  function disable() {
    disabled = true;
    invalidate(true);
  }

  // Prazos vencem pelo primeiro relógio (inclusive suspensão). Cotas e espera
  // usam apenas o monotônico, sem ganho de tentativas adiantando o relógio civil.
  function tick() {
    if (disabled) return null;
    let wall, mono;
    try {
      wall = now();
      mono = monotonic();
    } catch {
      disable();
      return null;
    }
    if (!Number.isSafeInteger(wall) || wall < 0 || !Number.isFinite(mono) || mono < 0 ||
        (previous && (wall < previous.wall || mono < previous.mono))) {
      disable();
      return null;
    }
    previous = { wall, mono };
    const expired = (start, ttl) => mono - start.mono >= ttl || wall - start.wall >= ttl;
    if (ticket && expired(ticket.start, 90_000)) cancelPair('timeout');
    if (pending && expired(pending.start, MIN)) cancelPair('timeout');
    for (const [id, d] of devices) {
      if (expired(d.issued, DAY) || expired(d.last, 30 * MIN)) {
        deviceLost(id);
        devices.delete(id);
        audit?.record('expired', id);
        continue;
      }
      for (const [nonce, entry] of d.nonces) {
        if (expired(entry.start, 30_000)) d.nonces.delete(nonce);
      }
      d.requests = d.requests.filter(t => mono - t < MIN);
    }
    return previous;
  }

  function openPair() {
    const start = tick();
    if (!start || locked || devices.size >= 4 || start.mono < blockedUntil) return null;
    const code = String(randomInt(100_000_000)).padStart(8, '0');
    cancelPair('denied');
    audit?.record('open');
    ticket = { start, code, failures: 0 };
    return { code, expiresIn: 90 };
  }

  function pair(from, body) {
    if (from !== origin) return deny(403);
    if (!exact(body, ['code', 'publicKey']) || typeof body.code !== 'string' ||
        !/^[0-9]{8}$/.test(body.code)) return deny(400);
    const parsed = parseKey(body.publicKey);
    if (!parsed) return deny(400);
    const start = tick();
    if (!start || locked || !ticket) return deny(401);
    if (!crypto.timingSafeEqual(Buffer.from(ticket.code), Buffer.from(body.code))) {
      if (++ticket.failures >= 5) {
        cancelPair('denied');
        penalty = Math.min(penalty ? penalty * 2 : 30_000, 5 * MIN);
        blockedUntil = start.mono + penalty;
      }
      return deny(401);
    }
    ticket = null;
    const deviceId = randomBytes(16).toString('base64url');
    if (devices.size >= 4 || devices.has(deviceId)) return deny(401);
    pending = { deviceId, start, ...parsed };
    return { status: 202, body: { deviceId } };
  }

  // Exclusivo da administração no PC. Não duplicar o código no controlador:
  // consumo, penalidade, revogação e expiração devem sumir da tela juntos.
  function localPair() {
    const time = tick();
    if (!time || locked || (!ticket && !pending)) return null;
    const { start } = ticket || pending;
    const age = Math.max(time.wall - start.wall, time.mono - start.mono);
    const expiresIn = Math.ceil(((ticket ? 90_000 : MIN) - age) / 1000);
    return ticket ? { code: ticket.code, expiresIn } :
      { id: pending.deviceId.slice(0, 12), fingerprint: pending.fingerprint, expiresIn };
  }

  function approval() {
    if (!tick() || !pending) return null;
    return { deviceId: pending.deviceId, fingerprint: pending.fingerprint };
  }

  // O diálogo local responde ao id exato que mostrou, nunca ao "último".
  function decide(deviceId, approve) {
    const issued = tick();
    if (!issued || locked || !pending || pending.deviceId !== deviceId) return false;
    const { key, fingerprint } = pending;
    pending = null;
    if (approve !== true || devices.size >= 4) {
      audit?.record('denied');
      return false;
    }
    devices.set(deviceId, {
      key, fingerprint, origin, scopes: ['read'], issued, last: issued,
      nonces: new Map(), requests: []
    });
    audit?.record('approved', deviceId);
    penalty = 0;
    return true;
  }

  function charge(device, time) {
    if (device.requests.length >= 24) return false;
    device.requests.push(time.mono);
    return true;
  }

  function challenge(from, body) {
    if (from !== origin) return deny(403);
    if (!exact(body, ['deviceId', 'op']) || !validOp(body.op) || !decode(body.deviceId, 16)) return deny(400);
    const start = tick();
    const device = start && devices.get(body.deviceId);
    // Não sinalizar saturação por id: um terceiro pedido não pode revelar um par.
    const admit = device && charge(device, start) && device.nonces.size < 2;
    const nonce = randomBytes(32).toString('base64url');
    // Sem aparelho aprovado, responder mas não alocar estado.
    if (admit) device.nonces.set(nonce, { start, epoch, op: body.op });
    return { status: 200, body: { nonce, expiresIn: 30 } };
  }

  function verify(from, body) {
    if (from !== origin) return deny(403);
    if (!exact(body, ['deviceId', 'nonce', 'signature']) ||
        !decode(body.deviceId, 16) || !decode(body.nonce, 32)) return deny(400);
    const { deviceId, nonce } = body;
    const time = tick();
    const device = time && devices.get(deviceId);
    const entry = device?.nonces.get(nonce);
    device?.nonces.delete(nonce); // consumir antes de qualquer verificação de assinatura
    const admit = device && charge(device, time);
    const signature = decode(body.signature, 64);
    if (!signature) return deny(400);
    if (!admit || !entry || entry.epoch !== epoch || !validOp(entry.op) ||
        device.origin !== from || !device.scopes.includes('read')) return deny(401);
    const message = ['pokeidle-mobile-v1', origin, deviceId, entry.op, nonce].join('\n');
    if (!crypto.verify('sha256', Buffer.from(message),
      { key: device.key, dsaEncoding: 'ieee-p1363' }, signature)) return deny(401);
    device.last = time;
    // Resultado interno, NÃO serializar. Revalidar após await e antes de enviar.
    return {
      status: 200, locked, op: entry.op,
      current: () => !!tick() && epoch === entry.epoch && devices.get(deviceId) === device
    };
  }

  function list() {
    if (!tick()) return [];
    return Array.from(devices, ([deviceId, d]) => ({
      deviceId, fingerprint: d.fingerprint, scopes: [...d.scopes],
      issuedAt: d.issued.wall, lastUsedAt: d.last.wall,
      expiresAt: Math.min(d.issued.wall + DAY, d.last.wall + 30 * MIN)
    }));
  }

  function setLocked(value) {
    if (typeof value !== 'boolean') throw new TypeError('Lock inválido');
    if (locked !== value) {
      locked = value;
      invalidate(false);
    }
  }

  return {
    openPair, pair, localPair, approval, decide, challenge, verify, list, setLocked, disable,
    revoke,
    invalidatePending: () => invalidate(false),
    revokeAll: () => invalidate(true),
    passwordChanged: disable
  };
}

module.exports = { createMobileAuth };
