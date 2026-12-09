// Exercita a bandeja sem o Electron e verifica os ícones usados na janela.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createTrayControl } = require('../src/tray');

function setup(enabled = true) {
  const ctx = { enabled, calls: [] };
  const record = name => () => ctx.calls.push(name);
  ctx.control = createTrayControl({
    enabled: () => ctx.enabled,
    createTray: actions => { ctx.actions = actions; ctx.calls.push('create'); return { destroy: record('destroy') }; },
    showWindow: record('show'), hideWindow: record('hide'), quitApp: record('quit')
  });
  ctx.close = () => ctx.control.onWindowClose({ preventDefault: record('prevent') });
  return ctx;
}

test('Desligada, deixa fechar sem tocar no evento', () => {
  const c = setup(false);
  assert.equal(c.close(), 'close');
  assert.deepEqual(c.calls, []);
});

test('Ligada, impede o fechamento e esconde a janela', () => {
  const c = setup();
  assert.equal(c.close(), 'hidden');
  assert.deepEqual(c.calls, ['prevent', 'create', 'hide']);
});

test('Fechar várias vezes reaproveita o ícone já criado', () => {
  const c = setup();
  c.control.sync(); c.close(); c.close();
  assert.deepEqual(c.calls, ['create', 'prevent', 'hide', 'prevent', 'hide']);
});

test('Pedir para sair deixa o próximo fechamento passar', () => {
  const c = setup();
  c.control.quit();
  assert.equal(c.close(), 'close');
  assert.deepEqual(c.calls, ['quit']);
});

test('Marcar encerramento externo não pede outra saída', () => {
  const c = setup();
  c.control.markQuitting();
  assert.equal(c.close(), 'close');
  assert.deepEqual(c.calls, []);
});

test('Sincronizar cria e destrói o ícone conforme a preferência', () => {
  const c = setup(false);
  c.control.sync(); c.enabled = true; c.control.sync(); c.control.sync();
  c.enabled = false; c.control.sync(); c.control.sync();
  c.enabled = true; c.control.sync();
  assert.deepEqual(c.calls, ['create', 'destroy', 'create']);
});

test('Abrir no ícone mostra a janela', () => {
  const c = setup();
  c.control.sync(); c.actions.onOpen();
  assert.deepEqual(c.calls, ['create', 'show']);
});

test('Sair no ícone pede encerramento e não esconde a janela', () => {
  const c = setup();
  c.control.sync(); c.actions.onQuit();
  assert.equal(c.close(), 'close');
  assert.deepEqual(c.calls, ['create', 'quit']);
});

test('Destruir sem ícone não tem efeito', () => {
  const c = setup();
  c.control.destroy();
  assert.deepEqual(c.calls, []);
});

test('Destruir o mesmo ícone duas vezes só o remove uma vez', () => {
  const c = setup();
  c.control.sync(); c.control.destroy(); c.control.destroy();
  assert.deepEqual(c.calls, ['create', 'destroy']);
});

test('Os dois ícones são PNG com as dimensões esperadas no IHDR', () => {
  for (const [name, size] of [['tray.png', 16], ['tray@2x.png', 32]]) {
    const png = fs.readFileSync(path.join(__dirname, '../src/assets', name));
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(png.toString('ascii', 12, 16), 'IHDR');
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
  }
});
