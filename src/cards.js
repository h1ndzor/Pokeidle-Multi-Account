// Mostra somente os campos de cardOf; texto nunca é interpretado como HTML.
// Botões nativos oferecem clique, Enter e Espaço sem comandos adicionais.
const root = document.querySelector('#cards');
const number = value => {
  const span = document.createElement('span');
  span.textContent = PokeFormat.compact(value);
  span.setAttribute('title', PokeFormat.full(value));
  return span;
};
window.poke.onState(({ cards }) => {
  root.replaceChildren();
  for (const card of cards) {
    const button = document.createElement('button');
    button.type = 'button';
    const name = document.createElement('h2');
    name.textContent = card.name;
    // SVG usa atributo de apresentação, sem estilo inline ou interpretação de texto.
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '16'); svg.setAttribute('height', '16');
    const dot = document.createElementNS(svg.namespaceURI, 'circle');
    dot.setAttribute('cx', '8'); dot.setAttribute('cy', '8'); dot.setAttribute('r', '6');
    dot.setAttribute('fill', card.color);
    svg.append(dot); name.prepend(svg); button.append(name);
    const lines = card.waiting ? ['Aguardando…'] : [
      [card.placeName || card.place, card.hunt].filter(Boolean).join(' · '),
      ['XP/h: ', number(card.xpH), ' · Gold/h: ', number(card.goldH)],
      `Abates: ${card.kills} · Capturas: ${card.captures}`,
      [`Shinies: ${card.shinies} · Drops: `, number(card.drops)],
      card.vote ? 'Voto disponível' : '', card.problem,
      `Memória: ${card.memoryMb === null ? 'indisponível' : card.memoryMb + ' MB'}`
    ];
    for (const text of lines.filter(Boolean)) {
      const line = document.createElement('p');
      if (Array.isArray(text)) line.append(...text);
      else line.textContent = text;
      button.append(line);
    }
    button.onclick = () => window.poke.command('light-focus', card.id).catch(() => {});
    root.append(button);
  }
});
