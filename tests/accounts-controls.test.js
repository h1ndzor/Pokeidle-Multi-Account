// Inventário de migração: os comandos continuam ligados aos controles locais.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const renderer = fs.readFileSync(require.resolve('../src/renderer'), 'utf8');
const html = fs.readFileSync(require.resolve('../src/index.html'), 'utf8');
test('controles antigos permanecem na cápsula, menu individual ou ações da barra', () => {
  for (const [local, comandos] of Object.entries({
    capsula:['focus'], menu:['identity','order','zoom','mute','refresh','sniper-cockpit','light-pin','browsers'],
    barra:['view-mode','ultra','passe','update']
  })) for (const c of comandos) assert.ok(renderer.includes("command('" + c + "'"), local + ': ' + c);
  for (const id of ['lives','dailies','update-ready','view-modes']) assert.ok(html.includes('id="'+id+'"'));
  assert.match(renderer,/tools.append\(\.\.\.card.querySelectorAll\('\.minus,\.zoom,\.plus,\.refresh,\.sniper,\.mute'\)/);
});
