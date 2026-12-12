// Hora civil para a agenda; tempo monotônico para carência e adiamentos.
'use strict';
const MINUTE = 60000, LIMIT = 8;
const off = () => ({ enabled: false, ranges: [] });
const keys = (v, list) => !!v && typeof v === 'object' && !Array.isArray(v) &&
  Object.keys(v).length === list.length && list.every(k => Object.hasOwn(v, k));
const clock = s => typeof s === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s) && s.length === 5;
function valid(v) {
  return keys(v, ['enabled','ranges']) && typeof v.enabled === 'boolean' &&
    Array.isArray(v.ranges) && v.ranges.length <= LIMIT && (!v.enabled || v.ranges.length > 0) &&
    Array.from(v.ranges).every(r => keys(r, ['days','start','end']) && Array.isArray(r.days) &&
      r.days.length >= 1 && r.days.length <= 7 && new Set(r.days).size === r.days.length &&
      Array.from(r.days).every(d => Number.isInteger(d) && d >= 0 && d <= 6) &&
      clock(r.start) && clock(r.end) && r.start !== r.end);
}
function normalize(list) {
  return Array.from({length:4}, (_,i) => Array.isArray(list) && list.length === 4 && valid(list[i]) ? list[i] : off());
}
function inside(pref, date) {
  const day = date.getDay(), at = String(date.getHours()).padStart(2,'0') + ':' + String(date.getMinutes()).padStart(2,'0');
  return pref.ranges.some(({days,start,end}) => start < end
    ? days.includes(day) && start <= at && at < end
    : days.includes(day) && start <= at || days.includes((day+6)%7) && at < end);
}
function decision({pref, date, mono, until, locked, manual, awake, busy}) {
  if (locked || !manual || !Number.isFinite(+date) || !Number.isFinite(mono) || mono < until) return null;
  const wanted = !pref.enabled || inside(pref,date);
  if (awake === wanted) return null;
  if (!wanted && busy) return {action:'defer', until:mono+15*MINUTE};
  return {action:wanted?'wake':'sleep', until:mono+5*MINUTE};
}
module.exports = {valid, normalize, inside, decision};
