// Cada seção tem uma página dona. Contas é a única página com jogos.
(() => {
  const groups = {
    contas: [], painel: ['summary-panel'], objetivos: ['objectives-panel'], atividade: ['activity-panel'],
    farming: ['twitch-panel', 'kick-panel', 'lives-panel'],
    automacao: ['dailies-panel', 'torre-panel', 'passe-panel', 'sniper-panel', 'hunt-panel'],
    ajustes: ['appearance-panel', 'identity-panel', 'account-panel', 'health-panel', 'performance', 'app-updates', 'about-panel']
  };
  const labels = { contas: 'Contas', painel: 'Painel', objetivos: 'Objetivos', atividade: 'Atividade', farming: 'Farming', automacao: 'Automação', ajustes: 'Ajustes' };
  const rail = { contas: 'accounts', painel: 'summary', objetivos: 'objectives', atividade: 'activity', farming: 'twitch', automacao: 'dailies', ajustes: 'settings' };
  const pageOf = panel => Object.keys(groups).find(page => groups[page].includes(panel));
  const panelOf = section => section === 'settings' ? groups.ajustes[0] : section + '-panel';
  const api = { groups, labels, rail, pageOf, panelOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.PokePages = api;
})();
