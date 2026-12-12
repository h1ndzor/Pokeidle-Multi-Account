// Posições fixas por conta: capturas shiny, capturas lendárias e abates selvagens.
const MAX = Math.floor(Number.MAX_SAFE_INTEGER / 4);
const empty = () => Array.from({ length: 4 }, () => [0, 0, 0]);
const valid = rows => Array.isArray(rows) && rows.length === 4 && Array.from(rows).every(row =>
  Array.isArray(row) && row.length === 3 && Array.from(row).every(n => Number.isSafeInteger(n) && n >= 0 && n <= MAX));
function add(rows, id, key) {
  if (!Number.isInteger(id) || id < 0 || id >= 4 || !Number.isInteger(key) || key < 0 || key > 2) return;
  rows[id][key] = Math.min(MAX, rows[id][key] + 1);
}
function describe([shiny, legendary, kills]) {
  const f = n => n.toLocaleString('pt-BR');
  return f(shiny) + ' shinies · ' + f(legendary) + ' lendários · ' + f(kills) + ' abates' +
    (shiny && kills ? ' · 1 shiny capturado a cada ' + f(kills / shiny) + ' abates' : '');
}
function summary(rows) {
  return [...rows, rows.reduce((a,r) => a.map((v,i) => v+r[i]), [0,0,0])].map(describe);
}
function open(file, fs) {
  let rows = empty(), dirty = false, blocked = false;
  try {
    if (fs.statSync(file).size > 1024) throw Error();
    const data = JSON.parse(fs.readFileSync(file,'utf8'));
    if (!valid(data)) throw Error();
    rows = data;
  } catch (e) { blocked = e.code !== 'ENOENT'; }
  function save(next) {
    fs.writeFileSync(file+'.tmp', JSON.stringify(next), {mode:0o600});
    fs.renameSync(file+'.tmp', file);
  }
  return {
    record(id,key) { if (!blocked) { add(rows,id,key); dirty = true; } },
    flush() { if (dirty) { save(rows); dirty = false; } },
    reset() { const next = empty(); save(next); rows = next; dirty = blocked = false; },
    lines: () => blocked ? ['Arquivo inválido ou inacessível. Corrija o acesso ou zere os contadores para recomeçar.'] : summary(rows)
  };
}
module.exports = { empty, valid, add, summary, open };
