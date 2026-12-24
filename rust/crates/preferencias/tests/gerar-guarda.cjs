// Gera tests/fixtures/guarda.json (preferences-guard e restricted-write). Entradas sintéticas.
const path = require('node:path');
const { gravar } = require('../../registro/tests/gerar-comum.cjs');
const guarda = require('../../../../src/preferences-guard');
const { temporaryPath } = require('../../../../src/restricted-write');

const aberturas = ['{}', '{"a":1}', '[]', 'null', '1', '"x"', 'true', '', '  ', '{', '\ufeff{}', ' {"a":[1,2]} ', '{"a":1,"a":2}', '{"a":01}', "{'a':1}", '{"a":1,}', 'NaN',
  '{"n":0.1000000000000000055511151231257827021181583404541015625}', '{"n":12345678901234567890123}', '{"2":1,"b":2,"1":3}']
  .map(cru => ({ cru, saida: JSON.stringify(guarda.startRead({ raw: cru })) }));
for (const codigo of ['ENOENT', 'EACCES', 'EISDIR', 'EIO', null]) aberturas.push({ codigo, saida: JSON.stringify(guarda.startRead({ error: codigo ? { code: codigo } : {} })) });
const partes = [];
for (const exists of [true, false]) for (const readable of [true, false]) for (const valid of [true, false]) partes.push({ exists, readable, valid, saida: JSON.stringify(guarda.classifyStart({ exists, readable, valid })) });
const nomes = [];
for (const base of ['preferences.json', 'preferences', '.json', 'a.b.c', 'x.', '']) for (const carimbo of ['', '2026-12-24T10:00:00.000Z', 'é 👑/\\:', 'z'.repeat(60)])
  for (const ocupados of [0, 1, 2, 98, 99, 100]) {
    let n = 0;
    nomes.push({ base, carimbo, ocupados, saida: guarda.uniqueCopyName(base, carimbo, () => n++ < ocupados) });
  }
const motivos = ['unreadable', 'invalid', '', 'outro', null].map(m => {
  const g = guarda.createPreferencesGuard({ stamp: 's' });
  g.suspend(m); g.suspend('invalid');
  const antes = [g.suspended, g.reason, g.canSave()];
  g.resume();
  return { m, antes, depois: [g.suspended, g.reason, g.canSave()], copia: g.copyName() };
});
const temporario = temporaryPath('/d/p.json');
if (!/^\/d\/p\.json\.\d+\.[0-9a-f]{12}\.tmp$/.test(temporario)) throw Error('formato do temporário mudou: ' + temporario);
gravar(path.join(__dirname, 'fixtures'), 'guarda', { aberturas, partes, nomes, motivos });
