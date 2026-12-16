// Janelas fora do layout do jogo. Nenhum preload ou IPC para as páginas remotas.
'use strict';

const { watchUrl, allowedPage, allowedResource } = require('./lives-policy');
const PARTITION = 'persist:pokeidle-lives';

function playerStatus() {
  const video = document.querySelector('video');
  if (!video || video.error || video.ended) return 'desconhecido';
  if (video.paused) return 'pausado';
  if (video.readyState < 2) return 'desconhecido';
  return video.muted || video.volume === 0 ? 'mudo-no-player' : 'tocando';
}

// Somente as chaves de qualidade. Ao desligar, retirar só o valor exato sugerido.
function qualityPreference(enabled) {
  const twitch = location.hostname === 'www.twitch.tv';
  const key = twitch ? 'video-quality' : 'stream_quality';
  const value = twitch ? '{"default":"160p30"}' : '160';
  let changed = false;
  for (const storage of twitch ? [localStorage] : [localStorage, sessionStorage]) {
    if (enabled && storage.getItem(key) !== value) {
      storage.setItem(key, value);
      changed = true;
    } else if (!enabled && storage.getItem(key) === value) {
      storage.removeItem(key);
      changed = true;
    }
  }
  return changed;
}

function createLivesView({ BrowserWindow, session, parent }) {
  const targets = new Map();
  let isolated;
  function prepare() {
    if (isolated) return;
    const s = session.fromPartition(PARTITION);
    s.setPermissionRequestHandler((_wc, _name, cb) => cb(false));
    s.setPermissionCheckHandler(() => false);
    s.setDisplayMediaRequestHandler((_req, cb) => cb(null));
    s.on('will-download', event => event.preventDefault());
    s.webRequest.onBeforeRequest(({ webContentsId, resourceType, url }, done) => {
      const target = targets.get(webContentsId);
      const permit = target && (resourceType === 'mainFrame'
        ? allowedPage(target, url) : allowedResource(target.platform, url));
      done({ cancel: !permit });
    });
    isolated = s;
  }

  return function open(target, quality160, onClosed) {
    const login = !target.channel;
    const url = login ? (target.platform === 'kick' ? 'https://kick.com/' : 'https://www.twitch.tv/login') : watchUrl(target);
    if (!allowedPage(target, url)) throw Error('Destino inválido.');
    prepare();
    const popup = new BrowserWindow({
      ...(login ? { parent: parent() } : {}), show: false, skipTaskbar: !login,
      title: new URL(url).hostname, autoHideMenuBar: true,
      webPreferences: {
        partition: PARTITION, sandbox: true, nodeIntegration: false, contextIsolation: true,
        devTools: false, navigateOnDragDrop: false, backgroundThrottling: login,
        ...(login ? {} : { autoplayPolicy: 'no-user-gesture-required' })
      }
    });
    const wc = popup.webContents, id = wc.id;
    let failed = false, ready = false;
    const alive = () => !popup.isDestroyed() && !wc.isDestroyed();
    const destroy = () => { if (!popup.isDestroyed()) popup.destroy(); };
    const fail = () => { failed = true; destroy(); };
    popup.once('closed', () => { targets.delete(id); onClosed(failed); });
    targets.set(id, target);
    // Revalidar também no mundo isolado: a página pode ter navegado após a consulta.
    function run(expression) {
      if (login || !alive() || !allowedPage(target, wc.mainFrame.url)) throw Error('Destino inválido.');
      return wc.executeJavaScriptInIsolatedWorld(1, [{
        code: `if (location.href !== ${JSON.stringify(url)}) throw Error(); ${expression}`
      }]);
    }
    async function start() {
      await popup.loadURL(url);
      if (!alive() || login) return;
      // O player pode ter lido a preferência durante o carregamento. Recarregar no máximo uma vez.
      const changed = await run('(' + qualityPreference.toString() + ')(' + (quality160 ? 'true' : 'false') + ')');
      if (alive() && changed === true) await popup.loadURL(url);
      ready = true;
    }
    try {
      wc.setAudioMuted(true);
      wc.setWindowOpenHandler(() => ({ action: 'deny' }));
      popup.on('page-title-updated', event => event.preventDefault());
      wc.on('render-process-gone', fail);
      const guard = event => {
        if (event.isMainFrame === false ? !allowedResource(target.platform, event.url) : !allowedPage(target, event.url)) {
          event.preventDefault();
        }
      };
      for (const name of ['will-navigate', 'will-redirect', 'will-frame-navigate']) wc.on(name, guard);
      const check = () => {
        if (!alive()) return;
        const current = wc.mainFrame.url;
        if (!allowedPage(target, current)) fail();
        else if (login) popup.setTitle(new URL(current).hostname);
      };
      wc.on('did-navigate', check);
      wc.on('did-navigate-in-page', check);
      if (login) popup.show();
      void start().catch(fail);
    } catch {
      destroy();
      throw Error('Falha ao abrir a janela.');
    }
    return {
      destroy,
      read: () => ready ? run('(' + playerStatus.toString() + ')()') : 'desconhecido'
    };
  };
}

module.exports = { createLivesView };
