// Cada seção tem uma página dona. Contas é a única página com jogos.
(() => {
  const ocultas = Array.isArray(globalThis.__pokeSecoesOcultas) ? globalThis.__pokeSecoesOcultas : [];
  const groups = {
    contas: [], painel: ['summary-panel'], objetivos: ['objectives-panel'], atividade: ['activity-panel'],
    farming: ['twitch-panel', 'lives-app-panel', 'kick-panel', 'lives-panel'],
    diarias: ['dailies-panel'],
    ajustes: ['appearance-panel', 'identity-panel', 'account-panel', 'health-panel', 'performance', 'links-panel', 'app-updates', 'about-panel', 'log-panel', 'backup-panel', 'password-panel', 'mobile-panel']
  };
  for (const page of Object.keys(groups)) groups[page] = groups[page].filter(id => !ocultas.includes(id));
  const labels = { contas: 'Contas', painel: 'Painel', objetivos: 'Objetivos', atividade: 'Atividade', farming: 'Farming', diarias: 'Diárias', ajustes: 'Ajustes' };
  const rail = { contas: 'accounts', painel: 'summary', objetivos: 'objectives', atividade: 'activity', farming: 'twitch', diarias: 'dailies', ajustes: 'settings' };
  const pageOf = panel => Object.keys(groups).find(page => groups[page].includes(panel));
  const panelOf = section => section === 'settings' ? groups.ajustes[0] : section + '-panel';
  const fold = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  function searchSettings(query, describe) {
    const needle = fold(query);
    if (!needle) return [];
    return groups.ajustes.flatMap(id => describe(id).filter(row => fold(row.label).includes(needle)).map(row => ({ ...row, id })));
  }
  const api = { searchSettings, groups, labels, rail, pageOf, panelOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.PokePages = api;
})();
