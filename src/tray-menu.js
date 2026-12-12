const { pulseLabel } = require('./problem-report');
const action = (id, label) => ({ id, label });

function trayMenu({ locked, accounts = [], count = 0, visible }) {
  const quit = action('quit', 'Sair');
  if (locked) return [action('unlock', 'Desbloquear'), quit];
  const rows = accounts.slice(0, Math.min(4, count)).map((a, i) => ({
    label: 'Conta ' + (i + 1) + ': ' + (a.hibernated ? 'hibernada (agenda)' : pulseLabel(a)),
    enabled: false
  }));
  return [...rows, { type: 'separator' }, visible ? action('hide', 'Ocultar janela') : action('show', 'Mostrar janela'),
    action('ultra', 'ULTRA'), action('passe', 'Abrir Passe'), action('copy', 'Copiar relatório de problema'), quit];
}
module.exports = { trayMenu };
