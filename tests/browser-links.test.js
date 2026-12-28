const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { webURL, isTwitchURL, openBrowserLink, detectBrowsers } = require('../src/browser-links');

test('permite somente links web sem credenciais', () => {
  for (const value of ['file:///C:/Windows', 'javascript:alert(1)', 'data:text/html,test', '--flag', 'https://user:pass@example.com']) {
    assert.throws(() => webURL(value));
  }
  assert.equal(webURL('https://www.twitch.tv/channel?a=1&b=2').hostname, 'www.twitch.tv');
  assert.equal(isTwitchURL('https://twitch.tv.evil.example'), false);
  assert.equal(isTwitchURL('https://www.twitch.tv/channel'), true);
});
test('navegador padrão recebe somente a URL validada', async () => {
  const calls = [];
  await openBrowserLink('https://www.twitch.tv/test?a=1&b=2', 'default', { browsers: [], openExternal: async url => calls.push(url) });
  assert.deepEqual(calls, ['https://www.twitch.tv/test?a=1&b=2']);
  await assert.rejects(openBrowserLink('file:///C:/test', 'default', { browsers: [], openExternal: async () => assert.fail('não deveria abrir') }));
});
test('navegador específico usa argumentos separados sem terminal', async () => {
  const executable = 'C:/Program Files/Browser/browser.exe';
  const url = 'https://example.com/?text=%22&x=1';
  await openBrowserLink(url, 'chrome', { browsers: [{ id: 'chrome', executable }], launch: (file, args, options) => {
    assert.equal(file, executable); assert.deepEqual(args, [url]); assert.equal(options.shell, false);
    const child = new EventEmitter(); child.unref = () => {};
    process.nextTick(() => child.emit('spawn')); return child;
  } });
});
test('navegador ausente ou falha ao iniciar produz erro', async () => {
  await assert.rejects(openBrowserLink('https://example.com', 'firefox', { browsers: [] }), /não encontrado/);
  await assert.rejects(openBrowserLink('https://example.com', 'chrome', {
    browsers: [{ id: 'chrome', executable: 'chrome.exe' }], launch: () => {
      const child = new EventEmitter(); process.nextTick(() => child.emit('error', new Error('ENOENT'))); return child;
    }
  }), /Não foi possível/);
});
test('detecção verifica instalações nos diretórios conhecidos', () => {
  const result = detectBrowsers({ LOCALAPPDATA: 'C:/Local' }, file => file.endsWith('chrome.exe'));
  assert(result.find(b => b.id === 'chrome').executable);
  assert.equal(result.find(b => b.id === 'firefox').executable, null);
});
test('navegador externo também passa pela função única: jogo vira endereço limpo; dúvida não abre', async () => {
  for (const [raw, clean] of [
    ['https://pokeidle.io/?hunt=rota-9', 'https://pokeidle.io/'], ['http://pokeidle.io/?hunt=rota-9', 'https://pokeidle.io/'],
    ['pokeidle.io', 'https://pokeidle.io/'], ['www.pokeidle.io/?hunt=x', 'https://pokeidle.io/'], ['https://pokeidle.io./?hunt=x', 'https://pokeidle.io/'],
    ['https://pokeidle.io:8443/?hunt=x', 'https://pokeidle.io/'], ['HTTPS://POKEIDLE.IO/?HUNT=X', 'https://pokeidle.io/'],
    ['https://user:senha@pokeidle.io/x', 'https://pokeidle.io/'], ['https://%70okeidle.io/?x=1', 'https://pokeidle.io/'],
    ['https://pokeidle.io/%3Fhunt%3Dx', 'https://pokeidle.io/'], ['https://beta.pokeidle.io/torre?lang=pt', 'https://pokeidle.io/'],
    ['https://idlehub.io/votar/x?jogador=Nick', 'https://idlehub.io/votar/x?jogador=Nick'],
    ['https://www.twitch.tv/canal?a=1', 'https://www.twitch.tv/canal?a=1'],
    ['https://accounts.google.com/o/oauth2/auth?state=xyz', 'https://accounts.google.com/o/oauth2/auth?state=xyz']
  ]) {
    const calls = [];
    await openBrowserLink(raw, 'default', { browsers: [], openExternal: async url => calls.push(url) });
    assert.deepEqual(calls, [clean], raw);
  }
  for (const raw of ['https://pokeidle.io.evil.example/?hunt=x', 'https://evil-pokeidle.io/', 'https://pоkeidle.io/', 'https://user:senha@exemplo.example/', 'lixo', 'file:///C:/x', 'javascript:alert(1)']) {
    await assert.rejects(openBrowserLink(raw, 'default', { browsers: [], openExternal: async () => assert.fail('não deveria abrir: ' + raw) }), raw);
  }
});
