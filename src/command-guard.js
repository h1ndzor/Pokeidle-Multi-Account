// As views auxiliares só podem executar estas ações, com estes valores.
const sections = ['summary', 'activity', 'objectives', 'twitch', 'kick', 'lives', 'dailies', 'settings'];
// Registro de erros: só a interface principal lê, limpa e abre a pasta, e sempre sem valor.
const LOG_COMMANDS = ['log-read', 'log-clear', 'log-open-folder'];
function allowed(origin, command, value) {
  if (origin === 'recovery') return value === undefined && ['recovery-refresh', 'recovery-browser'].includes(command);
  if (origin === 'focus-column') return command === 'focus-collapse' ? typeof value === 'boolean' : command === 'focus-switch' && Number.isInteger(value) && value >= 0 && value < 4;
  if (origin === 'ui' && ['command-overlay','focus-collapse','rail-collapse'].includes(command)) return typeof value === 'boolean';
  if (origin === 'ui' && command === 'report-focus') return Number.isInteger(value) && value >= 0 && value < 4;
  if (origin === 'ui' && typeof command === 'string' && command.startsWith('set-')) return require('./appearance').validAppearance(command.slice(4), value);
  if (origin === 'ui' && LOG_COMMANDS.includes(command)) return value === undefined;
  if (origin === 'ui') return command === 'account-menu' ? value === null || (Number.isInteger(value) && value >= 0 && value < 4) : command === 'refresh-active' && typeof value === 'boolean';
  if (origin === 'status') return command === 'report-toggle' && value === undefined;
  if (origin !== 'rail') return false;
  if (command === 'report-toggle') return value === undefined;
  if (command === 'report-focus') return Number.isInteger(value) && value >= 0 && value < 4;
  if (command === 'open-section') return sections.includes(value);
  if (command === 'rail-collapse') return typeof value === 'boolean';
  return command === 'close-panels' && value === undefined;
}
module.exports = { allowed, LOG_COMMANDS };
