const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { STORE_ID, compareVersions, findInstalled, copyExtension, cockpitPage, rulesForCopy, createRotomSniper } = require('../src/rotom-sniper');

function temp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'rotom-test-')); }
function extension(dir, manifest, extra = {}) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'Rotom Sniper - Assistente PokéIdle', ...manifest }));
  for (const [file, content] of Object.entries(extra)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), content);
  }
  return dir;
}

test('compara versões numericamente', () => {
  assert.equal(compareVersions('1.5.10', '1.5.9'), 1);
  assert.equal(compareVersions('1.5', '1.5.0'), 0);
  assert.equal(compareVersions('1.4.9', '1.5'), -1);
});

test('encontra a versão mais nova nos perfis dos navegadores', () => {
  const root = temp();
  const env = { LOCALAPPDATA: path.join(root, 'local'), APPDATA: path.join(root, 'roaming') };
  const chrome = path.join(env.LOCALAPPDATA, 'Google/Chrome/User Data');
  extension(path.join(chrome, 'Default/Extensions', STORE_ID, '1.5.2_0'), { version: '1.5.2' });
  extension(path.join(chrome, 'Profile 1/Extensions', STORE_ID, '1.5.6_0'), { version: '1.5.6' });
  // Opera guarda as extensões na raiz do perfil; outro ID, recusado mesmo com o nome certo.
  extension(path.join(env.APPDATA, 'Opera Software/Opera Stable/Extensions/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/1.5.4_0'), { version: '1.5.4' });
  // Outra extensão qualquer não entra.
  extension(path.join(chrome, 'Default/Extensions/qualquer/2.0.0_0'), { version: '2.0.0', name: 'Outra extensão' });
  const found = findInstalled({ env });
  assert.deepEqual(found.map(f => [f.browser, f.profile, f.version]), [
    ['Google Chrome', 'Profile 1', '1.5.6'], ['Google Chrome', 'Default', '1.5.2']
  ]);
  assert.deepEqual(findInstalled({ env: {} }), []);
});

test('copia sem _metadata, mantém _locales e substitui a versão anterior', () => {
  const root = temp();
  const source = extension(path.join(root, 'src'), { version: '1.5.6' }, {
    'cockpit.html': '<html></html>', '_metadata/verified_contents.json': '{}', '_locales/pt_BR/messages.json': '{}', 'sub/_interno.js': ''
  });
  const destination = path.join(root, 'app/extensions/rotom-sniper');
  extension(destination, { version: '1.5.2' }, { 'velho.js': '' });
  const manifest = copyExtension(source, destination);
  assert.equal(manifest.version, '1.5.6');
  assert.equal(fs.existsSync(path.join(destination, '_metadata')), false);
  assert.equal(fs.existsSync(path.join(destination, '_locales/pt_BR/messages.json')), true);
  assert.equal(fs.existsSync(path.join(destination, 'sub/_interno.js')), true);
  assert.equal(fs.existsSync(path.join(destination, 'velho.js')), false);
  assert.equal(fs.existsSync(`${destination}.novo`) || fs.existsSync(`${destination}.antigo`), false);
  assert.throws(() => copyExtension(path.join(root, 'nada'), destination));
  assert.equal(JSON.parse(fs.readFileSync(path.join(destination, 'manifest.json'))).version, '1.5.6');
});

test('escolhe o cockpit e recusa caminhos externos', () => {
  const root = temp();
  const withCockpit = extension(path.join(root, 'a'), { version: '1' }, { 'cockpit.html': '' });
  assert.equal(cockpitPage(withCockpit, {}), 'cockpit.html');
  const withPopup = extension(path.join(root, 'b'), { version: '1' });
  assert.equal(cockpitPage(withPopup, { action: { default_popup: 'popup.html' } }), 'popup.html');
  assert.equal(cockpitPage(withPopup, { action: { default_popup: '../fora.html' }, options_page: 'https://x.y' }), null);
});

test('regras copiadas começam sem compras', () => {
  const copy = rulesForCopy({ rotom_sniper_rules: [{ id: 1, maxQty: 5, totalBought: 4 }], rotom_sniper_config: { snipeAnyShiny: true }, rotom_sniper_logs: ['x'] });
  assert.deepEqual(copy, { rotom_sniper_rules: [{ id: 1, maxQty: 5, totalBought: 0 }], rotom_sniper_config: { snipeAnyShiny: true } });
  assert.deepEqual(rulesForCopy({}), {});
});

function fakeSessions() {
  return Array.from({ length: 4 }, (_, i) => {
    const loaded = [];
    return { loaded, extensions: {
      getAllExtensions: () => [...loaded],
      loadExtension: async dir => { const ext = { id: 'ext' + i, path: dir }; loaded.push(ext); return ext; },
      removeExtension: async id => { const index = loaded.findIndex(e => e.id === id); if (index >= 0) loaded.splice(index, 1); }
    } };
  });
}

test('importa, carrega nas contas ligadas e recarrega só elas', async () => {
  const root = temp();
  const env = { LOCALAPPDATA: path.join(root, 'local') };
  extension(path.join(env.LOCALAPPDATA, 'Microsoft/Edge/User Data/Default/Extensions', STORE_ID, '1.5.6_0'), { version: '1.5.6' }, { 'cockpit.html': '' });
  const sessions = fakeSessions(), reloads = [];
  const options = { enabled: [true, false, true, true], autoUpdate: false };
  const sniper = createRotomSniper({ folder: path.join(root, 'app/rotom-sniper'), options: () => options, save: () => {},
    sessionOf: i => sessions[i], isActive: i => i !== 3, label: i => 'Conta ' + (i + 1), reload: i => reloads.push(i), changed: () => {},
    BrowserWindow: class {}, openExternal: async () => {}, env });
  await sniper.start();
  assert.equal(sniper.state().installed, false); // atualização automática desligada
  await sniper.attach(0);
  assert.equal(sessions[0].loaded.length, 0);
  await sniper.importFromBrowser();
  const state = sniper.state();
  assert.equal(state.version, '1.5.6');
  assert.deepEqual(state.loaded, [true, false, true, false]);
  assert.deepEqual(reloads, [0, 2]);
  assert.match(state.message, /Microsoft Edge/);
  // Já carregada: não duplica.
  await sniper.attach(0);
  assert.equal(sessions[0].loaded.length, 1);
  await sniper.setEnabled(0, false);
  assert.equal(sessions[0].loaded.length, 0);
  assert.deepEqual(options.enabled, [false, false, true, true]);
  assert.throws(() => sniper.openCockpit(0), /desligado/);
  assert.throws(() => sniper.openCockpit(3), /ainda não carregou/);
});

test('atualiza sozinho na abertura quando o navegador tem versão mais nova', async () => {
  const root = temp();
  const env = { LOCALAPPDATA: path.join(root, 'local') };
  const folder = path.join(root, 'app/rotom-sniper');
  extension(folder, { version: '1.5.2' });
  extension(path.join(env.LOCALAPPDATA, 'Google/Chrome/User Data/Default/Extensions', STORE_ID, '1.5.6_0'), { version: '1.5.6' });
  const options = { enabled: [true, true, true, true], autoUpdate: true };
  const sniper = createRotomSniper({ folder, options: () => options, save: () => {}, sessionOf: () => fakeSessions()[0],
    isActive: () => true, label: i => 'Conta ' + (i + 1), reload: () => {}, changed: () => {}, BrowserWindow: class {}, openExternal: async () => {}, env });
  await sniper.start();
  assert.equal(sniper.state().version, '1.5.6');
  assert.match(sniper.state().message, /1\.5\.2 para a v1\.5\.6/);
});

test('sem extensão no navegador explica o que fazer', async () => {
  const options = { enabled: [true, true, true, true], autoUpdate: true };
  const sniper = createRotomSniper({ folder: path.join(temp(), 'x'), options: () => options, save: () => {}, sessionOf: () => fakeSessions()[0],
    isActive: () => true, label: () => '', reload: () => {}, changed: () => {}, BrowserWindow: class {}, openExternal: async () => {}, env: {} });
  await sniper.start();
  await assert.rejects(sniper.importFromBrowser(), /Escolher pasta/);
  assert.throws(() => sniper.openCockpit(0), /Importe/);
});

test('a mesma importação serve para a /hunt for PokeIdle, reconhecida pelo nome', async () => {
  const { isHunt } = require('../src/rotom-sniper');
  const root = temp();
  const env = { LOCALAPPDATA: path.join(root, 'local') };
  const chrome = path.join(env.LOCALAPPDATA, 'Google/Chrome/User Data/Default/Extensions');
  extension(path.join(chrome, 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb/1.0.23_0'), { version: '1.0.23', name: '/hunt for PokeIdle' });
  extension(path.join(chrome, STORE_ID, '1.5.6_0'), { version: '1.5.6' });
  const sessions = fakeSessions(), reloads = [];
  const options = { enabled: [true, true, false, true], autoUpdate: true };
  const hunt = createRotomSniper({ folder: path.join(root, 'app/hunt-for-pokeidle'), options: () => options, save: () => {},
    sessionOf: i => sessions[i], isActive: () => true, label: i => 'Conta ' + (i + 1), reload: i => reloads.push(i), changed: () => {},
    BrowserWindow: class {}, openExternal: async () => {}, env, title: '/hunt for PokeIdle', article: 'a', storeId: '', match: isHunt, accepts: isHunt });
  await hunt.start();
  assert.equal(hunt.state().version, '1.0.23', 'só a /hunt, não o Rotom Sniper');
  assert.match(hunt.state().message, /importada automaticamente do Google Chrome/);
  await hunt.attach(0); await hunt.attach(2);
  assert.deepEqual(hunt.state().loaded, [true, false, false, false]);
  await assert.rejects(hunt.importFromFolder(extension(path.join(root, 'outra'), { version: '1.0.0', name: 'Rotom Sniper' })), /não parece ser a \/hunt for PokeIdle/);
  await hunt.remove();
  assert.match(hunt.state().message, /\/hunt for PokeIdle removida/);
});

test('ID da loja não substitui nome e versão; pasta manual do navegador também exige ID certo', () => {
  const root = temp(), env = {LOCALAPPDATA:root};
  const chrome = path.join(root,'Google/Chrome/User Data/Default/Extensions');
  extension(path.join(chrome,STORE_ID,'9_0'),{version:'9',name:'Outro',short_name:'Rotom Sniper'});
  extension(path.join(chrome,STORE_ID,'8_0'),{version:'7'});
  const wrong = extension(path.join(chrome,'a'.repeat(32),'10_0'),{version:'10'});
  assert.deepEqual(findInstalled({env}),[]);
  assert.throws(() => copyExtension(wrong,path.join(root,'dest')));
});

test('nome, campos, versão e referências locais são obrigatórios mesmo com cockpit', () => {
  const root = temp(), dest = path.join(root,'dest');
  for (const bad of [{ name:'Fake Rotom Sniper' }, { id:'a'.repeat(32) }, { key:'invalid' },
    { manifest_version:1 }, { version:'1..2' }, { version:'65536' }, { version:'0' },
    { permissions:{} }, { content_scripts:[{matches:['https://pokeidle.io/*'], js:['../x.js']}] },
    { background:{service_worker:'C:\\fora.js'} }, { action:{default_popup:'/fora'} },
    { web_accessible_resources:[{resources:['%2e%2e/x']}] }, { icons:{16:'https://x.example'} }]) {
    const source = extension(path.join(root,'source'),{ version:'1', ...bad },{'cockpit.html':''});
    assert.throws(() => copyExtension(source,dest));
    assert.ok(!fs.existsSync(dest));
  }
});

test('recusa links no manifesto, na raiz e na árvore sem substituir a versão instalada', () => {
  const root=temp(), dest=extension(path.join(root,'dest'),{version:'1'});
  const dir=extension(path.join(root,'src'),{version:'2'});
  const link=path.join(root,'alias');
  fs.symlinkSync(dir,link,'junction');
  assert.throws(() => copyExtension(link,dest));
  fs.symlinkSync(dest,path.join(dir,'sub'),'junction');
  assert.throws(() => copyExtension(dir,dest));
  if (process.platform !== 'win32') {
    const another=path.join(root,'another');
    fs.mkdirSync(another);
    fs.symlinkSync(path.join(dir,'manifest.json'),path.join(another,'manifest.json'));
    assert.throws(() => copyExtension(another,dest));
  }
  assert.equal(require('../src/rotom-sniper').readManifest(dest).version,'1');
});

test('recusa excesso de tamanho por arquivo, soma e quantidade antes de copiar', () => {
  const root=temp(), source=extension(path.join(root,'src'),{version:'2'},{'x.js':''});
  for (const [count, size] of [[1,33],[5,30],[4097,0]]) {
    const fake = {
      ...fs, readdirSync: () => Array(count).fill('x.js'),
      lstatSync: item => item.endsWith('x.js') ? Object.assign(fs.lstatSync(item), {size:size*1024*1024}) : fs.lstatSync(item)
    };
    assert.throws(() => copyExtension(source,path.join(root,'dest'),fake), /limites/);
  }
});
