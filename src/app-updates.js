// Atualizações do aplicativo, sem assistente de instalação.
//
// - A versão nova é baixada sozinha em segundo plano (só as partes que mudaram, quando o blockmap permite).
// - Pronta, ela instala em silêncio quando a pessoa fechar o app: na próxima abertura já é a versão nova.
// - "Reiniciar agora" fecha, instala em silêncio e reabre o app sozinho.
// - Como o app fica aberto por dias, procura versão nova a cada 6 horas.
// Controlador independente da interface, para testar sem instalar nada de verdade.
const CHECK_EVERY_MS = 6 * 3600000;

// onError(erro) recebe cada falha do atualizador, para o registro de erros.
function createUpdates({ updater, enabled, version, disabledReason, notify, prepareInstall, announce = () => {}, onError = () => {},
  every = (fn, ms) => { const t = setInterval(fn, ms); t.unref?.(); return t; } }) {
  let state = { phase: enabled ? 'idle' : 'disabled', version, nextVersion: '', percent: 0,
    message: enabled ? 'Pronto para verificar atualizações.' : disabledReason };
  let announced = '';
  const set = values => { state = { ...state, ...values }; notify(); };
  const fail = () => set({ phase: 'error', message: 'Não foi possível atualizar. Confira a conexão e tente verificar novamente.' });
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.allowPrerelease = false;
  updater.allowDowngrade = false;
  updater.on('checking-for-update', () => { if (state.phase !== 'ready') set({ phase: 'checking', message: 'Verificando novas versões…' }); });
  updater.on('update-available', info => set({ phase: 'downloading', nextVersion: info.version, percent: 0, message: `Baixando a versão ${info.version} em segundo plano…` }));
  updater.on('update-not-available', () => { if (state.phase !== 'ready') set({ phase: 'current', nextVersion: '', message: 'Você está na versão mais recente.' }); });
  updater.on('download-progress', info => set({ phase: 'downloading', percent: Math.max(0, Math.min(100, Math.round(info.percent || 0))),
    message: `Baixando a versão ${state.nextVersion || 'nova'} em segundo plano…` }));
  updater.on('update-downloaded', info => {
    set({ phase: 'ready', nextVersion: info.version, percent: 100, message: `Versão ${info.version} pronta: instala sozinha quando você fechar o app, sem janela de instalação.` });
    if (announced !== info.version) { announced = info.version; announce(info.version); }
  });
  updater.on('error', error => { onError(error); if (state.phase !== 'ready' && state.phase !== 'installing') fail(); });

  async function action(name) {
    if (!enabled) return;
    try {
      // Um download que falhou é retomado por "Verificar" (a versão nova é encontrada e baixada de novo).
      if (name === 'check' && ['idle', 'current', 'error'].includes(state.phase)) {
        set({ phase: 'checking', percent: 0, message: 'Verificando novas versões…' });
        await updater.checkForUpdates();
      } else if (name === 'install' && state.phase === 'ready') {
        set({ phase: 'installing', message: 'Reiniciando para instalar…' });
        await prepareInstall();
        updater.quitAndInstall(true, true); // silenciosa, e o app abre de novo sozinho
      }
    } catch (error) { onError(error); fail(); }
  }

  return {
    getState: () => ({ ...state }),
    action,
    // Primeira verificação logo depois de abrir; depois, a cada 6 horas.
    start() { if (enabled) every(() => { void action('check'); }, CHECK_EVERY_MS); }
  };
}
module.exports = { createUpdates, CHECK_EVERY_MS };
