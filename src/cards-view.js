// Monta cartões seguros com texto puro e dependências injetadas no Node e na página.
(() => {
  function createCardView({ document, format, onFocus }) {
    const root = document.querySelector('#cards');
    const el = (tag, className, text) => {
      const node = document.createElement(tag);
      node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    };
    const ring = (className, pct) => {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', className);
      svg.setAttribute('viewBox', '0 0 40 40');
      svg.setAttribute('aria-hidden', 'true');
      for (const part of ['ring-track', 'ring-value']) {
        const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        for (const [key, value] of Object.entries({ cx: 20, cy: 20, r: 16, fill: 'none', 'stroke-width': 3, pathLength: 100, class: part })) circle.setAttribute(key, String(value));
        if (pct !== undefined && part === 'ring-value') circle.setAttribute('stroke-dasharray', `${pct ?? 0} 100`);
        svg.append(circle);
      }
      return svg;
    };
    const metric = (label, value, className) => {
      const box = el('span', className);
      const number = el('strong', 'number', format.compact(value));
      number.setAttribute('title', format.full(value));
      box.append(el('span', 'metric-label', label), number);
      return box;
    };
    function render(cards) {
      root.replaceChildren();
      for (const card of cards) {
        const button = el('button', `card pulse-${card.pulse}`);
        button.type = 'button';
        button.style.setProperty('--account-color', card.color);
        button.onclick = () => onFocus(card.id);
        const header = el('span', 'card-header');
        header.append(el('span', 'card-name', card.name));
        if (card.pulse === 'waiting') {
          button.append(header, el('span', 'waiting-text', 'Aguardando dados…'));
        } else {
          header.append(ring('pulse-ring'), el('span', 'chip place', [card.placeName || card.place, card.hunt].filter(Boolean).join(' · ')));
          const heroes = el('span', 'heroes');
          heroes.append(metric('XP/h', card.xpH, 'hero'), metric('Gold/h', card.goldH, 'hero'));
          const chips = el('span', 'chips');
          for (const [label, key] of [['Abates', 'kills'], ['Capturas', 'captures'], ['Shinies', 'shinies'], ['Drops', 'drops']]) chips.append(metric(label, card[key], 'chip'));
          const footer = el('span', 'card-footer');
          footer.append(ring('memory-ring', card.memoryPct), el('span', 'memory-text', card.memoryPct === null || card.memoryMb === null ? 'indisponível' : `${card.memoryMb} MB`));
          if (card.vote) footer.append(el('span', 'vote', 'Voto disponível'));
          button.append(header, heroes, chips, footer);
          if (card.problem) button.append(el('span', 'problem', card.problem));
          button.append(el('span', 'focus-hint', 'Clique para trazer o jogo'));
        }
        root.append(button);
      }
    }
    return { render };
  }
  const api = { createCardView };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.PokeCards = api;
})();
