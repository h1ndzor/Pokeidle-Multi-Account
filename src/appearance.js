// Aceita somente as três paletas locais e desfaz alterações não gravadas.
const validPalette = value => ['gelo', 'brasa', 'nevoa'].includes(value);
const appearanceOf = value => ({ palette: validPalette(value?.palette) ? value.palette : 'gelo' });
function setPalette(config, value, save) {
  if (!validPalette(value)) throw new Error('Paleta inválida');
  const previous = config.appearance;
  config.appearance = appearanceOf({ palette: value });
  try { save(); } catch (error) { config.appearance = previous; throw error; }
}
module.exports = { appearanceOf, setPalette };
