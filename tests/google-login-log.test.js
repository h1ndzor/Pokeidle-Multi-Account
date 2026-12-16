const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createGoogleLoginLog } = require('../src/google-login-log');

const login = 'https://accounts.google.com/example?private=omitir#fragmento';
function fixture() {
  let time = 0;
  const lines = [];
  const watch = createGoogleLoginLog({ warn: (...args) => lines.push(args) }, () => time);
  function windowFor(id) {
    const wc = new EventEmitter();
    watch(id, wc);
    return {
      navigate(url, status) {
        wc.getURL = () => url;
        wc.emit('did-navigate', {}, url, status, '');
      },
      title(value) { wc.emit('page-title-updated', {}, value, true); }
    };
  }
  return { lines, windowFor, advance(ms) { time += ms; } };
}

test('Google: HTTP e título contam uma vez por página; nunca inclui URL nem título', () => {
  const { windowFor, lines, advance } = fixture();
  const page = windowFor(0);
  page.navigate(login, 400);
  page.title('Error 400: omitir');
  advance(600000);
  page.title('Error400');
  page.navigate(login, 200);
  page.title('ERROR  400: omitir');
  assert.deepEqual(lines, [
    ['google', 'Login do Google devolveu Erro 400 na Conta 1 (total na sessão: 1)'],
    ['google', 'Login do Google devolveu Erro 400 na Conta 1 (total na sessão: 2)']
  ]);
});

test('Google: janela, popup e reabertura compartilham limite e contador, outra conta não', () => {
  const { windowFor, lines, advance } = fixture();
  windowFor(0).navigate(login, 400);
  advance(599999);
  windowFor(0).navigate(login, 400);
  windowFor(1).navigate(login, 400);
  assert.equal(lines.length, 2);
  assert.match(lines[1][1], /Conta 2 .*sessão: 1/);
  advance(1);
  windowFor(0).navigate(login, 400);
  assert.equal(lines.length, 3);
  assert.match(lines[2][1], /Conta 1 .*sessão: 3/);
});

test('Google: ignora outros hosts, URL inválida e resposta sem sinal de erro 400', () => {
  const { windowFor, lines } = fixture();
  const page = windowFor(0);
  for (const url of ['inválida', 'https://accounts.google.com.example.org', 'https://pokeidle.io', 'https://google.com']) {
    page.navigate(url, 400);
    page.title('Error 400');
  }
  page.navigate(login, 403);
  page.title('Error 403');
  assert.deepEqual(lines, []);
});
