const history = require('./history');
const { allowed } = require('./command-guard');

// O diálogo pode atravessar um bloqueio ou uma mudança de privacidade.
async function historyCommand(command, value, { ensureActive, options, snapshot, choose, write }) {
  ensureActive();
  if (!allowed('ui', command, value)) throw Error('Comando inválido');
  const initial = options();
  if (command === 'history-read') return history.build(snapshot(), initial);
  if (command !== 'history-export') throw Error('Comando inválido');
  const choice = await choose({ title: 'Exportar histórico', defaultPath: history.fileName(),
    filters: [{ name: 'CSV', extensions: ['csv'] }] });
  ensureActive();
  if (choice.canceled || !choice.filePath) return false;
  if (!/\.csv$/i.test(choice.filePath)) throw Error('Extensão inválida');
  const current = options();
  write(choice.filePath, history.csv(snapshot(), { ...current, privacy: initial.privacy || current.privacy }));
  return true;
}
module.exports = historyCommand;
