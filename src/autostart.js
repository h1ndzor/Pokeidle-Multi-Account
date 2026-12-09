// Registra apenas o aplicativo instalado, usando o executável padrão do Electron.
const flag = '--iniciado-pelo-windows';

function createAutostart({ app, platform, isPackaged, execPath }) {
  const supported = platform === 'win32' && isPackaged === true;
  function apply(enabled) {
    if (supported) app.setLoginItemSettings({ openAtLogin: enabled === true, args: [flag] });
    return { supported, enabled: supported && enabled === true };
  }
  function status() {
    return { supported, enabled: supported && app.getLoginItemSettings({ args: [flag] }).openAtLogin === true };
  }
  function startedByWindows(argv) { return Array.isArray(argv) && argv.includes(flag); }
  return { supported, apply, status, startedByWindows };
}

module.exports = { createAutostart };
