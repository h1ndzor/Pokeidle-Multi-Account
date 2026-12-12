const channels = require('./update-channel');
const CHECK_EVERY_MS = 6 * 3600000;

// onError(erro) recebe cada falha do atualizador, para o registro de erros.
function createUpdates({ updater, enabled, version, preference, disabledReason, notify, prepareInstall, announce = () => {}, onError = () => {},
  every = (fn, ms) => { const t = setInterval(fn, ms); t.unref?.(); return t; } }) {
  let state = { phase: enabled ? 'idle' : 'disabled', version, channel: channels.resolve(preference, version), nextVersion: '', percent: 0,
    message: enabled ? 'Pronto para verificar atualizações.' : disabledReason };
  let announced = '', locked = false, offer = null, transfer = null;
  const set = values => { state = { ...state, ...values }; updater.autoInstallOnAppQuit = !locked && state.phase === 'ready'; notify(); };
  const fail = () => set({ phase: 'error', message: 'Não foi possível atualizar. Confira a conexão e tente verificar novamente.' });
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  updater.allowPrerelease = false;
  updater.allowDowngrade = false;
  updater.on('checking-for-update', () => { if (state.phase !== 'ready') set({ phase: 'checking', message: 'Verificando novas versões…' }); });
  updater.on('update-available', info => {
    if (state.phase !== 'checking') return;
    // O provedor compara SemVer; recuse também um manifesto pré-release em uma tag final mal rotulada.
    if (state.channel === 'stable' && info.version.split('+')[0].includes('-')) {
      set({ phase: 'current', nextVersion: '', message: 'Nenhuma versão estável mais nova disponível.' });
      return;
    }
    set({ phase: 'available', nextVersion: info.version, percent: 0, message: `Versão ${info.version} disponível para baixar.` });
  });
  updater.on('update-not-available', () => { if (state.phase !== 'ready') set({ phase: 'current', nextVersion: '', message: 'Você está na versão mais recente.' }); });
  updater.on('download-progress', info => state.phase === 'downloading' && set({ phase: 'downloading', percent: Math.max(0, Math.min(100, Math.round(info.percent || 0))),
    message: `Baixando a versão ${state.nextVersion || 'nova'} em segundo plano…` }));
  updater.on('update-downloaded', info => {
    if (locked || transfer?.cancelled || state.phase !== 'downloading' || info.version !== state.nextVersion) return;
    set({ phase: 'ready', nextVersion: info.version, percent: 100, message: `Versão ${info.version} pronta. Será instalada ao fechar o app desbloqueado.` });
    if (announced !== info.version) { announced = info.version; announce(info.version); }
  });
  updater.on('error', error => { if (transfer?.cancelled) return; onError(error); if (state.phase !== 'ready' && state.phase !== 'installing') fail(); });

  async function action(name) {
    if (!enabled || locked) return;
    try {
      // Um download que falhou é retomado por "Verificar" (a versão nova volta a ser oferecida).
      if (name === 'check' && ['idle', 'current', 'error'].includes(state.phase)) {
        offer = null;
        set({ phase: 'checking', percent: 0, message: 'Verificando novas versões…' });
        Object.assign(updater, channels.flags(state.channel));
        const result = await updater.checkForUpdates();
        if (state.phase === 'available') {
          offer = result?.cancellationToken;
          await action('download');
        }
      } else if (name === 'download' && state.phase === 'available' && offer && !transfer) {
        set({ phase: 'downloading', message: 'Baixando a atualização…' });
        transfer = offer;
        try { await updater.downloadUpdate(transfer); }
        catch (error) { if (!transfer.cancelled) throw error; }
        finally {
          if (transfer.cancelled) {
            transfer = offer = null;
            set({ phase: 'idle', nextVersion: '', percent: 0 });
            if (!locked) await action('check');
          } else transfer = null;
        }
      } else if (name === 'install' && state.phase === 'ready') {
        set({ phase: 'installing', message: 'Reiniciando para instalar…' });
        await prepareInstall();
        if (locked || state.phase !== 'installing') return;
        updater.quitAndInstall(true, true); // silenciosa, e o app abre de novo sozinho
      }
    } catch (error) { onError(error); fail(); }
  }

  return {
    setLocked(value) {
      locked = value;
      updater.autoInstallOnAppQuit = !locked && state.phase === 'ready';
      if (locked && transfer && state.phase === 'downloading') transfer.cancel();
      if (locked && state.phase === 'installing') set({ phase: 'ready' });
      if (!locked && state.phase === 'available') void action('download');
      if (!locked && state.phase === 'idle') void action('check');
    },
    setChannel(value, persist) {
      if (!channels.valid(value) || ['checking','downloading','installing'].includes(state.phase)) throw Error('Canal indisponível.');
      persist(value);
      if (value !== state.channel) set({ channel: value, nextVersion: '', percent: 0,
        phase: enabled ? 'idle' : 'disabled', message: enabled ? 'Canal alterado. Verifique quando quiser.' : disabledReason });
    },
    getState: () => ({ ...state }),
    action,
    // Primeira verificação logo depois de abrir; depois, a cada 6 horas.
    start() { if (enabled) every(() => { void action('check'); }, CHECK_EVERY_MS); }
  };
}
module.exports = { createUpdates, CHECK_EVERY_MS };
