// Modo ULTRA Economia do próprio PokeIdle em todas as contas de uma vez.
//
// O jogo guarda essa escolha no navegador de cada conta (localStorage "cfg-ultra") e, ligada, troca a tela por uma
// caixa com XP, Gold e drops: some a cena, o chat e as animações, e a caça continua no servidor. O interruptor fica em
// Configurações → Desempenho → ULTRA (#cfg-ultra) e o "Voltar ao jogo" da caixa (#ultra-sair) desliga.
//
// Este módulo usa os mesmos controles: com a conta já no jogo, abre as Configurações e clica no interruptor; antes disso
// (carregando ou na tela de login), só deixa a escolha salva, que o próprio jogo aplica ao entrar. Cada conta continua
// livre para sair do ULTRA pelo botão do jogo; o app só age quando o botão ⚡ ULTRA é usado.

const { createPageOwner, createStates } = require('./page-owner');

// Roda dentro da página do jogo (executeJavaScript): precisa ser autocontida, porque é enviada como texto.
async function pageAction(want) {
  const html = document.documentElement;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const showing = () => html.classList.contains('modo-ultra');
  const stored = () => { try { return localStorage.getItem('cfg-ultra'); } catch { return null; } };
  const save = value => { try { localStorage.setItem('cfg-ultra', value ? '1' : '0'); } catch { /* Sem armazenamento: nada a fazer. */ } };
  const waitFor = async (test, tries) => { for (let i = 0; i < tries && !test(); i++) await sleep(50); return test(); };
  if (want) {
    if (showing()) return 'on';
    // Já escolhido, mas a conta ainda não está pronta: o jogo liga sozinho; clicar agora desligaria o interruptor.
    if (stored() === '1') return 'saved';
    const config = document.querySelector('#btn-config');
    const app = document.querySelector('#app');
    const inGame = Boolean(config && config.offsetParent !== null) && !(app && app.classList.contains('hidden'));
    if (!inGame) { save(true); return 'saved'; }
    config.click();
    if (!await waitFor(() => document.querySelector('#cfg-ultra'), 40)) { save(true); return 'saved'; }
    document.querySelector('#cfg-ultra').click(); // O jogo salva, troca a tela e fecha as Configurações.
    return await waitFor(showing, 40) ? 'on' : 'saved';
  }
  if (showing()) {
    const exit = document.querySelector('#ultra-sair');
    if (exit) { exit.click(); await waitFor(() => !showing(), 40); }
  }
  if (stored() === '1') save(false);
  return showing() ? 'on' : 'off';
}

const QUERY = "(() => { let s = null; try { s = localStorage.getItem('cfg-ultra'); } catch {} return { on: document.documentElement.classList.contains('modo-ultra'), saved: s === '1' }; })()";

function createUltra({ pages, changed, later = setTimeout }) {
  const owner = createPageOwner(pages);
  const states = createStates(owner); // conta -> 'on' | 'saved' | 'off'
  let busy = false;
  const run = async (wc, code) => {
    if (!wc || wc.isDestroyed()) return null;
    try { return await wc.executeJavaScript(code, true); } catch { return null; }
  };
  // Todo pedido guarda o ticket antes de esperar: se a conta mudou no meio, a resposta é da página antiga e não é gravada.
  async function refreshOne(page) {
    const ticket = owner.ticket(page), result = await run(page.wc, QUERY);
    if (!result || typeof result !== 'object' || !owner.mine(ticket)) return;
    states.set(page, result.on ? 'on' : result.saved ? 'saved' : 'off');
  }
  async function refreshAll() {
    const active = pages();
    for (const id of states.keys()) if (!active.some(p => p.id === id)) states.delete(id);
    await Promise.all(active.map(refreshOne));
    changed();
  }
  const summary = () => {
    const active = pages();
    const of = state => active.filter(p => states.get(p.id) === state).length;
    return { total: active.length, on: of('on'), saved: of('saved'), busy };
  };
  async function apply(want) {
    if (busy) throw new Error('Aguarde: o ULTRA ainda está sendo aplicado nas contas.');
    busy = true; changed();
    try {
      for (const page of pages().map(owner.ticket)) {
        if (!owner.mine(page)) continue; // Trocada ou desativada enquanto as anteriores eram atendidas.
        const result = await run(page.wc, `(${pageAction})(${want ? 'true' : 'false'})`);
        if (['on', 'saved', 'off'].includes(result) && owner.mine(page)) states.set(page, result);
      }
    } finally { busy = false; }
    await refreshAll();
    return summary();
  }
  return {
    summary,
    stateOf: id => states.get(id) ?? 'unknown',
    refreshAll,
    apply,
    // Liga em todas se alguma ainda não está em ULTRA (nem com a escolha salva); senão, desliga em todas.
    toggle() {
      const { total, on, saved } = summary();
      return apply(!(total > 0 && on + saved === total));
    },
    // Depois de carregar, o jogo leva alguns segundos para entrar (e aplicar o ULTRA salvo).
    pageLoaded(id) {
      for (const delay of [8000, 25000]) {
        const timer = later(() => { const page = pages().find(p => p.id === id); if (page) void refreshOne(page).then(changed); }, delay);
        timer?.unref?.();
      }
    },
    forget(id) { owner.forget(id); states.delete(id); changed(); }
  };
}

module.exports = { pageAction, createUltra };
