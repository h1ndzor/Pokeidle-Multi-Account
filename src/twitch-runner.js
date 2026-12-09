// Vigia sem Electron: uma janela por ciclo; callbacks antigos nunca atualizam o estado.
const { READ_SCRIPT, CLAIM_SCRIPT, isAllowedUrl, watchUrl } = require('./twitch-farm');

function createTwitchRunner({ farm, openWindow, setTimer = setInterval, clearTimer = clearInterval, hasAuthCookie, now = () => performance.now(), log = () => {} }) {
  let epoch = 0, authEpoch = 0, window = null, timer = null;
  let claimPending = false, lastAttempt = -Infinity;
  function stop() {
    ++epoch;
    ++authEpoch;
    if (timer !== null) clearTimer(timer);
    timer = null;
    const previous = window;
    window = null;
    previous?.destroy();
    farm.stopWatching();
  }
  async function refreshAuth() {
    const id = ++authEpoch;
    let connected = false;
    try { connected = (await hasAuthCookie()) === true; } catch { log('twitch-auth-falhou'); }
    if (id !== authEpoch) return null;
    if (!connected && window) stop();
    farm.setConnected(connected);
    return connected;
  }
  async function start() {
    stop();
    const id = epoch;
    const config = farm.state();
    if (config.enabled && config.channel && (await refreshAuth()) === null) return;
    if (epoch !== id || !farm.startWatching().watching) return;
    const channel = farm.state().channel;
    const active = () => epoch === id && farm.state().watching && farm.state().channel === channel;
    try {
      window = openWindow(watchUrl(channel), () => { if (epoch === id) stop(); });
      const onChannel = () => {
        const url = window.url();
        if (!isAllowedUrl(url, { purpose: 'watch' })) return false;
        const { hostname, pathname } = new URL(url);
        return hostname === 'www.twitch.tv' && pathname.toLowerCase() === '/' + channel;
      };
      let busy = false;
      timer = setTimer(async () => {
        if (!active() || busy) return;
        busy = true;
        try {
          if (!await refreshAuth() || !active()) return;
          if (!onChannel()) { farm.readingFailed(); return; }
          const result = await window.read(READ_SCRIPT);
          if (!active()) return;
          if (!onChannel()) { farm.readingFailed(); return; }
          const reading = farm.applyReading(result);
          if (farm.state().autoClaim !== true || reading.claimable !== true || claimPending || now() - lastAttempt < 30000) return;
          if (!active() || !onChannel()) return;
          claimPending = true;
          try {
            const clicked = await window.read(CLAIM_SCRIPT);
            if (clicked === true && active() && onChannel()) farm.claimed();
          } finally { lastAttempt = now(); claimPending = false; }
        } catch {
          if (active()) { log('twitch-leitura-falhou'); farm.readingFailed(); }
        } finally { busy = false; }
      }, 15000);
    } catch { stop(); log('twitch-janela-falhou'); }
  }
  return { start, stop, refreshAuth };
}

module.exports = { createTwitchRunner };
