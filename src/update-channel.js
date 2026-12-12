// Sem preferência explícita, acompanhe a versão instalada (inclusive após uma atualização manual).
const valid = value => value === 'stable' || value === 'beta';
function resolve(value, version) {
  if (valid(value)) return value;
  return typeof version === 'string' && /^\d+\.\d+\.\d+-beta(?:\.[0-9A-Za-z-]+)*(?:\+[0-9A-Za-z.-]+)?$/.test(version) ? 'beta' : 'stable';
}
const flags = channel => ({ allowPrerelease: channel === 'beta', allowDowngrade: false });
module.exports = { valid, resolve, flags };
