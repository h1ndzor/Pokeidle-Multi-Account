const channels = require('./update-channel');
const CHECK_EVERY_MS = 6 * 3600000;
const INSTALL_GRACE_MS = 15000; // Prazo para o fechamento para instalar começar depois do pedido.

// onError(erro) recebe cada falha do atualizador, para o registro de erros.
// markQuitting avisa que o fechamento para instalar começou (antes disso, erro na instalação devolve a tela).
// disarmInstall desarma a instalação automática desta saída quando a gravação das sessões falha ao fechar:
// melhor não atualizar do que fechar e pedir login de novo sem avisar.
// Uma versão cuja instalação FALHOU não volta a instalar ao fechar por conta própria (a verificação periódica
// pode baixá-la de novo, mas fechar não instala sem a pessoa pedir); versão nova ou canal novo recomeça o ciclo.
function createUpdates({ updater, enabled, version, preference, disabledReason, notify, prepareInstall, announce = () => {}, onError = () => {},
  every = (fn, ms) => { const t = setInterval(fn, ms); t.unref?.(); return t; },
  delay = (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; } }) {
  let state = { phase: enabled ? 'idle' : 'disabled', version, channel: channels.resolve(preference, version), nextVersion: '', percent: 0,
    message: enabled ? 'Pronto para verificar atualizações.' : disabledReason };
  let announced = '', locked = false, offer = null, transfer = null;
  let disarmed = false, quitting = false, installTimer = null, failedVersion = '';
  const INSTALL_FAILED_MESSAGE = 'A instalação não começou. Use Verificar para tentar de novo.';
  const clearInstallTimer = () => { if (installTimer) { clearTimeout(installTimer); installTimer = null; } };
  // Falha antes da saída: libera "Verificar" de novo, sem repetir a instalação em laço. A versão que falhou
  // fica lembrada: o fechamento comum não pode instalá-la sozinho de novo (só um "⬆ Atualizar" explícito).
  const installFailed = () => { if (state.phase !== 'installing') return; failedVersion = state.nextVersion || failedVersion; clearInstallTimer(); set({ phase: 'error', nextVersion: '', percent: 0, message: INSTALL_FAILED_MESSAGE }); };
  const set = values => { state = { ...state, ...values }; updater.autoInstallOnAppQuit = !locked && !disarmed && state.phase === 'ready'; notify(); };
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
    // A desarmação vale só para a saída em que aconteceu; versão nova chega, ciclo novo. A MESMA versão cuja
    // instalação já falhou não rearma a instalação ao fechar: ela fica pronta para um "⬆ Atualizar" explícito.
    disarmed = info.version === failedVersion ? true : false;
    set({ phase: 'ready', nextVersion: info.version, percent: 100,
      message: disarmed && info.version === failedVersion
        ? `Versão ${info.version} pronta, mas não instala ao fechar nesta sessão: a tentativa anterior falhou. Use "⬆ Atualizar" quando quiser instalar.`
        : `Versão ${info.version} pronta. Será instalada ao fechar o app desbloqueado.` });
    if (announced !== info.version) { announced = info.version; announce(info.version); }
  });
  updater.on('error', error => {
    if (transfer?.cancelled) return;
    if (state.phase === 'installing') {
      // Encerramento já começou (before-quit-for-update): o app está saindo; a tela não precisa de estado novo.
      if (quitting) return;
      onError(error);
      installFailed();
      return;
    }
    onError(error);
    if (state.phase !== 'ready') fail();
  });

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
        try { await prepareInstall(); }
        catch (error) {
          // Falha no preparo (gravação das sessões, por exemplo) tem mensagem própria na tela: não vira
          // "problema de conexão".
          onError(error);
          set({ phase: 'error', nextVersion: '', percent: 0, message: error?.message || INSTALL_FAILED_MESSAGE });
          return;
        }
        if (locked || state.phase !== 'installing') return;
        // Exceção síncrona do instalador é falha desta tentativa (como o evento de erro): libera Verificar e
        // lembra a versão para o fechamento comum não instalar sozinho de novo.
        try { updater.quitAndInstall(true, true); } // silenciosa, e o app abre de novo sozinho
        catch (error) { onError(error); installFailed(); return; }
        // Se o fechamento não começar (erro sem evento ou chamada sem efeito), o prazo devolve a tela: volta
        // para "error", que só verifica de novo quando a pessoa pedir — sem repetir a instalação em laço.
        clearInstallTimer();
        installTimer = delay(() => { installTimer = null; if (!quitting && state.phase === 'installing') { onError(Error('O app não fechou para instalar.')); installFailed(); } }, INSTALL_GRACE_MS);
      }
    } catch (error) { onError(error); fail(); }
  }

  return {
    setLocked(value) {
      locked = value;
      updater.autoInstallOnAppQuit = !locked && !disarmed && state.phase === 'ready';
      if (locked && transfer && state.phase === 'downloading') transfer.cancel();
      if (locked && state.phase === 'installing') { clearInstallTimer(); set({ phase: 'ready' }); }
      if (!locked && state.phase === 'available') void action('download');
      if (!locked && state.phase === 'idle') void action('check');
    },
    setChannel(value, persist) {
      if (!channels.valid(value) || ['checking','downloading','installing'].includes(state.phase)) throw Error('Canal indisponível.');
      // Persiste primeiro: se a gravação falhar, nada do estado muda (a lembrança da versão que falhou e o
      // desarme desta saída continuam valendo) — o chamador desfaz o config e relança o erro.
      persist(value);
      // Só canal realmente diferente recomeça o ciclo; escolher o mesmo canal não esquece a versão que falhou.
      if (value !== state.channel) {
        disarmed = false; failedVersion = '';
        set({ channel: value, nextVersion: '', percent: 0,
        phase: enabled ? 'idle' : 'disabled', message: enabled ? 'Canal alterado. Verifique quando quiser.' : disabledReason });
      }
    },
    // O fechamento para instalar começou: para o prazo de segurança e silencia erros do encerramento.
    markQuitting() { quitting = true; clearInstallTimer(); },
    // Desarma a instalação automática desta saída. A versão continua "pronta" na tela, mas sair não instala.
    disarmInstall(message) {
      disarmed = true;
      updater.autoInstallOnAppQuit = false;
      if (state.phase === 'ready') set({ message: message ?? state.message });
    },
    getState: () => ({ ...state }),
    action,
    // Primeira verificação logo depois de abrir; depois, a cada 6 horas.
    start() { if (enabled) every(() => { void action('check'); }, CHECK_EVERY_MS); }
  };
}
module.exports = { createUpdates, CHECK_EVERY_MS, INSTALL_GRACE_MS };
