// Organiza os avisos em memória e desenha o histórico usando somente texto seguro.
(() => {
  const FILTERS = {
    todos: { label: 'Tudo', types: null },
    jogo: { label: 'Jogo', types: ['shiny', 'p5', 'drop', 'sniper'] },
    contas: { label: 'Contas', types: ['quedas', 'lenta', 'memoria'] },
    lembretes: { label: 'Lembretes', types: ['reminders'] },
    lives: { label: 'Lives e Kick', types: ['lives', 'kick'] }
  };
  const ICON_OF = { shiny: 'pokebola', p5: 'pokebola', drop: 'pokebola', sniper: 'mira', quedas: 'sino', lenta: 'atividade', memoria: 'memoria', reminders: 'relogio', lives: 'video', kick: 'video' };
  const merge = (recent = [], recentKick = []) => [...recent, ...recentKick]
    .filter(item => item && Number.isFinite(item.at) && typeof item.text === 'string')
    .sort((a, b) => b.at - a.at).slice(0, 150);
  const filterItems = (items, filterId) => {
    const types = Object.hasOwn(FILTERS, filterId) ? FILTERS[filterId].types : null;
    return types ? items.filter(item => types.includes(item.type)) : items;
  };
  const counts = items => Object.fromEntries(Object.keys(FILTERS).map(id => [id, filterItems(items, id).length]));
  const newCount = (items, lastSeenAt) => items.filter(item => item.at > lastSeenAt).length;
  function groupByDay(items, { now = Date.now(), timeZone } = {}) {
    const date = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
    const keyOf = at => {
      const parts = Object.fromEntries(date.formatToParts(at).map(part => [part.type, part.value]));
      return `${parts.year}-${parts.month}-${parts.day}`;
    };
    const today = keyOf(now);
    const yesterday = new Date(Date.parse(today + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10);
    const groups = new Map();
    for (const item of items) {
      const key = keyOf(item.at);
      if (!groups.has(key)) groups.set(key, { key, label: key === today ? 'Hoje' : key === yesterday ? 'Ontem' : `${key.slice(8, 10)}/${key.slice(5, 7)}`, items: [] });
      groups.get(key).items.push(item);
    }
    return [...groups.values()];
  }
  function createActivityView({ document, icons }) {
    const element = (tag, className, text) => {
      const el = document.createElement(tag); el.className = className;
      if (text !== undefined) el.textContent = text;
      return el;
    };
    function render({ root, items, names = [], colors = [], filter = 'todos', now }) {
      const nodes = [];
      for (const group of groupByDay(filterItems(items, filter), { now })) {
        nodes.push(element('h3', 'activity-day', group.label));
        const list = element('ul', 'activity-items');
        for (const item of group.items) {
          const row = element('li', 'activity-item');
          const time = element('time', 'activity-time', new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(item.at));
          const marker = element('span', 'activity-marker');
          const dot = element('span', 'activity-dot');
          const color = item.account == null ? null : colors[item.account];
          if (typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color)) dot.style.setProperty('--account-color', color);
          marker.append(dot, icons.createIcon({ document, name: Object.hasOwn(ICON_OF, item.type) ? ICON_OF[item.type] : 'sino' }));
          const content = element('span', 'activity-text');
          content.append(element('strong', 'activity-account', item.account == null ? 'Todas' : names[item.account] ?? `Conta ${item.account + 1}`), element('span', 'activity-message', item.text));
          row.append(time, marker, content); list.append(row);
        }
        nodes.push(list);
      }
      if (!nodes.length) nodes.push(element('p', 'activity-empty', 'Nenhum aviso ainda. Quando algo acontecer nas contas, aparece aqui.'));
      root.replaceChildren(...nodes);
    }
    return { render };
  }
  const api = { FILTERS, ICON_OF, merge, filterItems, counts, groupByDay, newCount, createActivityView };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.PokeActivity = api;
})();
