// Popups de votação usam a mesma sessão da conta, sem copiar cookies.
const { BrowserWindow } = require('electron');
const { webURL } = require('./browser-links');
// O botão VOTE do jogo passou do TopIdle para o IdleHub (idlehub.io/votar/pokeidle-io?jogador=NICK).
const { loginURL, openAddress } = require('./site-policy');
const voteSites = [
  { hosts: ['idlehub.io', 'www.idlehub.io'], path: '/votar/' },
  { hosts: ['topidle.com', 'www.topidle.com'], path: '/jogo/' }
];
function voteSite(value, strict) {
  try {
    const url = webURL(value);
    return url.protocol === 'https:' && (!strict || !url.port) && voteSites.find(site => site.hosts.includes(url.hostname) && url.pathname.startsWith(site.path));
  } catch { return false; }
}
function isVoteURL(value, strict = false) { return Boolean(voteSite(value, strict)); }
function createVotePopups({ parent, session, accountId, watchGoogleLogin, strict = () => false, blocked = () => {} }) {
  const windows = new Set();
  function options() {
    return { parent, width: 1000, height: 760, minWidth: 500, minHeight: 400,
      title: `Votação — Conta ${accountId + 1}`, autoHideMenuBar: true,
      webPreferences: { session, nodeIntegration: false, contextIsolation: true, sandbox: true, spellcheck: false } };
  }
  function allowed(value, site) {
    if (value === 'about:blank') return true; // janela vazia usada antes do POST OAuth
    try {
      const url = webURL(value);
      if (url.protocol === 'https:' && (!strict() || (!url.port && site?.hosts.includes(url.hostname)) || loginURL(value))) return true;
    } catch {}
    if (strict()) blocked();
    return false;
  }
  function register(popup, details, site = voteSite(details?.url, strict())) {
    windows.add(popup);
    popup.setMenu(null);
    popup.on('closed', () => windows.delete(popup));
    const wc = popup.webContents;
    watchGoogleLogin(accountId, wc);
    wc.on('page-title-updated', event => {
      event.preventDefault();
      let host = ''; try { host = new URL(wc.getURL()).hostname; } catch {}
      popup.setTitle(`Conta ${accountId + 1} — ${host || 'Votação'}`);
    });
    for (const event of ['will-navigate', 'will-redirect']) wc.on(event, (e, url) => {
      if (event === 'will-redirect' && e.isMainFrame === false && strict()) return;
      if (!allowed(e.url ?? url, site)) e.preventDefault();
    });
    // Mantém window.opener, POST e window.close nos fluxos de autenticação.
    wc.setWindowOpenHandler(({ url }) => allowed(url, site) && windows.size < 8
      ? { action: 'allow', overrideBrowserWindowOptions: options() } : { action: 'deny' });
    wc.on('did-create-window', (child, info) => register(child, info, site));
  }
  return {
    isOpen: () => windows.size > 0,
    response() { return windows.size < 8 ? { action: 'allow', overrideBrowserWindowOptions: options() } : { action: 'deny' }; },
    register,
    open(url) {
      if (!isVoteURL(url, strict()) || windows.size >= 8) return;
      const popup = new BrowserWindow(options()); register(popup, { url });
      popup.loadURL(openAddress(url)).catch(() => { if (!popup.isDestroyed()) popup.setTitle(`Conta ${accountId + 1} — Falha ao carregar; tente recarregar`); });
    },
    close() { for (const popup of windows) if (!popup.isDestroyed()) popup.destroy(); windows.clear(); }
  };
}
module.exports = { isVoteURL, createVotePopups };
