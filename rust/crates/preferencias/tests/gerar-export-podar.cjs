// Diferença deliberada do Rust em relação ao app atual: a exportação fecha também os objetos
// aninhados na lista de campos permitidos do formato (o app atual ainda leva, por exemplo,
// um `notify.token`) e deixa de fora a chave com valor que a leitura estrita recusaria (o app atual exporta
// um arquivo que ele mesmo não importa). Replica a poda do `limpar` e o filtro do `export_of` do crate `preferencias`.
const { validatePreferences } = require('../../../../src/backup');
const CAMPOS = {
  appearance: ['palette', 'density', 'text', 'motion'],
  rail: ['collapsed'], focusColumn: ['collapsed'],
  notify: ['quedas', 'lenta', 'shiny', 'p5', 'drop', 'sniper', 'reminders', 'lives', 'liveEnded', 'estoque', 'kick', 'objetivos'],
  memory: ['enabled', 'limitMb', 'hours'],
  objectives: ['tasks'], 'objectives.tasks': ['id', 'text', 'period', 'doneAt'],
  torreAuto: ['enabled', 'alvo', 'done', 'hour', 'remind', 'remindHour'],
  torreSwap: ['enabled'],
  schedules: ['enabled', 'ranges'], 'schedules.ranges': ['days', 'start', 'end'],
  periodSummary: ['daily', 'weekly', 'hour'],
  alertRules: ['enabled', 'type', 'account', 'limit', 'minutes'],
  shortcuts: ['palette', 'grid', 'columns', 'focus', 'collapse', 'painel', 'contas', 'atividade', 'ajustes', 'ultra', 'global', 'enabled'],
  accountAlerts: ['windows', 'remote'],
  quietHours: ['enabled', 'start', 'end'],
};
const podar = (valor, caminho) => {
  if (Array.isArray(valor)) return valor.map(item => podar(item, caminho));
  if (valor && typeof valor === 'object') {
    if (caminho === 'kick') return valor; // o `kick` já tem regra própria na exportação
    const campos = CAMPOS[caminho] || [];
    const saida = {};
    for (const chave of Object.keys(valor)) if (campos.includes(chave)) saida[chave] = podar(valor[chave], caminho + '.' + chave);
    return saida;
  }
  return valor;
};
const podarPreferencias = prefs => {
  const saida = {};
  for (const chave of Object.keys(prefs)) {
    const valor = prefs[chave];
    const podado = chave === 'kick' || !valor || typeof valor !== 'object' ? valor : podar(valor, chave);
    if (validatePreferences({ [chave]: podado }) === '') saida[chave] = podado;
  }
  return saida;
};
module.exports = { podarPreferencias };
