window.createSetup = command => {
  const el = id => document.getElementById('setup-' + id);
  const dialog = document.getElementById('setup');
  const body = el('body'), next = el('next'), back = el('back'), skip = el('skip');
  const titles = ['Quantas contas quer usar?', 'Dê um nome a cada conta', 'Avisos e desempenho', 'Confira suas escolhas'];
  const hints = {
    Equilibrado: 'Boa opção para começar. Recarrega contas se usarem muita memória.',
    Economia: 'Reduz o trabalho do computador nas contas em segundo plano.',
    Máximo: 'Mantém as contas em ritmo normal, sem recarga por uso de memória.',
    Noite: 'Economiza recursos e impede que o computador entre em suspensão.',
    Jogando: 'Alivia as outras contas enquanto você joga, sem recarga por uso de memória.'
  };
  let state, data, step, busy = false;
  function add(tag, text, field) {
    const node = document.createElement(tag);
    node.textContent = text;
    if (field) node.append(field);
    body.append(node);
    return node;
  }
  function select(label, options, value, change) {
    const field = document.createElement('select');
    for (const [id, text] of options) field.add(new Option(text, id));
    field.value = value;
    field.onchange = () => change(field.value);
    add('label', label, field);
  }
  function draw() {
    const ids = data.order.slice(0, data.count);
    body.replaceChildren();
    el('error').textContent = '';
    el('progress').textContent = 'PokeIdle Multi  ·  Passo ' + (step+1) + ' de 4';
    el('title').textContent = titles[step];
    back.hidden = step === 0;
    next.textContent = step === 3 ? 'Concluir' : 'Continuar';
    if (step === 0) {
      select('Contas ligadas', [1,2,3,4].map(n => [n,n]), data.count, n => { data.count = Number(n); });
      add('p','Você pode mudar isso depois em Ajustes → Contas. Se pular, mantém as opções atuais.');
    } else if (step === 1) {
      for (const id of ids) {
        const input = document.createElement('input');
        input.type = 'text'; input.maxLength = 24; input.autocomplete = 'off';
        input.value = data.names[id];
        input.oninput = () => { data.names[id] = input.value; el('error').textContent = ''; };
        add('label','Conta ' + (id+1),input);
      }
      add('p','Use apenas apelidos. Depois de concluir, entre no jogo dentro de cada conta. Este assistente não pede nem guarda sua senha.');
    } else if (step === 2) {
      const check = document.createElement('input');
      check.type = 'checkbox'; check.checked = data.alerts;
      check.onchange = () => { data.alerts = check.checked; };
      add('label','Receber avisos do Windows',check);
      const options = state.performanceProfiles.map(({id}) => [id,id]);
      if (!state.profile) options.unshift(['','Manter minhas opções']);
      select('Desempenho', options, data.profile || '', id => {
        data.profile = id; hint.textContent = hints[id] || '';
      });
      const hint = add('p', hints[data.profile] || '');
    } else {
      for (const id of ids) add('p','Conta ' + (id+1) + ' · ' + data.names[id].trim());
      add('p','Avisos do Windows: ' + (data.alerts ? 'ligados' : 'desligados'));
      add('p','Desempenho: ' + (data.profile || 'manter minhas opções'));
      const closing = state.accounts.filter(a => a.manualEnabled && !ids.includes(a.id));
      if (closing.length) add('p','Ao concluir, estas contas serão fechadas: ' + closing.map(a=>a.name).join(', ') + '. Termine as partidas antes.');
    }
    el('title').focus();
  }
  async function finish(apply) {
    if (busy) return;
    busy = true;
    next.disabled = back.disabled = skip.disabled = true;
    try {
      const actions = apply ? window.PokeSetup.changes(state,data) : [];
      actions.push(['setup-finish']);
      for (const args of actions) {
        if (!await command(...args)) {
          el('error').textContent = 'Não foi possível terminar. Algumas mudanças podem ter sido salvas. Tente de novo.';
          return;
        }
      }
    } finally {
      busy = false;
      next.disabled = back.disabled = skip.disabled = false;
    }
  }
  el('reset').onclick = () => command('setup-open');
  skip.onclick = () => finish(false);
  dialog.oncancel = e => { e.preventDefault(); void finish(false); };
  dialog.onkeydown = e => e.stopPropagation();
  back.onclick = () => { step--; draw(); };
  next.onclick = () => {
    if (step === 1 && data.order.slice(0,data.count).some(id => !data.names[id].trim())) {
      el('error').textContent = 'Preencha todos os nomes para continuar.';
      return;
    }
    if (step === 3) return finish(true);
    step++; draw();
  };
  return current => {
    if (!current?.setupOpen || current.locked) {
      if (dialog.open) dialog.close();
      return;
    }
    state = current;
    if (dialog.open) return;
    data = window.PokeSetup.draft(state);
    step = 0;
    dialog.showModal();
    draw();
  };
};
