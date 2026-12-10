const choices = new Map(Object.entries({
  palette: ['gelo', 'brasa', 'nevoa'], density: ['comfortable', 'compact'],
  text: ['standard', 'large'], motion: ['system', 'on', 'off']
}));
const validAppearance = (key, value) => choices.get(key)?.includes(value) === true;
const appearanceOf = raw => Object.fromEntries([...choices].map(([key, values]) =>
  [key, validAppearance(key, raw?.[key]) ? raw[key] : values[0]]));
function setAppearance(config, key, value, save) {
  if (!validAppearance(key, value)) throw Error('Aparência inválida');
  const previous = config.appearance;
  config.appearance = { ...appearanceOf(previous), [key]: value };
  try { save(); } catch (error) { config.appearance = previous; throw error; }
}
const setPalette = (config, value, save) => setAppearance(config, 'palette', value, save);
module.exports = { appearanceOf, validAppearance, setAppearance, setPalette };
