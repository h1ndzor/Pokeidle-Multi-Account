// Gera tests/fixtures/appearance.json rodando o JS original. Entradas sinteticas.
const fs = require('node:fs');
const path = require('node:path');
const { appearanceOf, validAppearance, setAppearance, setPalette } = require('../../../../src/appearance.js');
const cases = [];
for (const raw of [null, {}, { palette: 'brasa' }, { palette: 'gelo', text: 'large' }, { palette: 'gelo ', density: 'compact' }, { palette: 'gelo', density: 'apertado', text: 'grande', motion: 'sempre' }, { palette: 'nevoa', density: 'compact', text: 'large', motion: 'off', extra: 1 }, { palette: 1 }]) cases.push({ op: 'appearanceOf', entrada: raw, appearanceOf: appearanceOf(raw) });
const pares = [];
for (const key of ['palette', 'density', 'text', 'motion', 'x']) for (const value of ['gelo', 'brasa', 'nevoa', 'comfortable', 'compact', 'standard', 'large', 'system', 'on', 'off', 'x', '', null, 1]) pares.push([key, value]);
for (const [key, value] of pares) cases.push({ op: 'validAppearance', key, value, validAppearance: validAppearance(key, value) });
const cfgBase = { appearance: { palette: 'gelo', density: 'comfortable', text: 'standard', motion: 'system' } };
const setCases = [
  { config: JSON.parse(JSON.stringify(cfgBase)), key: 'palette', value: 'brasa', save: 'ok' },
  { config: JSON.parse(JSON.stringify(cfgBase)), key: 'palette', value: 'brasa', save: 'erro' },
  { config: JSON.parse(JSON.stringify(cfgBase)), key: 'motion', value: 'off', save: 'ok' },
  { config: JSON.parse(JSON.stringify(cfgBase)), key: 'palette', value: 'x', save: 'ok' },
  { config: JSON.parse(JSON.stringify(cfgBase)), key: 'x', value: 'gelo', save: 'ok' },
  { config: {}, key: 'palette', value: 'nevoa', save: 'ok' },
  { config: {}, key: 'palette', value: 'nevoa', save: 'erro' },
  { config: { appearance: 'x' }, key: 'density', value: 'compact', save: 'ok' }
];
for (const c of setCases) {
  const config = c.config;
  let erro = null;
  const save = () => { if (c.save === 'erro') throw Error('falha-save'); };
  try { if (c.key === 'palette') setPalette(config, c.value, save); else setAppearance(config, c.key, c.value, save); } catch (e) { erro = e.message; }
  cases.push({ op: 'setAppearance', config: c.config, key: c.key, value: c.value, save: c.save, erro, appearanceDepois: config.appearance });
}
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures', 'appearance.json'), JSON.stringify(cases) + '\n');
console.log(cases.length + ' casos');
