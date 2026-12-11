// Só preferências locais reversíveis. ULTRA é estado da sessão do jogo, não uma preferência.
const labels = ['Modo leve', 'Modo econômico', 'Impedir suspensão', 'Recarga por memória'];
const presets = new Map([
  ['Equilibrado', [false, false, false, true]],
  ['Economia', [true, true, false, true]],
  ['Máximo', [false, false, false, false]],
  ['Noite', [true, true, true, true]],
  ['Jogando', [true, false, false, false]]
]);
const read = c => [c.lightMode, c.economy, c.keepAwake, c.memory.enabled];
const same = (a,b) => a.every((v,i) => v === b[i]);
const valid = id => presets.has(id);
function active(c) {
  return valid(c.performanceProfile) && same(read(c), presets.get(c.performanceProfile)) ? c.performanceProfile : null;
}
function describe(c) {
  const current = read(c);
  return [...presets].map(([id, values]) => ({ id, changes: labels.flatMap((label,i) =>
    current[i] === values[i] ? [] : [(values[i] ? 'Ligar: ' : 'Desligar: ') + label]) }));
}
function snapshot(c) { return { values: read(c), id: active(c) }; }
function restore(c, {values, id}) {
  [c.lightMode, c.economy, c.keepAwake, c.memory.enabled] = values;
  c.performanceProfile = id;
}
function apply(c, id) {
  if (!valid(id)) throw Error('Perfil inválido');
  const before = snapshot(c);
  restore(c, {values: presets.get(id), id});
  return before;
}
module.exports = { valid, active, describe, snapshot, restore, apply };
