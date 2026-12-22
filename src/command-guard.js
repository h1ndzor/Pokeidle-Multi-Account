// As views auxiliares só podem executar estas ações, com estes valores.
const sections = ['summary', 'activity', 'objectives', 'twitch', 'kick', 'lives', 'dailies', 'settings'];
// Registro de erros: só a interface principal lê, limpa e abre a pasta, e sempre sem valor.
const LOG_COMMANDS = ['log-read', 'log-clear', 'log-open-folder'];
// Backup das configurações: só a interface principal exporta, confere, aplica e reinicia, e sempre sem valor (o caminho e o
// conteúdo do arquivo ficam nos diálogos e na memória do processo principal, nunca vindos da tela).
const BACKUP_COMMANDS = ['backup-export', 'backup-preview', 'backup-apply', 'backup-restart'];
// Relatório de problema: só a interface principal copia o diagnóstico, e sempre sem valor (o texto nasce no processo principal e vai direto
// para a área de transferência).
const PROBLEM_COMMANDS = ['problem-report-copy'];
// "Não incomodar" e modo privacidade dos avisos: só a interface principal, e só com os valores que quiet-hours.js aceita.
const QUIET_COMMANDS = ['quiet-options'];
function allowed(origin, command, value, locked = false) {
  if (locked) return origin === 'lock' && (command === 'state' && value === undefined ||
    command === 'password-unlock' && typeof value === 'string' && value.length <= 256);
  if (typeof command === 'string' && command.startsWith('mobile-')) {
    return origin === 'ui' && require('./mobile-policy').validCommand(command, value);
  }
  if (typeof command === 'string' && command.startsWith('lives-app-')) {
    return origin === 'ui' && require('./lives-policy').validCommand(command, value);
  }
  if (command === 'setup-open' || command === 'setup-finish') return origin === 'ui' && value === undefined;
  if (command === 'estrito-sites' || command === 'hidden-economy') return origin === 'ui' && typeof value === 'boolean';
  if (command === 'shortcut-capture') return origin === 'ui' && typeof value === 'boolean';
  if (command === 'shortcuts-save') return origin === 'ui' && require('./shortcuts').valid(value);
  if (command === 'update-channel') return origin === 'ui' && require('./update-channel').valid(value);
  if (command === 'alert-rules') return origin === 'ui' && require('./alert-rules').valid(value);
  if(command==='period-options') return origin==='ui' && require('./period-summary').validPref(value);
  if(command==='period-test') return origin==='ui' && value===undefined;
  if (command === 'history-read' || command === 'history-export') return origin === 'ui' && value === undefined;
  if (command === 'rare-reset' || command === 'password-now') return origin === 'ui' && value === undefined;
  if (command === 'password-save' || command === 'password-remove') {
    if (origin !== 'ui' || !value || typeof value !== 'object' || Array.isArray(value)) return false;
    const keys = command === 'password-save' ? ['current','password','confirmation','minutes'] : ['current'];
    return Object.keys(value).length === keys.length && keys.every(k => k === 'minutes'
      ? [0,5,15,30,60].includes(value[k]) : typeof value[k] === 'string' && value[k].length <= 256);
  }
  if (command === 'schedule-save') return origin === 'ui' && value && Object.keys(value).length === 2 &&
    Number.isInteger(value.id) && value.id >= 0 && value.id < 4 && require('./schedule').valid(value.pref);
  if (command === 'release-notes-dismiss') return origin === 'ui' && value === undefined;
  if (command === 'profile-apply') return origin === 'ui' && require('./performance-profiles').valid(value);
  if (command === 'profile-undo') return origin === 'ui' && value === undefined;
  if (command === 'auto-hunt-v2-config') return origin === 'ui' && require('./hunt-v2').comando(value);
  if (command === 'auto-hunt') return origin === 'ui' && !!value && typeof value === 'object' &&
    !Array.isArray(value) && Object.keys(value).length === 2 && Object.hasOwn(value, 'id') && Object.hasOwn(value, 'enabled') &&
    Number.isInteger(value.id) && value.id >= 0 && value.id < 4 && typeof value.enabled === 'boolean';
  if (command === 'torre-escolha') return origin === 'ui' && Number.isInteger(value?.id) && value.id >= 0 && value.id < 4 && typeof value.enabled === 'boolean';
  if (origin === 'recovery') return value === undefined && ['recovery-refresh', 'recovery-browser'].includes(command);
  if (origin === 'focus-column') return command === 'focus-collapse' ? typeof value === 'boolean' : command === 'focus-switch' && Number.isInteger(value) && value >= 0 && value < 4;
  if (origin === 'ui' && ['command-overlay','focus-collapse','rail-collapse'].includes(command)) return typeof value === 'boolean';
  if (origin === 'ui' && command === 'report-focus') return Number.isInteger(value) && value >= 0 && value < 4;
  if (origin === 'ui' && command === 'report-mini') return typeof value === 'boolean';
  if (origin === 'ui' && typeof command === 'string' && command.startsWith('set-')) return require('./appearance').validAppearance(command.slice(4), value);
  if (origin === 'ui' && LOG_COMMANDS.includes(command)) return value === undefined;
  if (origin === 'ui' && BACKUP_COMMANDS.includes(command)) return value === undefined;
  if (origin === 'ui' && PROBLEM_COMMANDS.includes(command)) return value === undefined;
  if (origin === 'ui' && QUIET_COMMANDS.includes(command)) return require('./quiet-hours').validOptions(value);
  if (origin === 'ui') return command === 'account-menu' ? value === null || (Number.isInteger(value) && value >= 0 && value < 4) : command === 'refresh-active' && typeof value === 'boolean';
  if (origin === 'status') return command === 'report-toggle' && value === undefined;
  if (origin !== 'rail') return false;
  if (command === 'report-toggle') return value === undefined;
  if (command === 'report-focus') return Number.isInteger(value) && value >= 0 && value < 4;
  if (command === 'open-section') return sections.includes(value);
  if (command === 'rail-collapse') return typeof value === 'boolean';
  return command === 'close-panels' && value === undefined;
}
module.exports = { allowed, LOG_COMMANDS, BACKUP_COMMANDS, PROBLEM_COMMANDS, QUIET_COMMANDS };
