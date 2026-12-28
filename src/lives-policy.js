// Preferências apenas desta execução. Os canais ativos são as janelas, nunca URLs da interface.
'use strict';

const twitch = require('./twitch-farm');
const { validPriority } = require('./kick-priority');

function field(value, key) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return Object.getOwnPropertyDescriptor(value, key)?.value;
  }
}

const validLimit = (n, cap) => Number.isInteger(n) && n >= 0 && n <= cap;

const rewardFlags = ['autoBau', 'mostrarPontos', 'dailyKick'];

function normalizeConfig(value) {
  const tw = field(value, 'maxTwitch'), kick = field(value, 'maxKick');
  const acceptedRisk = field(value, 'acceptedRisk') === true;
  const enabled = acceptedRisk && field(value, 'enabled') === true;
  return {
    acceptedRisk, enabled,
    autoBau: false,
    mostrarPontos: enabled && field(value, 'mostrarPontos') === true,
    dailyKick: false,
    maxTwitch: validLimit(tw, 2) ? tw : 1, maxKick: validLimit(kick, 4) ? kick : 1,
    quality160: field(value, 'quality160') === true, saveData: field(value, 'saveData') === true,
    hideChat: field(value, 'hideChat') === true, memoryGuard: field(value, 'memoryGuard') === true
  };
}

function channel(platform, name) {
  if (platform === 'twitch') return twitch.validChannel(name);
  if (platform !== 'kick' || typeof name !== 'string' || /[^a-zA-Z0-9_-]/.test(name)) return '';
  const slug = name.toLowerCase();
  return validPriority([slug]) ? slug : '';
}

function validCommand(command, value) {
  switch (command) {
    case 'lives-app-config':
      if (!['acceptedRisk', 'enabled', 'quality160'].every(k => typeof field(value, k) === 'boolean')
        || (field(value, 'enabled') && !field(value, 'acceptedRisk'))) return false;
      if (Reflect.ownKeys(value).length === 4) return [1, 2].includes(field(value, 'max'));
      return (Reflect.ownKeys(value).length === 8 || (Reflect.ownKeys(value).length === 11
        && rewardFlags.every(k => typeof field(value, k) === 'boolean')))
        && ['saveData', 'hideChat', 'memoryGuard'].every(k => typeof field(value, k) === 'boolean')
        && validLimit(field(value, 'maxTwitch'), 2) && validLimit(field(value, 'maxKick'), 4);
    case 'lives-app-logout':
    case 'lives-app-open': return value === undefined;
    case 'lives-app-login': return value === 'twitch' || value === 'kick';
    case 'lives-app-swap': return value === 'auto' || value === 'notify';
    case 'lives-app-favorite':
      return !!value && typeof value === 'object' && !Array.isArray(value) && Reflect.ownKeys(value).length === 3
        && typeof field(value, 'favorite') === 'boolean' && !!channel(field(value, 'platform'), field(value, 'channel'));
    case 'lives-app-close':
    case 'lives-app-reload':
      return !!channel(field(value, 'platform'), field(value, 'channel')) && Reflect.ownKeys(value).length === 2;
    default: return false;
  }
}

// Uma linha por oficial do jogo, sem trazer o restante do estado da conta.
function officialRows(estado) {
  const rows = [];
  for (const platform of ['twitch', 'kick']) {
    const list = estado?.[platform]?.oficiais;
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (item?.aoVivo !== true || item.ativo !== true) continue;
      const name = channel(platform, platform === 'twitch' ? item.login : item.slug);
      if (name) rows.push({ platform, channel: name,
        viewers: Number.isSafeInteger(item.espectadores) && item.espectadores > 0 ? item.espectadores : 0 });
    }
  }
  return rows;
}

const key = live => live.platform + ':' + live.channel;

// Comando legado: uma vaga por plataforma, respeitando também o teto total antigo.
function capacity(config) {
  const { maxTwitch, maxKick } = normalizeConfig(config);
  const slots = { twitch: maxTwitch, kick: maxKick };
  let total = field(config, 'max') === 1 ? 1 : maxTwitch + maxKick;
  return platform => {
    if (!total || !slots[platform]) return false;
    slots[platform]--;
    total--;
    return true;
  };
}

function select(config, rows, active = []) {
  if (!normalizeConfig(config).enabled) return [];
  const reserve = capacity(config);
  for (const live of active) reserve(live.platform);
  const seen = new Set(active.map(key)), chosen = [];
  for (const row of [...rows].sort((a, b) => b.viewers - a.viewers)) {
    const name = channel(row.platform, row.channel);
    if (!name) continue;
    const live = { platform: row.platform, channel: name };
    if (seen.has(key(live)) || !reserve(live.platform)) continue;
    seen.add(key(live));
    chosen.push(live);
  }
  return chosen;
}

function watchUrl(live) {
  const name = channel(live.platform, live.channel);
  if (!name) throw Error('Canal inválido.');
  return live.platform === 'kick' ? 'https://kick.com/' + name : twitch.watchUrl(name);
}

function allowedPage(target, url) {
  if (typeof url !== 'string') return false;
  if (target.channel) return url === watchUrl(target);
  if (target.platform === 'twitch') return twitch.isAllowedUrl(url, { purpose: 'login' });
  return target.platform === 'kick' && /^https:\/\/kick\.com(?:[/?#]|$)/.test(url) && !/[\\\s\x00-\x1f\x7f]/.test(url);
}

// Só sub-recursos HTTPS; uma CDN jamais vira a página principal.
// web.kick.com: API pública usada por Streamlink/yt-dlp. IVS: manifesto e segmentos
// sob playback.live-video.net. Lista provisória até validar o player no Windows.
function allowedResource(platform, url) {
  if (platform === 'twitch') return twitch.isAllowedUrl(url, { purpose: 'watch' });
  return platform === 'kick' && typeof url === 'string' && !/[\\\s\x00-\x1f\x7f]/.test(url)
    && /^https:\/\/(?:(?:web\.|files\.|assets\.)?kick\.com|(?:[a-z0-9-]+\.)*playback\.live-video\.net)(?:[/?#]|$)/.test(url);
}

module.exports = { normalizeConfig, channel, validCommand, officialRows, key, capacity, select, watchUrl, allowedPage, allowedResource };
