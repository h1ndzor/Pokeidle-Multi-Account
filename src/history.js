// Histórico civil derivado exclusivamente do acumulado de period-summary.js.
// Este módulo não lê o jogo, não conhece nomes/nicks e não depende de Electron ou DOM.
const SCHEMA_VERSION = 2;
const RETENTION_DAYS = 90;
const MAX_FILE_BYTES = 256 * 1024;
const MAX_VALUE = Math.floor(Number.MAX_SAFE_INTEGER / 64);
const DAY_MS = 86400000;
const METRICS = ['xp', 'xpH', 'gold', 'goldH', 'kills', 'shinies', 'ms'];
const day = date => [date.getFullYear(), date.getMonth() + 1, date.getDate()]
  .map(n => String(n).padStart(2, '0')).join('-');
const move = (date, amount) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + amount);
const validDay = key => typeof key === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(key) &&
  Number.isFinite(new Date(key + 'T12:00:00').getTime()) && day(new Date(key + 'T12:00:00')) === key;
const validNumber = value => Number.isSafeInteger(value) && value >= 0 && value <= MAX_VALUE;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const empty = () => ({ version: SCHEMA_VERSION, days: {}, daily: null, weekly: null });
const blankRow = () => [null, null, 0, 0, 0];
const blankRows = () => Array.from({ length: 4 }, blankRow);

// Aceita o envelope antigo (sem versão e com até 16 dias) ou o atual, sem apagar nenhum dia válido.
function migrate(value) {
  if (!object(value)) throw new Error('Histórico inválido.');
  const current = value.version === SCHEMA_VERSION;
  const expected = current ? ['daily', 'days', 'version', 'weekly'] : ['daily', 'days', 'weekly'];
  if (Object.keys(value).sort().join(',') !== expected.join(',')) throw new Error('Histórico inválido.');
  if (![value.daily, value.weekly].every(v => v === null || validDay(v)) || !object(value.days)) throw new Error('Histórico inválido.');
  const entries = Object.entries(value.days);
  if (entries.length > (current ? RETENTION_DAYS : 16)) throw new Error('Histórico inválido.');
  const days = {};
  for (const [key, rows] of entries) {
    if (!validDay(key) || !Array.isArray(rows) || rows.length !== 4 || !rows.every(row => Array.isArray(row) && row.length === 5 &&
      row.every((cell, index) => validNumber(cell) || (index < 2 && cell === null)))) throw new Error('Histórico inválido.');
    days[key] = rows.map(row => row.slice());
  }
  return { version: SCHEMA_VERSION, days, daily: value.daily, weekly: value.weekly };
}
function parse(text) {
  if (typeof text !== 'string' || !text.trim() || Buffer.byteLength(text, 'utf8') > MAX_FILE_BYTES) throw new Error('Histórico inválido.');
  return migrate(JSON.parse(text));
}
function prune(state) {
  for (const key of Object.keys(state.days).sort().slice(0, -RETENTION_DAYS)) delete state.days[key];
}
const unavailable = () => Object.fromEntries(METRICS.map(key => [key, null]));
const rate = (value, ms) => {
  if (value === null || ms === null || ms <= 0) return null;
  const result = Math.round(value * 3600000000 / ms) / 1000;
  return Number.isFinite(result) && result >= 0 ? result : null;
};
function finish(values) {
  return { xp: values[0], gold: values[1], kills: values[2], shinies: values[3], ms: values[4],
    xpH: rate(values[0], values[4]), goldH: rate(values[1], values[4]) };
}
function aggregate(days, keys, count) {
  const present = keys.filter(key => Object.hasOwn(days, key));
  if (!present.length) return { accounts: Array.from({ length: count }, unavailable), total: unavailable() };
  const sum = values => {
    const known = values.filter(value => value !== null);
    if (!known.length) return null;
    const result = known.reduce((total, value) => total + value, 0);
    return Number.isSafeInteger(result) && result >= 0 ? result : null;
  };
  const accounts = Array.from({ length: count }, (_, id) => Array.from({ length: 5 }, (_, column) =>
    sum(present.map(key => days[key][id][column]))));
  const total = [null, null, null, null, null];
  for (let column = 0; column < 5; column++) if (accounts.every(row => row[column] !== null)) {
    total[column] = sum(accounts.map(row => row[column]));
  }
  const rows = accounts.map(finish), combined = finish(total);
  for (const key of ['xpH', 'goldH']) {
    const values = rows.map(row => row[key]);
    const result = values.every(value => value !== null) ? values.reduce((sum, value) => sum + value, 0) : null;
    combined[key] = result !== null && Number.isFinite(result) ? Math.round(result * 1000) / 1000 : null;
  }
  return { accounts: rows, total: combined };
}
function build(input, { now = new Date(), accountCount = 4, privacy = false } = {}) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new Error('Data inválida.');
  const state = migrate(input), count = Number.isInteger(accountCount) && accountCount >= 1 && accountCount <= 4 ? accountCount : 4, today = day(now);
  const make = (start, days, partial) => {
    const all = Array.from({ length: days }, (_, index) => day(move(start, index)));
    const keys = all.filter(key => key <= today);
    return { start: all[0], end: all.at(-1), days, partial,
      ...aggregate(state.days, keys, count) };
  };
  const daily = Array.from({ length: 14 }, (_, index) => {
    const start = move(now, index - 13), key = day(start);
    return make(start, 1, key === today);
  });
  const sunday = move(now, -now.getDay());
  const weekly = Array.from({ length: 8 }, (_, index) => make(move(sunday, (index - 7) * 7), 7, index === 7));
  if (privacy) for (const period of [...daily, ...weekly]) period.accounts = [];
  return { version: SCHEMA_VERSION, privacy: privacy === true, daily, weekly };
}
const csvNumber = value => value === null ? '' : String(value);
// Todo campo passa pelo escape: fórmula vira texto e o CSV continua válido com vírgulas, aspas ou quebras de linha.
function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[\t\r ]*[=+\-@]/.test(text)) text = "'" + text;
  return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}
function csv(input, options = {}) {
  const view = build(input, options), lines = [['dias', 'inicio', 'fim', 'conta', 'xp', 'xp_h', 'gold', 'gold_h', 'abates', 'shinies', 'tempo_ligado_ms']];
  for (const [days, periods] of [[1, view.daily], [7, view.weekly]]) for (const period of periods) {
    const rows = view.privacy ? [[0, period.total]] : [...period.accounts.map((metrics, id) => [id + 1, metrics]), [0, period.total]];
    for (const [account, m] of rows) lines.push([days, period.start, period.end, account,
      ...['xp', 'xpH', 'gold', 'goldH', 'kills', 'shinies', 'ms'].map(key => csvNumber(m[key]))]);
  }
  return '\uFEFF' + lines.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
function fileName(now = new Date()) {
  return 'pokeidle-historico-' + (now instanceof Date && Number.isFinite(now.getTime()) ? day(now) : 'data') + '.csv';
}
function metricText(value, key) {
  if (value === null || !Number.isFinite(value) || value < 0) return 'indisponível';
  if (key === 'ms') {
    const minutes = Math.floor(value / 60000), hours = Math.floor(minutes / 60);
    return hours ? hours + ' h ' + String(minutes % 60).padStart(2, '0') + ' min' : minutes + ' min';
  }
  return value.toLocaleString('pt-BR', { maximumFractionDigits: key.endsWith('H') ? 2 : 0 }) + (key.endsWith('H') ? '/h' : '');
}
function periodText(period) {
  const short = key => key.slice(8, 10) + '/' + key.slice(5, 7);
  return (period.days === 1 ? short(period.start) + '/' + period.start.slice(0, 4) : short(period.start) + '–' + short(period.end) + '/' + period.end.slice(0, 4)) +
    (period.partial ? ' (parcial)' : '');
}
module.exports = { SCHEMA_VERSION, RETENTION_DAYS, MAX_FILE_BYTES, MAX_VALUE, DAY_MS, METRICS,
  day, move, validDay, validNumber, empty, blankRow, blankRows, migrate, parse, prune,
  build, csvCell, csv, fileName, metricText, periodText };
