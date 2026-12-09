// Cria ícones locais com DOM seguro; origem: lucide-static 1.89.0 (ISC e MIT).
// Licença completa em assets/licenses/LUCIDE-LICENSE.txt.
(() => {
  const ICONS = {
    grade: [['rect', {'width': '7', 'height': '7', 'x': '3', 'y': '3', 'rx': '1'}], ['rect', {'width': '7', 'height': '7', 'x': '14', 'y': '3', 'rx': '1'}], ['rect', {'width': '7', 'height': '7', 'x': '14', 'y': '14', 'rx': '1'}], ['rect', {'width': '7', 'height': '7', 'x': '3', 'y': '14', 'rx': '1'}]],
    raio: [['path', {'d': 'M15.914 4a1.5 1.5 0 0 0-2.474-1.561l-9 9A1.5 1.5 0 0 0 5.5 14h4.002a.5.5 0 0 1 .471.666L8.086 20a1.5 1.5 0 0 0 2.475 1.56l9-9A1.5 1.5 0 0 0 18.5 10h-3.997a.5.5 0 0 1-.472-.667z'}]],
    ingresso: [['path', {'d': 'M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z'}], ['path', {'d': 'M13 5v2'}], ['path', {'d': 'M13 17v2'}], ['path', {'d': 'M13 11v2'}]],
    diarias: [['path', {'d': 'M13 5h8'}], ['path', {'d': 'M13 12h8'}], ['path', {'d': 'M13 19h8'}], ['path', {'d': 'm3 17 2 2 4-4'}], ['path', {'d': 'm3 7 2 2 4-4'}]],
    video: [['path', {'d': 'm16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5'}], ['rect', {'x': '2', 'y': '6', 'width': '14', 'height': '12', 'rx': '2'}]],
    atualizar: [['circle', {'cx': '12', 'cy': '12', 'r': '10'}], ['path', {'d': 'm16 12-4-4-4 4'}], ['path', {'d': 'M12 16V8'}]],
    engrenagem: [['path', {'d': 'M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915'}], ['circle', {'cx': '12', 'cy': '12', 'r': '3'}]],
    som: [['path', {'d': 'M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z'}], ['path', {'d': 'M16 9a5 5 0 0 1 0 6'}], ['path', {'d': 'M19.364 18.364a9 9 0 0 0 0-12.728'}]],
    mudo: [['path', {'d': 'M11 4.702a.7.7 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.7.7 0 0 0 11 19.298z'}], ['path', {'d': 'm16.5 14.5 5-5'}], ['path', {'d': 'm16.5 9.5 5 5'}]],
    mira: [['circle', {'cx': '12', 'cy': '12', 'r': '10'}], ['line', {'x1': '22', 'x2': '18', 'y1': '12', 'y2': '12'}], ['line', {'x1': '6', 'x2': '2', 'y1': '12', 'y2': '12'}], ['line', {'x1': '12', 'x2': '12', 'y1': '6', 'y2': '2'}], ['line', {'x1': '12', 'x2': '12', 'y1': '22', 'y2': '18'}]],
    recarregar: [['path', {'d': 'M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8'}], ['path', {'d': 'M21 3v5h-5'}]],
    menos: [['path', {'d': 'M5 12h14'}]],
    mais: [['path', {'d': 'M5 12h14'}], ['path', {'d': 'M12 5v14'}]],
    inicio: [['path', {'d': 'M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8'}], ['path', {'d': 'M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'}]],
    sino: [['path', {'d': 'M10.268 21a2 2 0 0 0 3.464 0'}], ['path', {'d': 'M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326'}]],
    alvo: [['circle', {'cx': '12', 'cy': '12', 'r': '10'}], ['circle', {'cx': '12', 'cy': '12', 'r': '6'}], ['circle', {'cx': '12', 'cy': '12', 'r': '2'}]],
    cpu: [['path', {'d': 'M12 20v2'}], ['path', {'d': 'M12 2v2'}], ['path', {'d': 'M17 20v2'}], ['path', {'d': 'M17 2v2'}], ['path', {'d': 'M2 12h2'}], ['path', {'d': 'M2 17h2'}], ['path', {'d': 'M2 7h2'}], ['path', {'d': 'M20 12h2'}], ['path', {'d': 'M20 17h2'}], ['path', {'d': 'M20 7h2'}], ['path', {'d': 'M7 20v2'}], ['path', {'d': 'M7 2v2'}], ['rect', {'x': '4', 'y': '4', 'width': '16', 'height': '16', 'rx': '2'}], ['rect', {'x': '8', 'y': '8', 'width': '8', 'height': '8', 'rx': '1'}]],
    memoria: [['path', {'d': 'M12 12v-2'}], ['path', {'d': 'M12 18v-2'}], ['path', {'d': 'M16 12v-2'}], ['path', {'d': 'M16 18v-2'}], ['path', {'d': 'M2 11h1.5'}], ['path', {'d': 'M20 18v-2'}], ['path', {'d': 'M20.5 11H22'}], ['path', {'d': 'M4 18v-2'}], ['path', {'d': 'M8 12v-2'}], ['path', {'d': 'M8 18v-2'}], ['rect', {'x': '2', 'y': '6', 'width': '20', 'height': '10', 'rx': '2'}]],
    atividade: [['path', {'d': 'M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2'}]],
    relogio: [['circle', {'cx': '12', 'cy': '12', 'r': '10'}], ['path', {'d': 'M12 6v6l4 2'}]],
    tarefas: [['path', {'d': 'M13 5h8'}], ['path', {'d': 'M13 12h8'}], ['path', {'d': 'M13 19h8'}], ['path', {'d': 'm3 17 2 2 4-4'}], ['rect', {'x': '3', 'y': '4', 'width': '6', 'height': '6', 'rx': '1'}]],
    colunas: [['rect', {'width': '18', 'height': '18', 'x': '3', 'y': '3', 'rx': '2'}], ['path', {'d': 'M9 3v18'}], ['path', {'d': 'M15 3v18'}]],
    foco: [['path', {'d': 'M8 3H5a2 2 0 0 0-2 2v3'}], ['path', {'d': 'M21 8V5a2 2 0 0 0-2-2h-3'}], ['path', {'d': 'M3 16v3a2 2 0 0 0 2 2h3'}], ['path', {'d': 'M16 21h3a2 2 0 0 0 2-2v-3'}]],
    bandeja: [['rect', {'width': '18', 'height': '18', 'x': '3', 'y': '3', 'rx': '2'}], ['path', {'d': 'M3 15h18'}]],
    contas: [['path', {'d': 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2'}], ['path', {'d': 'M16 3.128a4 4 0 0 1 0 7.744'}], ['path', {'d': 'M22 21v-2a4 4 0 0 0-3-3.87'}], ['circle', {'cx': '9', 'cy': '7', 'r': '4'}]],
    espadas: [['path', {'d': 'm13 19 6-6'}], ['path', {'d': 'M14.5 17.5 3.586 6.586A2 2 0 0 1 3 5.172V3h2.172a2 2 0 0 1 1.414.586L17.5 14.5'}], ['path', {'d': 'm14.828 6.172 2.586-2.586A2 2 0 0 1 18.828 3H21v2.172a2 2 0 0 1-.586 1.414l-2.586 2.586'}], ['path', {'d': 'm16 16 4 4'}], ['path', {'d': 'm19 21 2-2'}], ['path', {'d': 'm5 14 4 4'}], ['path', {'d': 'm5 21-2-2'}], ['path', {'d': 'M7.5 16.5 4 20'}]],
    castelo: [['path', {'d': 'M10 5V3'}], ['path', {'d': 'M14 5V3'}], ['path', {'d': 'M15 21v-3a3 3 0 0 0-6 0v3'}], ['path', {'d': 'M18 3v8'}], ['path', {'d': 'M18 5H6'}], ['path', {'d': 'M22 11H2'}], ['path', {'d': 'M22 9v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9'}], ['path', {'d': 'M6 3v8'}]],
    tv: [['path', {'d': 'm17 2-5 5-5-5'}], ['rect', {'width': '20', 'height': '15', 'x': '2', 'y': '7', 'rx': '2'}]],
    painel: [['rect', {'width': '7', 'height': '9', 'x': '3', 'y': '3', 'rx': '1'}], ['rect', {'width': '7', 'height': '5', 'x': '14', 'y': '3', 'rx': '1'}], ['rect', {'width': '7', 'height': '9', 'x': '14', 'y': '12', 'rx': '1'}], ['rect', {'width': '7', 'height': '5', 'x': '3', 'y': '16', 'rx': '1'}]],
    fechar: [['path', {'d': 'M18 6 6 18'}], ['path', {'d': 'm6 6 12 12'}]],
    pokebola: [['circle', {'cx': '12', 'cy': '12', 'r': '1'}], ['circle', {'cx': '12', 'cy': '12', 'r': '10'}]],
    chave: [['path', {'d': 'M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z'}], ['circle', {'cx': '16.5', 'cy': '7.5', 'r': '.5'}]],
    escudo: [['path', {'d': 'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z'}], ['path', {'d': 'm9 12 2 2 4-4'}]],
    pasta: [['path', {'d': 'm6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2'}]]
  };
  // Impede alterações externas nos dados confiáveis.
  for (const nodes of Object.values(ICONS)) {
    for (const node of nodes) { Object.freeze(node[1]); Object.freeze(node); }
    Object.freeze(nodes);
  }
  Object.freeze(ICONS);
  const tags = new Set(['path', 'circle', 'rect', 'line', 'polyline', 'ellipse', 'polygon']);
  const attributes = new Set(['d', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'width', 'height', 'points']);
  function createIcon({ document, name, size = 16 }) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    const dimension = Number.isFinite(size) && size > 0 ? size : 16;
    const base = {
      viewBox: '0 0 24 24', width: dimension, height: dimension, fill: 'none',
      stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round',
      'stroke-linejoin': 'round', class: 'icon', 'aria-hidden': 'true'
    };
    for (const [key, value] of Object.entries(base)) svg.setAttribute(key, String(value));
    const nodes = Object.prototype.hasOwnProperty.call(ICONS, name) ? ICONS[name] : [];
    for (const [tag, attrs] of nodes) {
      if (!tags.has(tag)) continue;
      const child = document.createElementNS(ns, tag);
      for (const [key, value] of Object.entries(attrs)) {
        if (attributes.has(key)) child.setAttribute(key, value);
      }
      svg.appendChild(child);
    }
    return svg;
  }
  function setIcon({ document, slot, name, size = 14 }) {
    if (!Object.prototype.hasOwnProperty.call(ICONS, name)) return;
    slot.replaceChildren(createIcon({ document, name, size }));
  }
  function fillIcons({ document, root, size = 14 }) {
    for (const slot of root.querySelectorAll('[data-icon]')) {
      if (!slot.querySelector('.icon')) setIcon({ document, slot, name: slot.getAttribute('data-icon'), size });
    }
  }
  const api = { ICONS, createIcon, fillIcons, setIcon };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.PokeIcons = api;
})();
