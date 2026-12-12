// O intervalo mínimo pertence ao espaço da regra, mesmo após edição.
const minutes = [5, 10, 15, 30, 60];
const types = ['xpH', 'goldH', 'missing', 'drop'];
function valid(rules) {
  try {
    return Array.isArray(rules) && rules.length <= 5 && Object.keys(rules).length === rules.length &&
      Array.from(rules).every(r => r && Object.keys(r).length === 5 &&
        ['enabled','type','account','limit','minutes'].every(k => Object.hasOwn(r,k)) &&
        typeof r.enabled === 'boolean' && types.includes(r.type) && Number.isInteger(r.account) &&
        r.account >= -1 && r.account <= 3 && Number.isSafeInteger(r.limit) && r.limit >= 1 &&
        r.limit <= 1000000000 && minutes.includes(r.minutes));
  } catch { return false; }
}
function create() {
  const slots = new Map();
  function interrupt(id,slot) {
    for (const s of slots.values()) if ((id === undefined || s.id === id) && (slot === undefined || s.slot === slot)) { s.start = null; s.active = false; }
  }
  function sample(rules,id,data,now) {
    const out = [];
    if (!valid(rules) || !Number.isInteger(id) || id < 0 || id > 3 || !Number.isFinite(now) || now < 0) return out;
    rules.forEach((r,i) => {
      if (!r.enabled || (r.account !== -1 && r.account !== id) || (r.type === 'drop') !== (data?.drop === true)) return;
      const key = i*4+id;
      const s = slots.get(key) || { id, slot:i, start:null, last:-Infinity, fired:-Infinity, active:false };
      slots.set(key,s);
      if (now < s.last) return;
      if (now-s.last > 90000) s.start = null;
      s.last = now;
      const rate = data?.[r.type];
      const low = Number.isSafeInteger(rate) && rate >= 0 && rate < r.limit;
      const condition = r.type === 'drop' || (r.type === 'missing' ? data?.missing === true : low);
      if (!condition) {
        s.start = null;
        // Leituras ausentes não demonstram recuperação; exigir margem de 5% para rearmar.
        if (r.type === 'missing' || (Number.isSafeInteger(rate) && rate >= Math.ceil(r.limit * 1.05))) s.active = false;
        return;
      }
      s.start ??= now;
      if (r.type !== 'drop' && (s.active || now-s.start < r.minutes*60000)) return;
      s.active = true;
      if (now-s.fired < 1800000) return;
      s.fired = now;
      const body = r.type === 'drop' ? 'Drop raro apareceu.' : r.type === 'missing' ?
        'Sem leitura do jogo por '+r.minutes+' min.' :
        (r.type === 'xpH'?'XP/h':'Gold/h')+' abaixo de '+r.limit+' por '+r.minutes+' min (atual: '+rate+').';
      out.push({type:r.type === 'drop'?'drop':'quedas',text:'Conta '+(id+1)+': '+body});
    });
    return out;
  }
  return {sample,interrupt};
}
module.exports = {valid,create};
