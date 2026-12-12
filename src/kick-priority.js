// O monitor já entrega só lives oficiais no ar, por audiência decrescente.
function validPriority(list) {
  return Array.isArray(list) && list.length <= 10 && new Set(list).size === list.length &&
    Array.from(list).every(s => typeof s === 'string' && s.length >= 2 && s.length <= 25 && !/[^a-z0-9_-]/.test(s));
}
function chooseLive(eligible, list) {
  if (validPriority(list)) for (const slug of list) {
    const live = eligible.find(l => l.name.toLowerCase() === slug);
    if (live) return live;
  }
  return eligible[0];
}
module.exports = { validPriority, chooseLive };
