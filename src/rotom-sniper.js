// Rotom Sniper (extensão "Rotom Sniper - Assistente PokéIdle", da Chrome Web Store) dentro das contas.
//
// O app não distribui a extensão: ele copia a que já está instalada no Chrome, Edge, Brave, Opera ou Vivaldi
// (ou de uma pasta escolhida) para %APPDATA%\PokeIdleMulti\extensions\rotom-sniper e a carrega na sessão de cada
// conta ANTES de o jogo abrir: content scripts só entram em páginas carregadas depois.
//
// A pasta de destino é sempre a mesma. O Electron calcula o ID de uma extensão descompactada a partir do caminho, e
// o chrome.storage da extensão (regras, radar e histórico de cada conta) fica guardado por esse ID. Mudar a pasta
// a cada versão apagaria as regras a cada atualização.
//
// No Chrome o cockpit abre pelo ícone da barra de ferramentas (chrome.action), que não existe no Electron. Aqui ele
// abre numa janela própria, na sessão da conta, pelo botão 🎯 ou Ctrl+Alt+S. O sniper roda na página do jogo e
// continua trabalhando com o cockpit fechado.
const fs = require('node:fs');
const path = require('node:path');

const STORE_ID = 'olccbpdjdkbfgondiiaicmlifhbcggmk';
// Regras e radar. Compras, logs e saldos ficam em cada conta.
const RULE_KEYS = ['rotom_sniper_rules', 'rotom_sniper_config'];
const BROWSER_ROOTS = [
  { name: 'Google Chrome', base: 'LOCALAPPDATA', relative: 'Google/Chrome/User Data' },
  { name: 'Microsoft Edge', base: 'LOCALAPPDATA', relative: 'Microsoft/Edge/User Data' },
  { name: 'Brave', base: 'LOCALAPPDATA', relative: 'BraveSoftware/Brave-Browser/User Data' },
  { name: 'Vivaldi', base: 'LOCALAPPDATA', relative: 'Vivaldi/User Data' },
  { name: 'Opera', base: 'APPDATA', relative: 'Opera Software/Opera Stable' },
  { name: 'Opera GX', base: 'APPDATA', relative: 'Opera Software/Opera GX Stable' }
];

function compareVersions(a, b) {
  const pa = String(a).split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff) return diff > 0 ? 1 : -1;
  }
  return 0;
}

const guard = require('./extension-check');
const readManifest = (dir, fsImpl = fs) => guard.read(dir, fsImpl);
const isRotom = manifest => /^rotom\s+sniper(?:\s*[-–—]\s*assistente\s+pok[eé]idle)?$/i.test(manifest.name.trim());
// Sem ID conhecido da Web Store para a /hunt; não confiar no short_name.
const isHunt = manifest => /^\/?hunt\s+for\s+poke\s*idle$/i.test(manifest.name.trim());
function verifySource(dir, manifest, storeId, match, browserId) {
  if (!match(manifest)) throw Error('Nome de extensão inesperado.');
  const parent = path.dirname(dir);
  if (browserId !== undefined || path.basename(path.dirname(parent)).toLowerCase() === 'extensions') {
    browserId = path.basename(parent);
    if (path.basename(dir).replace(/_\d+$/, '') !== manifest.version) throw Error('Versão divergente da pasta.');
  }
  guard.identity(manifest, storeId, browserId);
}
const listDirs = (dir, fsImpl) => {
  try { guard.directory(dir, fsImpl); return fsImpl.readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name); }
  catch { return []; }
};

// Se o ID é conhecido, exigir ID e nome juntos, inclusive na atualização automática.
function findInstalled({ env = process.env, fsImpl = fs, storeId = STORE_ID, match = isRotom } = {}) {
  const found = [];
  for (const browser of BROWSER_ROOTS) {
    if (!env[browser.base]) continue;
    const root = path.join(env[browser.base], browser.relative);
    // Opera guarda as extensões na raiz do perfil; os outros, em Default, Profile 1…
    const profiles = ['', ...listDirs(root, fsImpl)];
    for (const profile of profiles) {
      const extensions = path.join(root, profile, 'Extensions');
      for (const id of listDirs(extensions, fsImpl)) {
        if (storeId && id !== storeId) continue;
        for (const version of listDirs(path.join(extensions, id), fsImpl)) {
          const dir = path.join(extensions, id, version);
          let manifest;
          try {
            manifest = readManifest(dir, fsImpl);
            verifySource(dir, manifest, storeId, match, id);
          } catch { continue; }
          found.push({ browser: browser.name, profile: profile || 'Padrão', dir, version: manifest.version, name: manifest.name });
        }
      }
    }
  }
  return found.sort((a, b) => compareVersions(b.version, a.version));
}

// Cópia limpa: o Chromium recusa extensões descompactadas com itens na raiz começando por "_" (como o
// _metadata da Web Store), exceto _locales.
function prepareExtension(source, destination, fsImpl, storeId, match) {
  const manifest = readManifest(source, fsImpl);
  verifySource(source, manifest, storeId, match);
  guard.inspectTree(source, fsImpl);
  // Nunca usar o próprio destino, a área de troca ou seus ancestrais como fonte.
  for (const target of [destination, destination + '.novo', destination + '.antigo']) {
    const a = path.resolve(source).toLowerCase() + path.sep, b = path.resolve(target).toLowerCase() + path.sep;
    if (a.startsWith(b) || b.startsWith(a)) throw Error('Escolha uma pasta externa ao app.');
  }
  const fresh = `${destination}.novo`, old = `${destination}.antigo`;
  fsImpl.mkdirSync(path.dirname(destination), { recursive: true });
  guard.directory(path.dirname(destination), fsImpl);
  fsImpl.rmSync(fresh, { recursive: true, force: true });
  fsImpl.cpSync(source, fresh, { recursive: true, filter: item => {
    const relative = path.relative(source, item);
    return !(relative && !relative.includes(path.sep) && relative.startsWith('_') && relative !== '_locales');
  } });
  guard.inspectTree(fresh, fsImpl);
  const staged = readManifest(fresh, fsImpl);
  if (JSON.stringify(staged) !== JSON.stringify(manifest)) throw Error('Manifesto alterado durante a cópia.');
  return () => {
    fsImpl.rmSync(old, { recursive: true, force: true });
    if (fsImpl.existsSync(destination)) fsImpl.renameSync(destination, old);
    try { fsImpl.renameSync(fresh, destination); }
    catch (error) { if (fsImpl.existsSync(old)) fsImpl.renameSync(old, destination); throw error; }
    fsImpl.rmSync(old, { recursive: true, force: true });
    return manifest;
  };
}
function copyExtension(source, destination, fsImpl = fs, storeId = STORE_ID, match = isRotom) {
  return prepareExtension(source, destination, fsImpl, storeId, match)();
}

// Página que faz o papel do cockpit: a do Rotom Sniper, ou o popup/opções de uma versão que mude o nome.
function cockpitPage(dir, manifest, fsImpl = fs) {
  const safe = page => guard.local(page) ? page : null;
  if (fsImpl.existsSync(path.join(dir, 'cockpit.html'))) return 'cockpit.html';
  return [manifest.action?.default_popup, manifest.browser_action?.default_popup, manifest.side_panel?.default_path,
    manifest.options_ui?.page, manifest.options_page].map(safe).find(Boolean) || null;
}

// Regras copiadas começam sem compras registradas: o limite de quantidade vale para cada conta.
function rulesForCopy(data) {
  const copy = {};
  if (Array.isArray(data?.rotom_sniper_rules)) copy.rotom_sniper_rules = data.rotom_sniper_rules.map(rule => ({ ...rule, totalBought: 0 }));
  if (data?.rotom_sniper_config && typeof data.rotom_sniper_config === 'object') copy.rotom_sniper_config = data.rotom_sniper_config;
  return copy;
}

const extensionsApi = ses => ses.extensions ?? ses;
const samePath = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
function withTimeout(promise, ms, message) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); timer.unref?.(); })])
    .finally(() => clearTimeout(timer));
}

// Uma extensão da Web Store copiada do navegador e carregada nas contas. Por padrão o Rotom Sniper (com cockpit e
// cópia de regras); com `title`, `storeId` e `match`, qualquer outra (a /hunt for PokeIdle usa só a parte comum).
function createRotomSniper({ folder, options, save, sessionOf, isActive, label, reload, changed,
  BrowserWindow, openExternal, env = process.env, fsImpl = fs, title = 'Rotom Sniper', article = 'o', storeId = STORE_ID, match = isRotom,
  accepts = match }) {
  let installed = null; // { version, name, page }
  let message = '';
  let busy = false;
  let ready;
  const ids = new Map(); // conta -> ID da extensão naquela sessão
  const cockpits = new Map(); // conta -> janela do cockpit

  function readInstalled() {
    try { const manifest = readManifest(folder, fsImpl); installed = { version: manifest.version, name: manifest.name, page: cockpitPage(folder, manifest, fsImpl) }; }
    catch { installed = null; }
  }
  function set(text) { message = text; changed(); }
  async function exclusive(task) {
    if (busy) throw new Error(`Aguarde a operação do ${title} em andamento.`);
    busy = true; changed();
    try { return await task(); } finally { busy = false; changed(); }
  }

  async function load(i) {
    const ses = sessionOf(i), api = extensionsApi(ses);
    const existing = api.getAllExtensions?.().find(e => samePath(e.path, folder));
    if (existing) { ids.set(i, existing.id); return; }
    const extension = await withTimeout(api.loadExtension(folder, { allowFileAccess: false }), 8000, 'tempo esgotado ao carregar a extensão');
    ids.set(i, extension.id);
  }
  async function unload(i) {
    closeCockpit(i);
    const ses = sessionOf(i), api = extensionsApi(ses);
    const loaded = api.getAllExtensions?.().filter(e => samePath(e.path, folder)) ?? [];
    const known = ids.get(i);
    if (known && !loaded.some(e => e.id === known)) loaded.push({ id: known });
    ids.delete(i);
    for (const extension of loaded) { try { await api.removeExtension(extension.id); } catch { /* Já removida. */ } }
  }
  function closeCockpit(i) {
    const win = cockpits.get(i);
    cockpits.delete(i);
    if (win && !win.isDestroyed()) win.destroy();
  }

  // Troca os arquivos com as contas descarregadas e recarrega as que usam o Sniper.
  async function replace(source, sourceLabel) {
    const manifest = readManifest(source, fsImpl);
    if (!accepts(manifest, source)) throw new Error(`"${manifest.name}" não parece ser ${article} ${title}.`);
    const commit = prepareExtension(source, folder, fsImpl, storeId, match);
    const before = installed?.version;
    for (let i = 0; i < 4; i++) await unload(i);
    commit();
    readInstalled();
    for (let i = 0; i < 4; i++) {
      if (!isActive(i) || !options().enabled[i]) continue;
      try { await load(i); reload(i); } catch (error) { set(`${label(i)}: não carregou (${error.message}).`); }
    }
    return before && before !== installed.version ? `Atualizado da v${before} para a v${installed.version} (${sourceLabel}).` : `v${installed.version} importada de ${sourceLabel}.`;
  }

  function bestInBrowsers() {
    const best = findInstalled({ env, fsImpl, storeId, match })[0];
    if (!best) throw new Error(`Não encontrei ${article} ${title} no Chrome, Edge, Brave, Opera ou Vivaldi. Instale pela Chrome Web Store ou use "Escolher pasta…".`);
    return best;
  }

  // Na abertura: importa ou atualiza a partir do navegador, antes de as contas carregarem o jogo.
  async function startup() {
    readInstalled();
    if (!options().autoUpdate) return;
    let best;
    try { best = findInstalled({ env, fsImpl, storeId, match })[0]; } catch { return; }
    if (!best || (installed && compareVersions(best.version, installed.version) <= 0)) return;
    try {
      const before = installed?.version;
      copyExtension(best.dir, folder, fsImpl, storeId, match);
      readInstalled();
      message = before ? `Atualizado automaticamente da v${before} para a v${installed.version} (${best.browser}).` : `v${installed.version} importada automaticamente do ${best.browser}.`;
    } catch (error) { message = `Não foi possível atualizar a partir do navegador: ${error.message}`; readInstalled(); }
  }

  async function withPage(i, task) {
    const open = cockpits.get(i);
    if (open && !open.isDestroyed() && !open.webContents.isLoading()) return task(open.webContents);
    const win = new BrowserWindow({ show: false, webPreferences: { session: sessionOf(i), nodeIntegration: false, contextIsolation: true, sandbox: true, spellcheck: false } });
    try {
      await withTimeout(win.loadURL(`chrome-extension://${ids.get(i)}/${installed.page}`), 15000, 'o cockpit não carregou');
      return await task(win.webContents);
    } finally { if (!win.isDestroyed()) win.destroy(); }
  }
  const storageCall = (method, argument) => `new Promise((ok, fail) => chrome.storage.local.${method}(${JSON.stringify(argument)}, result => chrome.runtime.lastError ? fail(new Error(chrome.runtime.lastError.message)) : ok(result ?? true)))`;

  return {
    start() { ready = startup(); return ready; },
    ready: () => ready,
    // Chamado antes de cada conta abrir o jogo. Falhas viram aviso; o jogo abre mesmo assim.
    async attach(i) {
      await ready;
      if (!installed || !options().enabled[i]) return;
      try { await load(i); }
      catch (error) { set(`${label(i)}: ${article} ${title} não carregou (${error.message}).`); throw error; }
      changed();
    },
    closeCockpit,
    cockpitOpen: i => cockpits.has(i),
    closeAll() { for (const i of [...cockpits.keys()]) closeCockpit(i); },
    loaded: i => ids.has(i),
    state() {
      return { installed: Boolean(installed), version: installed?.version || '', cockpit: Boolean(installed?.page), busy, message,
        autoUpdate: options().autoUpdate, enabled: [...options().enabled], loaded: [0, 1, 2, 3].map(i => ids.has(i)) };
    },
    importFromBrowser: () => exclusive(async () => {
      const best = bestInBrowsers();
      set(await replace(best.dir, `${best.browser} (${best.profile})`));
    }),
    importFromFolder: dir => exclusive(async () => { set(await replace(dir, 'pasta escolhida')); }),
    remove: () => exclusive(async () => {
      for (let i = 0; i < 4; i++) { await unload(i); if (isActive(i) && options().enabled[i]) reload(i); }
      fsImpl.rmSync(folder, { recursive: true, force: true });
      readInstalled();
      set(`${title} removid${article} do app. Os dados de cada conta continuam guardados caso você importe de novo.`);
    }),
    setAutoUpdate(value) { options().autoUpdate = value; save(); changed(); },
    setEnabled: (i, enabled) => exclusive(async () => {
      const previous = options().enabled[i];
      options().enabled[i] = enabled;
      try { save(); } catch (error) { options().enabled[i] = previous; throw error; }
      if (!installed || !isActive(i)) return;
      if (enabled) await load(i); else await unload(i);
      reload(i); // Content scripts só entram (ou saem) com a página recarregada.
    }),
    openCockpit(i) {
      if (!installed) throw new Error('Importe o Rotom Sniper em Configurações → Rotom Sniper.');
      if (!options().enabled[i]) throw new Error(`O Rotom Sniper está desligado na ${label(i)}.`);
      if (!ids.has(i)) throw new Error(`O Rotom Sniper ainda não carregou na ${label(i)}.`);
      if (!installed.page) throw new Error('Esta versão do Rotom Sniper não tem cockpit; use os controles dentro do jogo.');
      const open = cockpits.get(i);
      if (open && !open.isDestroyed()) { if (open.isMinimized()) open.restore(); open.show(); open.focus(); return; }
      const origin = `chrome-extension://${ids.get(i)}/`;
      const win = new BrowserWindow({ width: 1160, height: 760, minWidth: 640, minHeight: 480, title: `Rotom Sniper — ${label(i)}`,
        autoHideMenuBar: true, backgroundColor: '#101722',
        webPreferences: { session: sessionOf(i), nodeIntegration: false, contextIsolation: true, sandbox: true, spellcheck: false } });
      win.setMenu(null);
      cockpits.set(i, win);
      win.on('closed', () => { if (cockpits.get(i) === win) cockpits.delete(i); });
      const wc = win.webContents;
      // O título da janela mostra a conta; a página do cockpit não pode trocá-lo.
      win.on('page-title-updated', event => event.preventDefault());
      wc.on('will-navigate', (event, url) => { if (!url.startsWith(origin)) { event.preventDefault(); void openExternal(url).catch(() => {}); } });
      wc.setWindowOpenHandler(({ url }) => { void openExternal(url).catch(() => {}); return { action: 'deny' }; });
      win.loadURL(origin + installed.page).catch(() => { if (!win.isDestroyed()) win.setTitle(`Rotom Sniper — ${label(i)} (falha ao abrir; feche e tente de novo)`); });
    },
    copyRules: (from, targets) => exclusive(async () => {
      if (!ids.has(from) || !installed?.page) throw new Error(`O Rotom Sniper precisa estar carregado na ${label(from)}.`);
      const data = rulesForCopy(await withPage(from, wc => wc.executeJavaScript(storageCall('get', RULE_KEYS))));
      if (!Object.keys(data).length) throw new Error(`A ${label(from)} ainda não tem regras salvas no Rotom Sniper.`);
      const done = [];
      for (const i of targets) {
        if (i === from || !ids.has(i)) continue;
        await withPage(i, wc => wc.executeJavaScript(storageCall('set', data)));
        done.push(label(i));
      }
      if (!done.length) throw new Error('Nenhuma outra conta ativa está com o Rotom Sniper carregado.');
      set(`Regras e radar da ${label(from)} copiados para ${done.join(', ')}.`);
    })
  };
}

module.exports = { STORE_ID, RULE_KEYS, compareVersions, readManifest, findInstalled, copyExtension, cockpitPage, rulesForCopy, createRotomSniper,
  createExtension: createRotomSniper, isRotom, isHunt };
