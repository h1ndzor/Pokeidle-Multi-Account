'use strict';

const { FRESH } = require('./auto-hunt');
const { silences } = require('./quiet-hours');

// Contrato fechado: nem mesmo um novo local do jogo entra automaticamente na API.
const PLACES = ['hunt', 'centro', 'casa', 'arena', 'torre', 'mistico', 'safari', 'outro'];
const TYPES = ['shiny', 'drop', 'quedas', 'estoque'];
const MAX_EVENTS = 20;
const pick = (value, allowed) => allowed.includes(value) ? value : null;
const valid = n => Number.isSafeInteger(n) && n >= 0;
const number = n => valid(n) ? n : null;
const active = (cfg, i) => valid(i) && i < 4 && valid(cfg?.accountCount) &&
  i < cfg.accountCount && cfg.enabled?.[i] === true;

function sessionOf(s) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return null;
  return {
    minutes: number(s.minutes), xpH: number(s.xpH), goldH: number(s.goldH),
    kills: number(s.kills), shinies: number(s.shinies), drops: number(s.drops)
  };
}

function stockOf(panel) {
  const group = key => {
    const g = panel?.grupos?.[key];
    if (g?.disponivel !== true) return null;
    const ativo = g.ativo;
    return {
      ativo: typeof ativo === 'boolean' ? ativo : null,
      duracaoMs: number(g.duracaoMs),
      aviso: pick(g.aviso, ['baixo', 'zerado', 'desligado'])
    };
  };
  const bolas = group('bolas'), pocoes = group('pocoes'), revives = group('revives');
  return bolas || pocoes || revives ? { bolas, pocoes, revives } : null;
}

function accountOf(i, asOf, { viewState, gameStates, monitor, dailyOf, estoque }) {
  const game = gameStates?.get(i);
  const view = viewState?.(i, game);
  const row = {
    id: i + 1, presence: view === 'absent' ? 'inactive' : 'unknown',
    place: null, ageMs: null, session: null,
    daily: { vote: null, passe: null, torre: null }, stock: null
  };
  // Só o adaptador local pode atestar a identidade do documento e da view.
  if (view !== 'current') return row;
  const daily = dailyOf?.(i);
  row.daily = {
    vote: pick(daily?.vote, ['pendente', 'feito']),
    passe: pick(daily?.passe, ['pendente', 'feito', 'fora']),
    torre: pick(daily?.torre, ['andamento', 'feita', 'livre', 'sem-tokens', 'fechada'])
  };
  const sample = game?.autoHuntSnapshot?.();
  const probe = game?.probeAge?.();
  if (!sample || !valid(probe) || probe > asOf) return row;
  const frame = sample.frameAt;
  if (valid(frame) && frame > 0 && frame <= asOf) row.ageMs = Math.max(probe, asOf - frame);
  if (probe >= FRESH) return row;
  const offline = kind => ['login', 'offline', 'taken'].includes(kind);
  if (sample.place === 'login' || offline(sample.problem) || offline(monitor?.problemOf?.(i)?.kind)) {
    row.presence = 'offline';
  } else if (sample.online === true && row.ageMs !== null && row.ageMs < FRESH) {
    row.presence = 'online';
    row.place = pick(sample.place, PLACES);
    row.session = sessionOf(game.summary?.());
    row.stock = stockOf(estoque?.(i));
  }
  return row;
}

function allowed(cfg, i, type, at) {
  return active(cfg, i) && TYPES.includes(type) && cfg.accountAlerts?.remote?.[i] === true &&
    (cfg.remote === undefined || cfg.remote?.types?.[type] === true) &&
    !silences(cfg.quietHours, type, new Date(at));
}

// Somente no encaminhamento autorizado. Não recebe o histórico do monitor.
// Reter só ordinal, tipo, horário e marca de privacidade para revalidar as preferências.
function createMobileEvents({ config, now }) {
  let since = null, selected = [];
  const rows = [];
  function stop() {
    since = null;
    selected = [];
    rows.length = 0;
  }
  function start(types) {
    stop();
    const at = now();
    if (!valid(at) || !Array.isArray(types)) return;
    since = at;
    selected = TYPES.filter(type => types.includes(type));
  }
  function push(event) {
    if (since === null || !event || event.localOnly || event.silenced) return;
    const { account, type, at } = event;
    const time = now();
    if (!valid(time) || time < since) return stop();
    if (!valid(at) || at < since || at > time || !selected.includes(type)) return;
    const cfg = config();
    if (!allowed(cfg, account, type, at) || !allowed(cfg, account, type, time)) return;
    rows.unshift({ at, id: account + 1, type, private: cfg.privateAlerts !== false });
    if (rows.length > MAX_EVENTS) rows.pop();
  }
  function read(asOf) {
    if (since === null || !valid(asOf) || asOf < since) return [];
    const cfg = config();
    return rows.filter(e => e.at <= asOf && allowed(cfg, e.id - 1, e.type, asOf))
      .map(e => e.private || cfg.privateAlerts !== false
        ? { at: e.at, id: null, type: null }
        : { at: e.at, id: e.id, type: e.type });
  }
  return { start, stop, push, read };
}

function eventsOf(buffer, cfg, asOf) {
  const events = [];
  const rows = buffer?.read(asOf);
  if (!Array.isArray(rows)) return events;
  for (const e of rows) {
    const { at, id, type } = e ?? {};
    if (!valid(at) || at > asOf) continue;
    const generic = id === null && type === null;
    if (!generic && !(valid(id) && allowed(cfg, id - 1, type, asOf))) continue;
    events.push(generic || cfg.privateAlerts !== false
      ? { at, id: null, type: null }
      : { at, id, type });
    if (events.length === MAX_EVENTS) break;
  }
  return events;
}

function buildMobileSnapshot(input = {}) {
  if (input.enabled !== true) return null;
  if (input.locked !== false) return { locked: true };
  const asOf = input.now?.();
  if (!valid(asOf)) return null;
  const accounts = [];
  for (let i = 0; i < 4; i++) {
    if (active(input.config, i)) accounts.push(accountOf(i, asOf, input));
  }
  const events = accounts.length ? eventsOf(input.events, input.config, asOf) : [];
  return { locked: false, asOf, accounts, events };
}

module.exports = { buildMobileSnapshot, createMobileEvents };
