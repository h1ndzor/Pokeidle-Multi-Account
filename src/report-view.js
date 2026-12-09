// Desenha somente texto e elementos locais; o botão nativo aceita clique e Enter.
(() => {
  function createReportView({ document, format, icons, onFocus }) {
    const list = document.querySelector('#report-accounts'), footer = document.querySelector('#report-total');
    const labels = { ok: 'Em caça', waiting: 'Aguardando dados', slow: 'Lenta', problem: 'Problema', busy: 'Ocupada' };
    const el = (tag, text) => {
      const node = document.createElement(tag);
      if (text !== undefined) node.textContent = text;
      return node;
    };
    function render(report) {
      const active = document.activeElement;
      const rows = report.accounts.map(card => {
        const button = el('button');
        button.type = 'button';
        button.id = 'report-account-' + card.id;
        button.onclick = () => onFocus(card.id);
        button.style.setProperty('--account-color', card.color);
        const pulse = el('span');
        pulse.className = 'pulse ' + card.pulse;
        pulse.setAttribute('role', 'img');
        pulse.setAttribute('aria-label', labels[card.pulse]);
        pulse.title = card.problem || labels[card.pulse];
        const name = el('strong', card.name);
        name.title = card.name;
        button.append(pulse, name);
        for (const [label, key] of [['XP/h', 'xpH'], ['Gold/h', 'goldH'], ['Shinies', 'shinies'], ['Drops', 'drops']]) {
          const metric = el('span', label + ' ' + format.compact(card[key]));
          metric.title = format.full(card[key]);
          button.append(metric);
        }
        button.append(el('span', card.memoryMb === null ? 'RAM —' : card.memoryMb + ' MB'));
        return button;
      });
      list.replaceChildren(...(rows.length ? rows : [el('p', 'Nenhuma conta ligada.')]));
      rows.find(row => row.id === active?.id)?.focus();
      footer.textContent = 'RAM do app: ' + (report.totalMb === null ? 'indisponível' : report.totalMb + ' MB');
    }
    return { render };
  }
  const api = { createReportView };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.PokeReport = api;
})();
