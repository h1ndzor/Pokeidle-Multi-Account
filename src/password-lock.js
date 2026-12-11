// Registro local, independente das preferências. Um arquivo ilegível nunca desativa o bloqueio.
const fs = require('node:fs');
const crypto = require('node:crypto');
const PARAMS = Object.freeze({ N: 32768, r: 8, p: 1 });
const intervals = [0, 5, 15, 30, 60];
function derive(password, salt) {
  return crypto.scryptSync(password, Buffer.from(salt, 'hex'), 32, { ...PARAMS, maxmem: 64 * 1024 * 1024 });
}
function passwordLock(file, { now = Date.now, log = () => {} } = {}) {
  let record = null;
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data) ||
      Object.keys(data).some(k => !['salt','hash','params','minutes','failures','lastFailure'].includes(k)) ||
      typeof data.salt !== 'string' || typeof data.hash !== 'string' ||
      !data.params || Object.keys(data.params).length !== 3 ||
      !/^[0-9a-f]{32}$/.test(data.salt) || !/^[0-9a-f]{64}$/.test(data.hash) ||
      !Object.keys(PARAMS).every(k => data.params?.[k] === PARAMS[k]) || !intervals.includes(data.minutes)) throw Error();
    if (Object.hasOwn(data, 'failures') || Object.hasOwn(data, 'lastFailure')) {
      if (!Number.isSafeInteger(data.failures) || data.failures < 0 || data.failures > 7 ||
          !Number.isSafeInteger(data.lastFailure) || data.lastFailure < 0 ||
          data.lastFailure > Number.MAX_SAFE_INTEGER - 60000 || (!data.failures && data.lastFailure !== 0)) throw Error();
    } // Registros anteriores não tinham nenhum dos dois campos.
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
    if (!record?.hash) throw Error('Registro de bloqueio indisponível.');
    const failures = record.failures || 0, time = now();
    const delay = count => Math.min(60, 2 ** (count - 1));
    if (failures && time - record.lastFailure < delay(failures) * 1000) throw Error('Aguarde antes de tentar novamente.');
    if (!record?.hash || typeof value !== 'string' || value.length > 256 ||
        !crypto.timingSafeEqual(derive(value, record.salt), Buffer.from(record.hash, 'hex'))) {
      const count = Math.min(7, failures + 1), seconds = delay(count);
      save({ ...record, failures: count, lastFailure: time });
      log('tentativa falhou'); throw Error('Senha incorreta. Aguarde ' + seconds + ' s.');
    }
    if (failures) save({ ...record, failures: 0, lastFailure: 0 });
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
      if (record && action === 'save' && password === '' && confirmation === '') { save({ ...record, minutes }); return; }
      if (action !== 'save' || typeof password !== 'string' || [...password].length < 6 ||
          password.length > 256 || password !== confirmation) throw Error('Informe e confirme uma senha com pelo menos 6 caracteres.');
      const salt = crypto.randomBytes(16).toString('hex');
      save({ salt, hash: derive(password, salt).toString('hex'), params: PARAMS, minutes, failures: 0, lastFailure: 0 });
    }
  };
}
module.exports = { passwordLock };
