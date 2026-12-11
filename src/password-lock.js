// Registro local, independente das preferências. Um arquivo ilegível nunca desativa o bloqueio.
const fs = require('node:fs');
const crypto = require('node:crypto');
const PARAMS = Object.freeze({ N: 32768, r: 8, p: 1 });
const intervals = [0, 5, 15, 30, 60];
function derive(password, salt) {
  return crypto.scryptSync(password, Buffer.from(salt, 'hex'), 32, { ...PARAMS, maxmem: 64 * 1024 * 1024 });
}
function passwordLock(file, { now = Date.now, log = () => {} } = {}) {
  let record = null, failures = 0, next = 0;
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!/^[0-9a-f]{32}$/.test(data.salt) || !/^[0-9a-f]{64}$/.test(data.hash) ||
      !Object.keys(PARAMS).every(k => data.params?.[k] === PARAMS[k]) || !intervals.includes(data.minutes)) throw Error();
    record = data;
  } catch (error) { if (error.code !== 'ENOENT') record = {}; }
  let locked = Boolean(record);
  if (locked) log('bloqueado');
  function save(data) {
    const tmp = file + '.' + crypto.randomUUID();
    fs.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600, flag: 'wx' });
    fs.renameSync(tmp, file);
    record = data;
  }
  function verify(value) {
    if (now() < next) throw Error('Aguarde antes de tentar novamente.');
    if (!record?.hash || typeof value !== 'string' || value.length > 256 ||
        !crypto.timingSafeEqual(derive(value, record.salt), Buffer.from(record.hash, 'hex'))) {
      const seconds = Math.min(60, 2 ** Math.min(failures++, 6));
      next = now() + seconds * 1000;
      log('tentativa falhou'); throw Error('Senha incorreta. Aguarde ' + seconds + ' s.');
    }
    next = failures = 0;
  }
  function lock() {
    if (!record || locked) return false;
    locked = true; log('bloqueado'); return true;
  }
  return {
    get locked() { return locked; },
    state: () => ({ enabled: Boolean(record), minutes: record?.minutes || 0 }),
    lock, idle: seconds => !!record?.minutes && seconds >= record.minutes * 60 && lock(),
    unlock(value) { if (!locked) throw Error('Não está bloqueado.'); verify(value); locked = false; log('desbloqueado'); },
    update(action, { current, password, confirmation, minutes } = {}) {
      if (locked) throw Error('Aplicativo bloqueado.');
      if (record) verify(current);
      if (action === 'remove' && record) { fs.unlinkSync(file); record = null; return; }
      if (!intervals.includes(minutes)) throw Error('Tempo inválido.');
      if (action !== 'save' || typeof password !== 'string' || [...password].length < 6 ||
          password.length > 256 || password !== confirmation) throw Error('Informe e confirme uma senha com pelo menos 6 caracteres.');
      const salt = crypto.randomBytes(16).toString('hex');
      save({ salt, hash: derive(password, salt).toString('hex'), params: PARAMS, minutes });
    }
  };
}
module.exports = { passwordLock };
