// Janelas fora do layout do jogo. Nenhum preload ou IPC para as páginas remotas.
'use strict';

const { watchUrl, allowedPage, allowedResource } = require('./lives-policy');
const { rewardScript } = require('./lives-recompensas');
const { openAddress } = require('./game-address');
const PARTITION = 'persist:pokeidle-lives';

const chatSelectors = {
  twitch: '.right-column, .stream-chat, [data-a-target="right-column-chat-bar"]',
  kick: '#channel-chatroom, #chatroom, #chatroom-messages'
};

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
      const { target, saveData } = targets.get(webContentsId) || {};
      // Imagens (inclusive emotes e banners). Não filtrar media, XHR ou CDNs compartilhadas.
      if (saveData && resourceType === 'image') return done({ cancel: true });
      const permit = target && (resourceType === 'mainFrame'
        ? allowedPage(target, url) : allowedResource(target.platform, url));
      done({ cancel: !permit });
    });
    isolated = s;
  }

  return function open(target, quality160, onClosed, options = {}) {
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
    let failed = false, ready = false, stalled = false;
    const pending = new Set();
    const alive = () => !popup.isDestroyed() && !wc.isDestroyed();
    const destroy = () => { if (!popup.isDestroyed()) popup.destroy(); };
    const fail = () => { failed = true; destroy(); };
    const stall = () => {
      if (failed || popup.isDestroyed()) return;
      stalled = true;
      fail();
    };
    popup.once('closed', () => {
      targets.delete(id);
      for (const cancel of pending) cancel();
      onClosed(failed, { ready, stalled });
    });
    // O Electron não cancela o script. Destruir a janela antes de tentar de novo,
    // inclusive se houver outras leituras ou cliques pendentes na mesma página.
    function bounded(operation, ms) {
      let timer, cancel;
      const deadline = new Promise((_, reject) => {
        cancel = () => reject(Error('Live indisponível.'));
        pending.add(cancel);
        timer = setTimeout(() => { stall(); cancel(); }, ms);
      });
      return Promise.race([operation, deadline]).finally(() => {
        clearTimeout(timer);
        pending.delete(cancel);
      });
    }
    const policy = { target, saveData: !login && options.saveData === true };
    targets.set(id, policy);
    let hideChat = !login && options.hideChat === true;
    let cssKey, revision = 0;
    async function styleChat() {
      const current = ++revision;
      if (!alive() || !allowedPage(target, wc.mainFrame.url)) return;
      try {
        if (cssKey) {
          const previous = cssKey;
          cssKey = undefined;
          await wc.removeInsertedCSS(previous);
        }
        if (!hideChat || current !== revision || !alive()) return;
        const key = await wc.insertCSS(chatSelectors[target.platform] + ' { display: none !important; }');
        if (current === revision) cssKey = key;
        else if (alive()) await wc.removeInsertedCSS(key);
      } catch {} // A navegação pode invalidar a folha; tentar novamente no próximo documento.
    }
    function setOptions(next) {
      if (login) return;
      policy.saveData = next.saveData === true;
      if (hideChat === next.hideChat) return;
      hideChat = next.hideChat === true;
      void styleChat();
    }
    // Revalidar também no mundo isolado: a página pode ter navegado após a consulta.
    function run(expression) {
      if (login || !alive() || !allowedPage(target, wc.mainFrame.url)) throw Error('Destino inválido.');
      return bounded(wc.executeJavaScriptInIsolatedWorld(1, [{
        code: `if (location.href !== ${JSON.stringify(url)}) throw Error(); ${expression}`
      }]), 10000);
    }
    async function start() {
      if (login) return popup.loadURL(openAddress(url));
      await bounded(popup.loadURL(openAddress(url)), 30000);
      if (!alive()) return;
      // O player pode ter lido a preferência durante o carregamento. Recarregar no máximo uma vez.
      const changed = await run('(' + qualityPreference.toString() + ')(' + (quality160 ? 'true' : 'false') + ')');
      if (alive() && changed === true) await bounded(popup.loadURL(openAddress(url)), 30000);
      ready = true;
    }
    try {
      wc.setAudioMuted(true);
      wc.setWindowOpenHandler(() => ({ action: 'deny' }));
      popup.on('page-title-updated', event => event.preventDefault());
      wc.on('render-process-gone', fail);
      if (!login) wc.on('unresponsive', stall);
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
      else wc.on('did-finish-load', () => {
        cssKey = undefined; // A folha anterior pertencia ao outro documento.
        void styleChat();
      });
      void start().catch(fail);
    } catch {
      destroy();
      throw Error('Falha ao abrir a janela.');
    }
    return {
      destroy, setOptions, isReady: () => ready && alive(),
      pid: () => !login && ready && alive() ? wc.getOSProcessId() : null,
      reload() {
        if (login || !ready || !alive() || !allowedPage(target, wc.mainFrame.url) || wc.isLoadingMainFrame()) return false;
        wc.reload();
        return true;
      },
      reward(action, follow) {
        if (login || !ready || !alive() || wc.isLoadingMainFrame()) throw Error('Live indisponível.');
        return run(rewardScript(target.platform, action, follow));
      },
      read: () => ready ? run('(' + playerStatus.toString() + ')()') : 'desconhecido'
    };
  };
}

async function clearLives(session) {
  const isolated = session.fromPartition(PARTITION);
  const result = await Promise.allSettled([isolated.clearStorageData(), isolated.clearCache(), isolated.clearAuthCache()]);
  if (result.some(item => item.status === 'rejected')) throw Error('Falha ao limpar Lives');
}
module.exports = { createLivesView, clearLives };
