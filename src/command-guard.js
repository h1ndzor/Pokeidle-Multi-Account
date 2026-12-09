// As views auxiliares só podem executar estas ações, com estes valores.
const sections = ['summary', 'activity', 'objectives', 'twitch', 'kick', 'lives', 'settings'];
function allowed(origin, command, value) {
  if (origin === 'status') return command === 'report-toggle' && value === undefined;
  if (origin !== 'rail') return false;
  if (command === 'open-section') return sections.includes(value);
  if (command === 'rail-collapse') return typeof value === 'boolean';
  return command === 'close-panels' && value === undefined;
}
module.exports = { allowed };
