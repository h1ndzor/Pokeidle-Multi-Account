// Apresentação pura das superfícies locais, com dados filtrados pelo processo principal.
(() => {
  function railItems(s) {
    const collapsed = s.compact || s.collapsed;
    const accounts = s.accounts ?? [];
    return [
      ['summary', 'Painel', 'painel'], ['accounts', 'Contas', 'contas', accounts.some(a => a.pulse === 'problem') ? '!' : ''],
      ...(!collapsed ? accounts.map(a => ['account-' + a.id, String(a.id + 1).padStart(2, '0') + ' · ' + a.name,
        null, a.xpText && a.xpText !== '—' ? a.xpText + '/h' : '—', a.pulse]) : []),
      ['objectives', 'Objetivos', 'alvo', s.objectives], ['activity', 'Atividade', 'atividade', s.activity],
      ['twitch', 'Farming', 'video'], ['dailies', 'Diárias', 'tarefas'],
      ['settings', 'Ajustes', 'engrenagem'], ['report', 'Relatório', 'painel'],
      ['collapse', collapsed ? 'Expandir trilho' : 'Recolher trilho', collapsed ? 'mais' : 'menos']
    ].map(([id, label, icon, badge, pulse]) => ({ id, label, icon, pulse, badge: badge || '', active: s.active === id }));
  }
  function statusLabels({ count, total, version }, format) {
    return { count: count === 1 ? '1 conta aberta' : format.full(count) + ' contas abertas',
      cpu: 'CPU ' + (total ? format.full(Math.round(total.cpu * 10) / 10) + '%' : '—'),
      memory: 'RAM ' + (Number.isFinite(total?.memory) ? format.full(Math.round(total.memory)) + ' MB' : '—'), version: 'v' + version };
  }
  const api = { railItems, statusLabels };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.PokeChrome = api;
})();
