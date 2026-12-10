// Liga os cartões à ponte restrita de foco da conta.
const view = PokeCards.createCardView({
  document, format: PokeFormat,
  onFocus: id => window.poke.command('light-focus', id).catch(() => {})
});
const column = document.querySelector('#focus-column'), fold = document.querySelector('#fold'), peers = document.querySelector('#peers');
const action = (cmd, value) => window.poke.command(cmd, value).catch(() => { document.querySelector('#column-error').textContent = 'Não foi possível concluir.'; });
fold.onclick = () => action('focus-collapse', fold.getAttribute('aria-expanded') === 'true');
document.addEventListener('keydown', event => {
  if (!column.hidden && event.ctrlKey && event.altKey && event.key.toLowerCase() === 'j') { event.preventDefault(); fold.click(); }
});
const pulseText = { waiting:'◌ Sem sinal', problem:'⚠ Problema', slow:'◷ Lento', busy:'○ Em jogo', ok:'● Caçando' };
for (const [selector, cmd] of [['#retry', 'recovery-refresh'], ['#external', 'recovery-browser']]) {
  document.querySelector(selector).onclick = async e => {
    const b = e.currentTarget; b.disabled = true;
    try { await window.poke.command(cmd); } catch { document.querySelector('#issue-error').textContent = 'Não foi possível concluir.'; }
    finally { b.disabled = false; }
  };
}
window.poke.onState(({ cards = [], column: data, issue }) => {
  document.querySelector('#issue').hidden = !issue;
  if (issue) {
    column.hidden = true; document.querySelector('#cards').hidden = true;
    document.querySelector('#issue-name').textContent = String(issue.id + 1).padStart(2, '0') + ' · ' + issue.name;
    document.querySelector('#reason').textContent = issue.reason;
    const min = Math.max(0, Math.floor((Date.now() - issue.since) / 60000));
    document.querySelector('#elapsed').textContent = min ? 'Há ' + min + ' min' : 'Há menos de 1 min';
    return;
  }
  document.querySelector('#issue-error').textContent = '';
  column.hidden = !data; document.querySelector('#cards').hidden = Boolean(data);
  if (!data) { view.render(cards); return; }
  fold.title = (data.collapsed ? 'Expandir' : 'Recolher') + ' coluna (Ctrl+Alt+J)';
  fold.setAttribute('aria-label', fold.title); fold.setAttribute('aria-expanded', String(!data.collapsed));
  fold.textContent = data.collapsed ? '‹' : '›'; peers.hidden = data.collapsed;
  const active = document.activeElement?.dataset.peer;
  peers.replaceChildren(...data.rows.map(row => {
    const b = document.createElement('button'); b.className = 'peer'; b.dataset.peer = row.id;
    const name = document.createElement('strong'); name.textContent = String(row.id + 1).padStart(2, '0') + ' · ' + row.name;
    const info = document.createElement('small'); info.textContent = pulseText[row.pulse] + ' · ' + PokeFormat.compact(row.xpH) + ' XP/h';
    b.title = 'Ampliar ' + row.name; b.append(name, info, 'Ampliar'); b.onclick = () => action('focus-switch', row.id); return b;
  }));
  if (active !== undefined) peers.querySelector('[data-peer="' + active + '"]')?.focus();
});
