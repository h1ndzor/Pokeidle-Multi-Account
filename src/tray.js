// Esconde a janela sem parar as contas, mas deixa o encerramento real passar.
function createTrayControl({ enabled, createTray, showWindow, hideWindow, quitApp }) {
  let tray = null, quitting = false;
  function markQuitting() { quitting = true; }
  function quit() { markQuitting(); quitApp(); }
  function destroy() { tray?.destroy(); tray = null; }
  function ensureTray() { tray ??= createTray({ onOpen: showWindow, onQuit: quit }); }
  function sync() { if (enabled()) ensureTray(); else destroy(); }
  function onWindowClose(event) {
    if (quitting || !enabled()) return 'close';
    event.preventDefault();
    ensureTray();
    hideWindow();
    return 'hidden';
  }
  return { onWindowClose, quit, markQuitting, sync, destroy };
}

module.exports = { createTrayControl };
