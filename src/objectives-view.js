// Desenha objetivos e reinícios com texto seguro e sem alterar estilos inline.
(() => {
  function countdown(ms) {
    if (ms <= 0) return 'agora';
    if (ms < 60000) return 'menos de 1 min';
    const minutes = Math.floor(ms / 60000);
    if (minutes < 60) return `${minutes} min`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} h ${String(minutes % 60).padStart(2, '0')} min`;
    return `${Math.floor(hours / 24)} d ${hours % 24} h`;
  }
  function createObjectivesView({ document, icons, onToggle, onRemove, onAdd }) {
    const el = (tag, className, text) => {
      const node = document.createElement(tag); node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    };
    const icon = name => icons.createIcon({ document, name });
    function render({ root, view, period, now }) {
      const progress = el('progress', 'objectives-progress', `${view.done}/${view.total}`);
      progress.setAttribute('value', String(view.done));
      progress.setAttribute('max', String(Math.max(1, view.total)));
      progress.setAttribute('aria-label', `${view.done}/${view.total}`);
      const list = el('ul', 'objectives-items');
      const ownList = el('ul', 'objectives-items');
      for (const item of view.items) {
        const row = el('li', `objectives-item${(item.own ? item.done : item.complete) ? ' complete' : ''}`);
        if (item.own) {
          const label = el('label', 'objectives-label');
          const checkbox = el('input', ''); checkbox.type = 'checkbox'; checkbox.checked = item.done;
          checkbox.onchange = () => onToggle(item.id, checkbox.checked);
          label.append(checkbox, el('span', '', item.text));
          const remove = el('button', 'objectives-remove'); remove.type = 'button';
          remove.setAttribute('aria-label', `Remover objetivo: ${item.text}`);
          remove.append(icon('fechar')); remove.onclick = () => onRemove(item.id);
          row.append(label, remove);
        } else {
          row.append(icon('tarefas'), el('span', '', item.text), el('span', 'objectives-count', `${item.done}/${item.total}`));
        }
        (item.own ? ownList : list).append(row);
      }
      if (!view.items.some(item => !item.own)) list.append(el('li', 'objectives-empty', 'Nenhum objetivo automático neste período.'));
      if (!view.items.some(item => item.own)) ownList.append(el('li', 'objectives-empty', 'Nenhum objetivo ainda. Adicione o primeiro abaixo.'));
      const form = el('form', 'objectives-form');
      const input = el('input', ''); input.type = 'text'; input.placeholder = 'Escreva uma tarefa…'; input.setAttribute('maxlength', '80'); input.setAttribute('aria-label', 'Novo objetivo');
      const add = el('button', ''); add.type = 'submit'; add.append(icon('mais'), el('span', '', 'Adicionar'));
      form.onsubmit = event => {
        event.preventDefault();
        const text = input.value.trim();
        if (!text) return;
        onAdd(text, period); input.value = '';
      };
      form.append(input, add);
      root.replaceChildren(el('strong', 'objectives-count', view.done + '/' + view.total + ' concluídos'), progress, el('h3', '', 'Objetivos do jogo'), list, el('h3', '', 'Minhas tarefas'), ownList, form);
    }
    function renderResets({ root, resets, now }) {
      const list = el('ul', 'objectives-resets');
      const formatter = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' });
      for (const reset of resets) {
        const row = el('li', '');
        row.append(el('span', '', reset.id === 'passe' ? 'Diárias e Passe de Batalha' : reset.label), el('span', 'objectives-count', countdown(reset.at - now)), el('time', 'objectives-count', formatter.format(reset.at)));
        if (reset.id === 'semana') row.append(el('small', '', '(horário da virada semanal a confirmar no jogo)'));
        list.append(row);
      }
      root.replaceChildren(el('h3', '', 'Próximos reinícios · Brasília'), list);
    }
    return { render, renderResets };
  }
  const api = { countdown, createObjectivesView };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.PokeObjectives = api;
})();
