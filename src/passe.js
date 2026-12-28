// Passe de Batalha: o app só lê se há prêmio para pegar e lembra à noite quem ainda não pegou (o dia vira à meia-noite de Brasília
// e faltar um dia volta a trilha ao Dia 1). Quem pega é a pessoa, no próprio jogo: aqui não há clique.
//
// O jogo marca o botão do Passe (menu de cima, data-modal="passe") com a classe "tem-premio" quando há prêmio para pegar hoje.

const { dayKey, hourOf } = require('./game-clock');
const { createPageOwner, createStates } = require('./page-owner');

// Roda dentro da página do jogo (executeJavaScript) e só lê o selo do botão.
const QUERY = "(() => { const b = document.querySelector('.menu-topo button[data-modal=\"passe\"]') || document.querySelector('#btn-passe'); const app = document.querySelector('#app'); if (!b || (app && app.classList.contains('hidden'))) return 'fora'; return b.classList.contains('tem-premio') ? 'pronto' : 'nada'; })()";
const REMIND_HOUR = 21; // lembrete do Passe parado (o dia vira à meia-noite de Brasília)

// pages(): contas abertas ({ id, wc }). remind(ids): lembrete das contas com o Passe de hoje ainda não pego.
function createPasse({ pages, changed, remind = () => {}, now = Date.now }) {
  const owner = createPageOwner(pages);
  const states = createStates(owner); // conta -> 'pronto' | 'nada' | 'fora'
  let remindedDay = null;
  // Todo pedido guarda o ticket antes de esperar: se a conta mudou no meio, a resposta é da página antiga e não é gravada.
  async function refreshOne(page) {
    const ticket = owner.ticket(page);
    let result = null;
    try { if (page.wc && !page.wc.isDestroyed()) result = await page.wc.executeJavaScript(QUERY, false); } catch { /* Sem leitura. */ }
    if (['pronto', 'nada', 'fora'].includes(result) && owner.mine(ticket)) states.set(page, result);
  }
  async function refreshAll() {
    const active = pages();
    for (const id of states.keys()) if (!active.some(p => p.id === id)) states.delete(id);
    await Promise.all(active.map(refreshOne));
    changed();
    checkReminder();
  }
  function checkReminder() {
    const t = now(), day = dayKey(t);
    if (hourOf(t) < REMIND_HOUR || remindedDay === day) return;
    const active = pages();
    if (active.some(p => !states.has(p.id))) return; // espera saber de todas as contas
    remindedDay = day;
    const pending = active.filter(p => states.get(p.id) === 'pronto').map(p => p.id);
    if (pending.length) remind(pending);
  }
  return {
    stateOf: id => states.get(id) ?? 'unknown',
    refreshAll,
    forget(id) { owner.forget(id); states.delete(id); }
  };
}

module.exports = { createPasse, QUERY, REMIND_HOUR };
