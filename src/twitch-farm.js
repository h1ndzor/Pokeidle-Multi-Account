// Contrato da vigia: consentimento explícito, destinos fechados e apenas três sinais da página.
'use strict';

const PARTITION = 'persist:pokeidle-twitch';
const CONSENT_TEXT = 'O farming pode violar os termos da Twitch. O risco para a conta é seu. O app não guarda sua senha e a vigia começa desligada.';
const login = new Set(['www.twitch.tv', 'twitch.tv', 'passport.twitch.tv', 'id.twitch.tv']);
const cdns = ['ttvnw.net', 'jtvnw.net', 'twitchcdn.net'];
const neutral = () => ({ playing: false, points: null, claimable: false });

// Dados próprios, sem herança, coerção ou execução de getters.
function field(value, key) {
  try {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return Object.getOwnPropertyDescriptor(value, key)?.value;
    }
  } catch {}
}

function validChannel(name) {
  return typeof name === 'string' && /^[a-zA-Z0-9_]{3,25}$/.test(name) ? name.toLowerCase() : '';
}

// O comando exige os quatro campos; preferências antigas são apenas normalizadas.
function validCommandConfig(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Reflect.ownKeys(value).length !== 4) return false;
  const channel = field(value, 'channel');
  return ['acceptedRisk', 'enabled', 'autoClaim'].every(key => typeof field(value, key) === 'boolean')
    && (channel === '' || Boolean(validChannel(channel)));
}

function normalizeConfig(value) {
  const acceptedRisk = field(value, 'acceptedRisk') === true;
  const enabled = acceptedRisk && field(value, 'enabled') === true;
  return { enabled, acceptedRisk, autoClaim: enabled && field(value, 'autoClaim') === true, channel: validChannel(field(value, 'channel')) };
}

function isAllowedUrl(value, { purpose } = {}) {
  if (purpose !== 'login' && purpose !== 'watch') return false;
  if (typeof value !== 'string' || /[\\\s\x00-\x1f\x7f]/.test(value)) return false;
  // Antes da normalização do navegador: sem credenciais, escapes ou equivalentes Unicode no host.
  if (!/^https:\/\/[a-z0-9.-]+(?::443)?(?:[/?#]|$)/i.test(value)) return false;
  try {
    const host = new URL(value).hostname;
    if (login.has(host)) return true;
    if (purpose !== 'watch' || host.length > 253) return false;
    if (host === 'player.twitch.tv' || host === 'gql.twitch.tv') return true;
    return host.split('.').every(label => !label.startsWith('xn--') && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
      && cdns.some(domain => host.endsWith('.' + domain));
  } catch { return false; }
}

function watchUrl(channel) {
  const name = validChannel(channel);
  if (!name) throw new Error('canal-invalido');
  return 'https://www.twitch.tv/' + name;
}

function parsePoints(text) {
  if (typeof text !== 'string' || text.length > 64) return null;
  const m = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d+))?\s*(mil|mi|k|m)?$/i.exec(text.trim());
  if (!m) return null;
  const unit = (m[3] || '').toLowerCase();
  const places = !unit ? 0 : unit === 'k' || unit === 'mil' ? 3 : 6;
  const fraction = m[2] || '';
  if (/[^0]/.test(fraction.slice(places))) return null;
  const points = Number(m[1].replace(/\./g, '') + fraction.slice(0, places).padEnd(places, '0'));
  return Number.isSafeInteger(points) ? points : null;
}

function pageRead(parse) {
  try {
    const playing = Array.from(document.querySelectorAll('video')).some(v => v.paused === false && v.readyState >= 2);
    const points = parse(document.querySelector('[data-test-selector="community-points-summary"]')?.textContent);
    const buttons = document.querySelectorAll('button[aria-label*="Claim" i], button[aria-label*="Resgatar" i]');
    const claimable = Array.from(buttons).some(b => b.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      && b.getBoundingClientRect().width > 0 && b.getBoundingClientRect().height > 0);
    return { playing, points, claimable };
  } catch { return { playing: false, points: null, claimable: false }; }
}

// Apenas funções locais constantes entram na expressão, nunca configuração ou dados externos.
const READ_SCRIPT = '(' + pageRead.toString() + ')(' + parsePoints.toString() + ')';

function clickable(button) {
  if (button.matches(':disabled') || button.closest('[aria-disabled="true" i]')) return false;
  if (!button.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
  const rect = button.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

const CLAIM_SCRIPT = `((canClick) => {
  try {
    const summary = document.querySelector('[data-test-selector="community-points-summary"]');
    if (!summary) return false;
    const buttons = summary.querySelectorAll('button[aria-label*="Claim" i], button[aria-label*="Resgatar" i]');
    for (const button of buttons) {
      if (!canClick(button)) continue;
      button.click();
      return true;
    }
  } catch {}
  return false;
})(${clickable.toString()})`;

function sanitizeReading(value) {
  const points = field(value, 'points');
  return {
    playing: field(value, 'playing') === true,
    points: Number.isInteger(points) && points >= 0 && points <= 1e12 ? points : null,
    claimable: field(value, 'claimable') === true
  };
}

function createTwitchFarm({ now = Date.now, onChange = () => {} } = {}) {
  const stopped = () => ({ watching: false, claims: 0, lastClaimAt: null, ...neutral(), lastReadAt: null, error: '' });
  const data = { ...normalizeConfig(), connected: false, ...stopped() };
  const state = () => ({ ...data });
  function update(patch) {
    Object.assign(data, patch);
    onChange(state());
    return state();
  }
  return {
    state,
    configure(value) {
      const config = normalizeConfig(value);
      const reset = !config.enabled || config.channel !== data.channel;
      return update({ ...(reset ? stopped() : {}), ...config });
    },
    setConnected(value) {
      return update({ ...(value === true ? {} : stopped()), connected: value === true });
    },
    startWatching() {
      const error = !data.enabled || !data.acceptedRisk ? 'risco-nao-aceito'
        : !data.channel ? 'canal-invalido' : !data.connected ? 'nao-conectado' : '';
      return update({ watching: !error, error });
    },
    stopWatching() { return update(stopped()); },
    applyReading(value) {
      if (!data.watching) return state();
      const stamp = now();
      return update({ ...sanitizeReading(value), lastReadAt: Number.isFinite(stamp) ? stamp : null, error: '' });
    },
    claimed() {
      if (!data.watching) return state();
      const stamp = now();
      return update({ claims: data.claims + 1, lastClaimAt: Number.isFinite(stamp) ? stamp : null });
    },
    readingFailed() {
      return data.watching ? update({ ...neutral(), lastReadAt: null, error: 'leitura-falhou' }) : state();
    }
  };
}

module.exports = { PARTITION, CONSENT_TEXT, validChannel, validCommandConfig, normalizeConfig, isAllowedUrl, watchUrl, parsePoints, clickable, READ_SCRIPT, CLAIM_SCRIPT, sanitizeReading, createTwitchFarm };
