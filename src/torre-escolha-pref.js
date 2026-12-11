function choicePrefs(value) {
  return Array.from({ length: 4 }, (_, id) => Array.isArray(value) && value.length === 4 && value[id] === true);
}
function saveChoice(config, { id, enabled }, save) {
  const old = config.torreEscolha[id];
  config.torreEscolha[id] = enabled;
  try { save(); } catch (err) { config.torreEscolha[id] = old; throw err; }
}
module.exports = { choicePrefs, saveChoice };
