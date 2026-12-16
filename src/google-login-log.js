const INTERVAL = 10 * 60 * 1000;

function isGoogleLogin(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'accounts.google.com' && !url.port;
  } catch { return false; }
}

function createGoogleLoginLog(log, now = Date.now) {
  // Por conta, durante a execução do app, inclusive após hibernar e reabrir.
  const accounts = new Map();
  return function watch(id, wc) {
    let counted = false;
    function record(url) {
      if (counted || !isGoogleLogin(url)) return;
      counted = true; // A resposta e o título podem sinalizar a mesma página.
      const state = accounts.get(id) ?? { count: 0, next: 0 };
      accounts.set(id, state);
      state.count++;
      const time = now();
      if (time < state.next) return;
      state.next = time + INTERVAL;
      log.warn('google', `Login do Google devolveu Erro 400 na Conta ${id + 1} (total na sessão: ${state.count})`);
    }
    wc.on('did-navigate', (_event, url, status) => {
      counted = false;
      if (status === 400) record(url);
    });
    wc.on('page-title-updated', (_event, title) => {
      if (/error\s*400/i.test(title)) record(wc.getURL());
    });
  };
}

module.exports = { createGoogleLoginLog };
