// O Início projeta só os campos usados na tela; as medidas duram apenas nesta página.
(() => {
  const node = typeof module !== 'undefined';
  const { cardOf } = node ? require('./light-mode') : window.PokeLight;
  const format = node ? require('./format') : window.PokeFormat;
  const activity = node ? require('./activity') : window.PokeActivity;
  const estoqueView = node ? require('./estoque-view') : window.PokeEstoqueView;
  const labels = { ok: 'caçando', slow: 'ritmo caindo', problem: 'problema', busy: 'ocupada', waiting: 'aguardando' };
  const valid = n => Number.isFinite(n) && n >= 0;
  function accountsOf(state) {
    return state.order.filter(id => Number.isInteger(id) && id >= 0 && id < state.accountCount && state.accounts[id]).map(id => {
      const { name, color, enabled, game, recovery, muted } = state.accounts[id];
      const card = cardOf({ id, name, color, state: (game || recovery) && { ...game, problem: recovery?.reason || game?.problem, memoryLimit: state.memory?.limitMb } });
      return { ...card, hibernated: state.accounts[id].hibernated, since: recovery?.since, muted, enabled: enabled === true, xpH: valid(game?.summary?.xpH) ? game.summary.xpH : null,
        goldH: valid(game?.summary?.goldH) ? game.summary.goldH : null,
        minutes: valid(game?.summary?.minutes) ? Math.floor(game.summary.minutes) : null,
        estoque: estoqueView.viewOf(game?.estoque) };
    });
  }
  function headline(rows) {
    const open = rows.filter(r => r.enabled);
    if (!open.length) return 'Nenhuma conta aberta';
    const issues = open.filter(r => ['problem', 'slow'].includes(r.pulse));
    if (issues.length) {
      const first = issues.find(r => r.problem) || issues[0];
      return (issues.length === 1 ? '1 conta precisa' : issues.length + ' contas precisam') + ' de atenção: ' + first.name + ' — ' + (first.problem || labels[first.pulse]);
    }
    const count = open.length === 1 ? '1 conta aberta' : open.length + ' contas abertas';
    if (open.every(r => r.pulse === 'ok')) return 'Tudo caçando · ' + count;
    if (open.every(r => r.pulse === 'waiting')) return 'Aguardando dados · ' + count;
    return count + ' · ' + open.filter(r => r.pulse === 'ok').length + ' em caça';
  }
  const appendSample = (history, total) => valid(total?.cpu) && valid(total?.memory)
    ? [...history, { cpu: total.cpu, memory: total.memory }].slice(-40) : history;
  function points(samples, key) {
    const values = samples.map(s => s[key]).filter(valid).slice(-40);
    const max = Math.max(1, ...values);
    return values.map((v, i) => (i * 100 / Math.max(1, values.length - 1)) + ',' + (23 - v / max * 22)).join(' ');
  }
  const accountLabel = r => String(r.id + 1).padStart(2, '0') + ' · ' + r.name;
  function segments(rows, usage) {
    const items = rows.filter(r => r.enabled).map(r => ({ name: accountLabel(r), mb: usage?.accounts?.[r.id]?.memory })).filter(s => valid(s.mb));
    const sum = items.reduce((n, s) => n + s.mb, 0);
    return items.map(s => ({ ...s, pct: sum ? s.mb / sum * 100 : 0 }));
  }
  function attention(rows, now) {
    const issues = rows.filter(r => r.enabled && ['problem', 'slow'].includes(r.pulse));
    return issues.map(r => ({ id: r.id, text: r.name + ' — ' + (r.problem || labels[r.pulse])
      + (Number.isFinite(r.since) ? ' · há ' + Math.max(0, Math.floor((now - r.since) / 60000)) + ' min' : '') }));
  }
  function ordered(rows) {
    const rank = r => !r.enabled ? 3 : r.pulse === 'problem' ? 0 : r.pulse === 'slow' ? 1 : 2;
    return [...rows].sort((a, b) => rank(a) - rank(b));
  }
  function dueOf(view) {
    const pending = (items = []) => items.filter(i => !(i.own ? i.done : i.complete));
    const resets = view?.resets || [], at = id => resets.find(r => r.id === id)?.at;
    const daily = pending(view?.diaria?.items).map(i => ({ ...i, at: at(i.id === 'torre' && !i.own ? 'torre' : 'passe') }));
    const weekly = pending(view?.semanal?.items).map(i => ({ ...i, at: at('semana') }));
    const tasks = [...daily, ...weekly].sort((a, b) => a.at - b.at);
    return { next: tasks[0], today: tasks.filter(t => t.at <= at('passe')).length };
  }
  function calmText(rows) {
    const active = rows.filter(r => r.enabled), hunts = active.filter(r => r.pulse === 'ok').length;
    return !active.length ? 'Nenhuma conta ligada. Abra Contas e ative uma conta na barra.' :
      hunts ? hunts + (hunts === 1 ? ' conta em caça' : ' contas em caça') : headline(active);
  }
  function createView(document, act) {
    let history = [], lastTime, previousRows, previousBanner;
    const get = id => document.querySelector('#home-' + id);
    const el = (tag, text) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; return e; };
    const svg = (tag, attrs) => {
      const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
      return e;
    };
    const plot = label => svg('svg', { viewBox: '0 0 100 24', preserveAspectRatio: 'none', role: 'img', 'aria-label': label });
    function button(label, action, id, key, name) {
      const b = el('button', label); b.type = 'button'; b.id = 'home-action-' + key;
      b.setAttribute('aria-label', name ? label + ': ' + name : label);
      b.onclick = () => act(action, id); return b;
    }
    function row(r) {
      const box = el('article'); box.className = 'home-row pulse-' + r.pulse;
      const name = el('strong', accountLabel(r)); name.className = 'home-name'; name.title = accountLabel(r);
      box.append(name);
      if (!r.enabled) { box.append(el('small', r.hibernated ? 'Hibernada por agenda' : 'Desativada')); return box; }
      const pulse = plot(labels[r.pulse]); pulse.setAttribute('class', 'home-wave');
      const wave = { ok: '0,14 15,14 20,8 23,19 26,2 29,16 34,14 60,14 65,7 68,20 71,3 74,15 80,14 100,14',
        slow: '0,14 40,14 44,9 48,18 52,6 56,14 100,14' };
      pulse.append(svg('polyline', { points: wave[r.pulse] || '0,14 100,14', fill: 'none', stroke: 'currentColor', 'stroke-width': 2 }));
      const signal = el('div'); signal.className = 'home-signal'; signal.append(pulse, el('small', labels[r.pulse])); box.append(signal);
      for (const [label, n] of [['XP/h', r.xpH], ['Gold/h', r.goldH]]) {
        const metric = el('strong', valid(n) ? format.compact(n) : '—'); metric.append(el('small', label));
        metric.className = 'home-metric'; metric.title = (valid(n) ? format.full(n) : 'Sem medida') + ' ' + label;
        metric.setAttribute('aria-label', metric.title); box.append(metric);
      }
      box.append(el('small', r.memoryMb === null ? '— MB' : format.full(r.memoryMb) + ' MB'));
      const stock = el('div');
      stock.className = 'home-estoque' + (r.estoque.alerta ? ' estoque-alerta' : '') + (!r.estoque.disponivel ? ' estoque-indisponivel' : '');
      if (!r.estoque.disponivel) stock.append(el('small', estoqueView.INDISPONIVEL));
      else {
        stock.append(el('small', 'Estoque'));
        for (const part of estoqueView.partes(r.estoque)) {
          stock.append(el('span', '·'));
          const item = el('span', part.texto);
          if (part.aviso) { item.className = 'estoque-aviso estoque-aviso-' + part.aviso; item.title = estoqueView.avisoTexto(part.aviso); }
          stock.append(item);
        }
      }
      box.append(stock);
      const actions = el('div'); actions.className = 'home-actions';
      for (const [label, action] of [['Ampliar', 'focus'], ['Recarregar', 'refresh'], [r.muted ? 'Ativar som' : 'Silenciar', 'mute']])
        actions.append(button(label, action, r.id, action + '-' + r.id, r.name));
      box.append(actions); return box;
    }
    return state => {
      const rows = ordered(accountsOf(state)), signature = JSON.stringify(rows), focused = document.activeElement?.id;
      const due = dueOf(state.objectives), issues = attention(rows, Date.now()), ready = state.update?.phase === 'ready';
      const calm = calmText(rows), banner = JSON.stringify([issues, due.today, ready, calm]);
      if (previousBanner !== banner) {
        const lines = [], line = (msg, ...buttons) => {
          const e = el('div'); e.append(el('strong', msg), ...buttons); lines.push(e);
        };
        for (const issue of issues) {
          const name = rows.find(r => r.id === issue.id).name;
          line(issue.text, button('Recarregar', 'refresh', issue.id, 'alert-refresh-' + issue.id, name),
            button('Ampliar', 'focus', issue.id, 'alert-focus-' + issue.id, name));
        }
        if (due.today) line(due.today === 1 ? '1 objetivo vence hoje' : due.today + ' objetivos vencem hoje', button('Objetivos', 'objectives', null, 'goals'));
        if (ready) line('Atualização pronta', button('Ver atualização', 'settings', null, 'update'));
        if (!lines.length || !rows.some(r => r.enabled)) line(calm, button('Ver contas', 'accounts', null, 'accounts'));
        if (lines.length && (issues.length || due.today || ready)) lines.unshift(el('small', 'Atenção agora'));
        get('status').className = issues.length ? 'home-alert' : '';
        get('status').replaceChildren(...lines); previousBanner = banner;
      }
      if (signature !== previousRows) {
        get('rows').replaceChildren(...rows.map(row)); previousRows = signature;
      }
      if (focused?.startsWith('home-action-') && focused !== document.activeElement?.id) document.getElementById(focused)?.focus({ preventScroll: true });
      get('due').textContent = due.next ? due.next.text + ' · ' + new Date(due.next.at).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) + ' (Brasília)' : 'Nenhum objetivo pendente.';
      const { usage } = state, monitor = get('measures');
      if (usage && usage.measuredAt !== lastTime) { history = appendSample(history, usage.total); lastTime = usage.measuredAt; }
      if (usage && !Number.isFinite(usage.total?.memory)) monitor.textContent = 'CPU: ' + format.full(usage.total.cpu) + '% · Memória indisponível';
      else if (!usage || !history.length) monitor.textContent = 'Aguardando as primeiras medidas';
      else {
        const charts = Object.entries({ cpu: 'CPU', memory: 'Memória' }).map(([k, label]) => {
          const box = el('div', label + ': ' + format.full(Math.round(usage.total[k] * 10) / 10) + (k === 'cpu' ? '%' : ' MB'));
          const chart = plot('Últimas medidas de ' + label);
          chart.append(svg('polyline', { points: points(history, k), fill: 'none', stroke: 'currentColor', 'vector-effect': 'non-scaling-stroke' }));
          box.append(chart); return box;
        });
        const bar = plot('Distribuição da memória das contas'), legend = []; let x = 0;
        bar.setAttribute('class', 'home-segments');
        for (const s of segments(rows, usage)) {
          bar.append(svg('rect', { x, width: s.pct, y: 0, height: 24, fill: 'currentColor', stroke: 'var(--ink-900)', 'stroke-width': 1 })); x += s.pct;
          legend.push(el('small', s.name + ': ' + format.full(Math.round(s.mb)) + ' MB'));
        }
        monitor.replaceChildren(...charts, bar, ...(legend.length ? legend : [el('small', 'Sem contas medidas')]));
      }
      const recent = activity.merge(state.game?.recent, state.game?.recentKick).slice(0, 5);
      get('news').replaceChildren(...(recent.length ? recent.map(item => el('p', [rows.find(r => r.id === item.account)?.name, item.text].filter(Boolean).join(': ')))
        : [el('p', 'Os próximos avisos do jogo e da Kick aparecerão aqui.')]));
    };
  }
  const api = { ordered, attention, dueOf, calmText, accountsOf, headline, appendSample, points, segments, createView };
  if (node) module.exports = api; else window.PokeHome = api;
})();
