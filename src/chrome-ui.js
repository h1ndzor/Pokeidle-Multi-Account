// Apresentação pura das superfícies locais; não recebe nomes, mensagens nem URLs das contas.
(() => {
  function railItems(s) {
    const collapsed = s.compact || s.collapsed;
    return [
      ['accounts', 'Contas', 'contas'], ['summary', 'Início', 'atividade'],
      ['activity', 'Atividade', 'relogio', s.activity], ['objectives', 'Objetivos', 'alvo', s.objectives],
      ['twitch', 'Twitch', 'video'], ['kick', 'Kick', 'tv'],
      ...(s.lives ? [['lives', 'Lives e links', 'video']] : []),
      ['settings', 'Configurações', 'engrenagem'],
      ...(s.ready ? [['update', 'Atualizar', 'atualizar']] : []),
      ['collapse', collapsed ? 'Expandir trilho' : 'Recolher trilho', collapsed ? 'mais' : 'menos']
    ].map(([id, label, icon, badge]) => ({ id, label, icon, badge: badge || '', active: s.active === id }));
  }
  function statusLabels({ count, total, version }, format) {
    return { count: count === 1 ? '1 conta aberta' : format.full(count) + ' contas abertas',
      cpu: 'CPU ' + (total ? format.full(Math.round(total.cpu * 10) / 10) + '%' : '—'),
      memory: 'Memória ' + (total ? format.full(Math.round(total.memory)) + ' MB' : '—'), version: 'v' + version };
  }
  const api = { railItems, statusLabels };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.PokeChrome = api;
})();
