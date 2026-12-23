'use strict';

// Somente origem canônica. Não normalizar caminhos, escapes ou credenciais.
function validOrigin(value) {
  if (typeof value !== 'string' || value.length > 267 ||
      !/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.ts\.net(?::[1-9]\d{0,4})?$/.test(value)) return false;
  try {
    const url = new URL(value);
    return url.origin === value && url.hostname.split('.').every(label =>
      label.length <= 63 && !label.startsWith('xn--') &&
      !label.startsWith('-') && !label.endsWith('-') && label !== 'localhost');
  } catch { return false; }
}

const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{12}$/.test(value);
function validCommand(name, value) {
  switch (name) {
    case 'mobile-status':
    case 'mobile-serve-check':
    case 'mobile-start':
    case 'mobile-stop':
    case 'mobile-pair-open':
    case 'mobile-revoke-all':
      return value === undefined;
    case 'mobile-set-origin': return validOrigin(value);
    case 'mobile-actions-opt-in': return typeof value === 'boolean';
    case 'mobile-revoke': return validId(value);
    case 'mobile-pair-approve':
      return !!value && typeof value === 'object' && !Array.isArray(value) &&
        Object.keys(value).length === 3 && ['id','fingerprint','approve'].every(k => Object.hasOwn(value,k)) &&
        validId(value.id) && typeof value.approve === 'boolean' &&
        typeof value.fingerprint === 'string' && /^[A-F0-9]{4}(?:-[A-F0-9]{4}){3}$/.test(value.fingerprint);
    default: return false;
  }
}

function preferences(saved) {
  return { enabled: false, origin: validOrigin(saved?.origin) ? saved.origin : '' };
}

module.exports = { validOrigin, validCommand, preferences };
