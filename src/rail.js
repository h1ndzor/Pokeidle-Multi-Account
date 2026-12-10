// O trilho mantém os botões entre amostras para preservar o foco do teclado.
let state;
const buttons = new Map();
function activate(id) {
  if (id === 'report') return window.poke.command('report-toggle');
  if (id.startsWith('account-')) return window.poke.command('report-focus', Number(id.slice(8)));
  if (id === 'accounts') return window.poke.command('close-panels');
  if (id === 'collapse') return window.poke.command('rail-collapse', !state.collapsed);
  return window.poke.command('open-section', id);
}
window.poke.onState(next => {
  state = next;
  const items = window.PokeChrome.railItems(state);
  for (const [id, button] of buttons) if (!items.some(item => item.id === id)) { button.remove(); buttons.delete(id); }
  for (const { id, label, icon, badge, pulse, active } of items) {
    let button = buttons.get(id);
    if (!button) {
      button = document.createElement('button');
      buttons.set(id, button);
      button.addEventListener('click', () => activate(id).catch(() => { button.title = 'Não foi possível concluir a ação.'; }));
      const parent = document.querySelector(['collapse', 'report'].includes(id) ? 'footer' : 'nav');
      const before = items.slice(items.findIndex(item => item.id === id) + 1)
        .map(item => buttons.get(item.id)).find(node => node?.parentElement === parent);
      parent.insertBefore(button, before || null);
    }
    button.dataset.id = id;
    button.disabled = id === 'collapse' && state.compact;
    button.title = button.disabled ? 'Trilho recolhido nesta largura' : label;
    button.setAttribute('aria-label', badge ? label + ': ' + badge : label);
    if (active) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
    const name = document.createElement('span'), counter = document.createElement('small');
    name.textContent = label; counter.textContent = badge;
    const mark = icon ? window.PokeIcons.createIcon({ document, name: icon, size: 19 }) : document.createElement('i');
    if (pulse) { mark.className = 'dot ' + pulse; button.title = label + ' · ' + ({ ok: 'Saudável', slow: 'Lenta', problem: 'Problema', waiting: 'Sem sinal', busy: 'Ocupada' }[pulse] ?? 'Sem sinal') + ' · XP/h: ' + badge; button.setAttribute('aria-label', button.title); }
    button.replaceChildren(mark, name, counter);
  }
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') { void window.poke.command('close-panels'); return; }
  if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
  const nodes = [...document.querySelectorAll('button:not(:disabled)')];
  if (!nodes.length) return;
  event.preventDefault();
  nodes[(nodes.indexOf(document.activeElement) + (event.key === 'ArrowDown' ? 1 : -1) + nodes.length) % nodes.length].focus();
});
// Ao fechar um painel aberto por outro atalho, ainda há um destino de foco no trilho.
window.addEventListener('focus', () => {
  if (document.activeElement === document.body) buttons.get('settings')?.focus();
});
