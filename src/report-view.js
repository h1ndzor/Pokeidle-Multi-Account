// Desenha somente texto e elementos locais; botões nativos aceitam clique e Enter.
(() => {
  function createReportView({ document, format, miniReport, onFocus, onOpen, onMode }) {
    const list = document.querySelector('#report-accounts'), footer = document.querySelector('#report-total');
    const modeButton = document.querySelector('#report-mode');
    const labels = { ok: 'Em caça', waiting: 'Aguardando dados', slow: 'Lenta', problem: 'Problema', busy: 'Ocupada' };
    const el = (tag, text) => {
      const node = document.createElement(tag);
      if (text !== undefined) node.textContent = text;
      return node;
    };
    let mini = false;
    modeButton.onclick = () => onMode(!mini);
    function pulse(card, number) {
      const node = el('span');
      node.className = 'pulse ' + card.pulse;
      node.setAttribute('role', 'img');
      const state = card.state || labels[card.pulse] || 'Aguardando dados';
      node.setAttribute('aria-label', (number ? 'Conta ' + number + ': ' : '') + state);
      node.title = card.problem || state;
      return node;
    }
    function renderMini(report) {
      const model = miniReport.miniReportOf({ accounts: report.accounts, totalMb: report.totalMb, privacy: report.privateAlerts });
      const active = document.activeElement, band = el('button');
      band.type = 'button'; band.id = 'report-mini-open'; band.className = 'mini-open';
      band.title = 'Abrir ou focar o PokeIdle Multi';
      band.onclick = () => onOpen();
      const accessible = [];
      if (model.private) {
        const xp = el('span', 'XP/h ' + model.totals.xpH), gold = el('span', 'Gold/h ' + model.totals.goldH);
        xp.className = gold.className = 'mini-total';
        band.append(xp, gold);
        accessible.push('Modo privacidade', 'XP por hora ' + model.totals.xpH, 'Gold por hora ' + model.totals.goldH);
      } else if (!model.accounts.length) band.append(el('span', 'Sem contas ligadas'));
      for (const account of model.accounts) {
        const group = el('span'); group.className = 'mini-account';
        const dot = pulse(account, account.number), number = el('strong', account.number);
        const xp = el('span', 'XP ' + account.xpH), gold = el('span', 'G ' + account.goldH);
        xp.title = 'XP/h: ' + account.xpFull; gold.title = 'Gold/h: ' + account.goldFull;
        group.append(dot, number, xp, gold); band.append(group);
        accessible.push('Conta ' + account.number + ': ' + account.state + ', XP por hora ' + account.xpFull + ', Gold por hora ' + account.goldFull);
      }
      const ram = el('span', model.totals.ram); ram.className = 'mini-ram'; band.append(ram);
      accessible.push(model.totals.ram.replace('RAM', 'RAM do app'));
      band.setAttribute('aria-label', 'Abrir PokeIdle Multi. ' + accessible.join('. '));
      list.replaceChildren(band);
      if (active?.id === band.id) band.focus();
      footer.textContent = '';
    }
    function render(report) {
      mini = report.mini === true;
      document.body.className = mini ? 'mini' : '';
      modeButton.textContent = mini ? '▤' : 'Modo mini';
      modeButton.setAttribute('aria-label', mini ? 'Relatório normal' : 'Relatório mini');
      modeButton.title = mini ? 'Voltar ao relatório normal' : 'Reduzir o relatório a uma faixa';
      if (mini) { renderMini(report); return; }
      const active = document.activeElement;
      const rows = report.accounts.map(card => {
        const button = el('button');
        button.type = 'button';
        button.id = 'report-account-' + card.id;
        button.className = 'account-row';
        button.onclick = () => onFocus(card.id);
        const dot = pulse(card);
        const name = el('strong', String(card.id + 1).padStart(2, '0') + ' · ' + card.name);
        name.title = card.name;
        button.append(dot, name);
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
