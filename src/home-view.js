// O Início projeta só os campos usados na tela; as medidas duram apenas nesta página.
(() => {
  const node = typeof module !== 'undefined';
  const { cardOf } = node ? require('./light-mode') : window.PokeLight;
  const format = node ? require('./format') : window.PokeFormat;
  const activity = node ? require('./activity') : window.PokeActivity;
  const labels = { ok: 'caçando', slow: 'ritmo caindo', problem: 'problema', busy: 'ocupada', waiting: 'aguardando' };
  const valid = n => Number.isFinite(n) && n >= 0;
  function accountsOf(state) {
    return state.order.filter(id => Number.isInteger(id) && id >= 0 && id < state.accountCount && state.accounts[id]).map(id => {
      const { name, color, enabled, game } = state.accounts[id];
      const card = cardOf({ id, name, color, state: game && { ...game, memoryLimit: state.memory?.limitMb } });
      return { ...card, enabled: enabled === true, measured: valid(game?.summary?.xpH),
        minutes: valid(game?.summary?.minutes) ? Math.floor(game.summary.minutes) : null };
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
  function createView(document, focus) {
    let history = [], lastTime, previousRows;
    const get = id => document.querySelector('#home-' + id);
    const el = (tag, text) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; return e; };
    const svg = (tag, attrs) => {
      const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
      return e;
    };
    const plot = label => svg('svg', { viewBox: '0 0 100 24', preserveAspectRatio: 'none', role: 'img', 'aria-label': label });
    function row(r) {
      const box = el('article'); box.className = 'home-row pulse-' + r.pulse;
      const stripe = svg('svg', { class: 'home-stripe', 'aria-hidden': true });
      stripe.append(svg('rect', { width: '100%', height: '100%', fill: 'currentColor' })); box.append(stripe);
      if (!r.enabled) { box.append(el('small', accountLabel(r) + ' · Desativada')); return box; }
      const name = el('button', accountLabel(r)); name.type = 'button'; name.id = 'home-focus-' + r.id;
      name.onclick = () => focus(r.id);
      const top = el('div'); top.append(name, el('span', [r.nick, r.placeName || r.place, r.hunt].filter(Boolean).join(' · ')));
      const pulse = el('span', labels[r.pulse]); pulse.className = 'home-pulse'; top.append(pulse);
      const rates = el('div'); rates.className = 'home-rates';
      for (const [label, n] of [['XP/h', r.xpH], ['Gold/h', r.goldH]]) {
        const metric = el('strong', (r.measured ? format.compact(n) : '—') + ' ' + label);
        metric.title = (r.measured ? format.full(n) : 'Sem medida') + ' ' + label;
        metric.setAttribute('aria-label', metric.title); rates.append(metric);
      }
      box.append(top, rates, el('small', [['abates', r.kills], ['capturas', r.captures], ['shinies', r.shinies], ['drops', r.drops]]
        .map(([k, n]) => (r.measured ? format.full(n) : '—') + ' ' + k).join(' · ')));
      const foot = el('small', 'Sessão: ' + (r.minutes === null ? '—' : r.minutes + ' min') + ' · Memória: ' + (r.memoryMb === null ? '—' : format.full(r.memoryMb) + ' MB'));
      if (r.memoryPct !== null) {
        const bar = el('progress'); bar.max = 100; bar.value = r.memoryPct;
        bar.setAttribute('aria-label', 'Memória em relação ao limite'); foot.append(bar);
      }
      box.append(foot);
      if (r.problem || r.vote) box.append(el('p', [r.problem, r.vote && 'Voto disponível'].filter(Boolean).join(' · ')));
      return box;
    }
    return state => {
      const rows = accountsOf(state), signature = JSON.stringify(rows);
      if (signature !== previousRows) {
        const focused = document.activeElement?.id;
        get('status').textContent = headline(rows); get('rows').replaceChildren(...rows.map(row));
        if (focused?.startsWith('home-focus-')) document.getElementById(focused)?.focus({ preventScroll: true });
        previousRows = signature;
      }
      const { usage } = state, monitor = get('measures');
      if (usage && usage.measuredAt !== lastTime) { history = appendSample(history, usage.total); lastTime = usage.measuredAt; }
      if (!usage || !history.length) monitor.textContent = 'Aguardando as primeiras medidas';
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
          legend.push(s.name + ': ' + format.full(Math.round(s.mb)) + ' MB');
        }
        monitor.replaceChildren(...charts, bar, el('small', legend.join(' · ') || 'Sem contas medidas'));
      }
      const recent = activity.merge(state.game?.recent, state.game?.recentKick).slice(0, 5);
      get('news').replaceChildren(...(recent.length ? recent.map(item => el('p', [rows.find(r => r.id === item.account)?.name, item.text].filter(Boolean).join(': ')))
        : [el('p', 'Os próximos avisos do jogo e da Kick aparecerão aqui.')]));
    };
  }
  const api = { accountsOf, headline, appendSample, points, segments, createView };
  if (node) module.exports = api; else window.PokeHome = api;
})();
