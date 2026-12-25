// Passe de Batalha do PokeIdle: pegar o prêmio do dia em todas as contas com um clique, sozinho (opção por conta) e
// lembrete à noite de quem ainda não pegou (o dia vira à meia-noite de Brasília e faltar um dia volta a trilha ao Dia 1).
//
// O jogo marca o botão do Passe (menu de cima, data-modal="passe") com a classe "tem-premio" quando há prêmio para
// pegar hoje (ou o prêmio VIP do dia, se o VIP foi comprado depois). Este módulo usa os mesmos controles que a pessoa
// usaria: abre o Passe, clica em "Resgatar", fecha a caixa do prêmio e fecha o Passe. Nada é enviado direto ao
// servidor; quem fala com o servidor é o próprio botão do jogo. Funciona também no modo ULTRA (a tela do Passe abre
// e fecha por trás da caixa do ULTRA).

const { dayKey, hourOf } = require('./game-clock');
const { createPageOwner, createStates } = require('./page-owner');

// Roda dentro da página do jogo (executeJavaScript): precisa ser autocontida, porque é enviada como texto.
async function pageClaim() {
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const $ = selector => document.querySelector(selector);
  const waitFor = async (test, ms) => {
    const end = Date.now() + ms;
    let value = test();
    while (!value && Date.now() < end) { await sleep(100); value = test(); }
    return value;
  };
  const opener = $('.menu-topo button[data-modal="passe"]') || $('#btn-passe');
  const app = $('#app');
  if (!opener || (app && app.classList.contains('hidden'))) return { status: 'fora' };
  if (!opener.classList.contains('tem-premio')) return { status: 'nada' };
  const openModal = () => {
    const modal = $('#modal');
    if (!modal || modal.classList.contains('hidden')) return null;
    return $('#modal .modal-caixa')?.dataset?.modal || 'outro';
  };
  const before = openModal();
  // Outra janela do jogo aberta (mercado, mapa…): não fecha o que a pessoa estava fazendo.
  if (before && before !== 'passe') return { status: 'ocupada', modal: before };
  if (before !== 'passe') opener.click();
  const prizes = [];
  let title = '';
  let claims = 0;
  let note = '';
  for (let round = 0; round < 2; round++) {
    // Caixa de um prêmio anterior ainda aberta: fecha antes, para não confundir com a nova.
    const stale = $('#ps-abrir');
    if (stale && !stale.classList.contains('hidden')) stale.querySelector('#ps-abrir-ok')?.click();
    const button = await waitFor(() => { const b = $('#ps-resgatar'); return b && !b.disabled ? b : null; }, round ? 1500 : 4000);
    if (!button) { if (!claims) note = ($('.ps-resgatar')?.textContent || '').replace(/\s+/g, ' ').trim(); break; }
    button.click();
    const box = await waitFor(() => {
      const host = $('#ps-abrir');
      return host && !host.classList.contains('hidden') && host.querySelector('#ps-abrir-ok') ? host : null;
    }, 10000);
    if (!box) break;
    claims++;
    title = (box.querySelector('.ps-abrir-tit')?.textContent || '').trim() || title;
    for (const item of box.querySelectorAll('.ps-abrir-pr b')) { const text = (item.textContent || '').trim(); if (text) prizes.push(text); }
    box.querySelector('#ps-abrir-ok').click();
    await sleep(300);
  }
  // Fecha o Passe se foi o app que abriu (o jogo também pode tê-lo aberto sozinho ao receber o prêmio).
  if (before !== 'passe' && openModal() === 'passe') $('#modal-fechar')?.click();
  if (claims) return { status: 'ok', title, prizes };
  return { status: 'falhou', note };
}

const QUERY = "(() => { const b = document.querySelector('.menu-topo button[data-modal=\"passe\"]') || document.querySelector('#btn-passe'); const app = document.querySelector('#app'); if (!b || (app && app.classList.contains('hidden'))) return 'fora'; return b.classList.contains('tem-premio') ? 'pronto' : 'nada'; })()";

// Texto curto para a linha de status da conta na barra.
function describe(result) {
  if (!result || typeof result !== 'object') return '🎟 Passe: a página não respondeu';
  if (result.status === 'ok') {
    const prizes = Array.isArray(result.prizes) ? result.prizes.filter(p => typeof p === 'string' && p) : [];
    const head = typeof result.title === 'string' && result.title ? result.title.replace(/[!.]+$/, '') : 'Passe pego';
    return `🎟 ${head}${prizes.length ? ': ' + prizes.join(' + ') : ''}`;
  }
  if (result.status === 'nada') return '🎟 Passe: nada para pegar agora';
  if (result.status === 'fora') return '🎟 Passe: a conta não está no jogo';
  if (result.status === 'ocupada') return '🎟 Passe: feche a janela aberta no jogo e tente de novo';
  const note = typeof result.note === 'string' && result.note ? ` (${result.note})` : '';
  return `🎟 Passe não foi pego${note}`;
}

const AUTO_RETRY_MS = 5 * 60000; // conta que não deu para pegar sozinha: tenta de novo depois disso
const REMIND_HOUR = 21; // lembrete do Passe parado (o dia vira à meia-noite de Brasília)

// pages(): contas abertas ({ id, wc }). auto(id): pegar sozinho ligado. skip(id): não mexer agora (conta ampliada ou
// entrando na Torre). report(id, texto): linha de status da conta. history(id, texto): últimos avisos do resumo.
// remind(ids): lembrete das contas com o Passe de hoje ainda não pego.
function createPasse({ pages, changed, report = () => {}, history = () => {}, auto = () => false, skip = () => false, remind = () => {}, now = Date.now }) {
  const owner = createPageOwner(pages);
  const states = createStates(owner); // conta -> 'pronto' | 'nada' | 'fora'
  const lastAuto = new Map();
  let busy = false, autoBusy = false, remindedDay = null;
  const run = async (wc, code) => {
    if (!wc || wc.isDestroyed()) return null;
    try { return await wc.executeJavaScript(code, true); } catch { return null; }
  };
  // Todo pedido guarda o ticket antes de esperar: se a conta mudou no meio, a resposta é da página antiga e não é gravada.
  async function refreshOne(page) {
    const ticket = owner.ticket(page), result = await run(page.wc, QUERY);
    if (['pronto', 'nada', 'fora'].includes(result) && owner.mine(ticket)) states.set(page, result);
  }
  async function refreshAll() {
    const active = pages();
    for (const id of states.keys()) if (!active.some(p => p.id === id)) states.delete(id);
    await Promise.all(active.map(refreshOne));
    changed();
    await autoClaim();
    checkReminder();
  }
  // Pega sozinho nas contas que pediram, uma de cada vez, sem atrapalhar a conta que a pessoa está usando.
  async function autoClaim() {
    if (busy || autoBusy) return;
    const due = pages().filter(p => states.get(p.id) === 'pronto' && auto(p.id) && !skip(p.id) && now() - (lastAuto.get(p.id) ?? 0) >= AUTO_RETRY_MS);
    if (!due.length) return;
    autoBusy = true;
    try {
      for (const page of due) {
        if (busy) break;
        // A fila foi montada antes da conta anterior ser atendida (cada espera pode durar segundos): na vez de
        // cada conta, confere de novo a página aberta, o pegar sozinho e o veto, junto ao clique.
        if (!pages().some(p => p.id === page.id && p.wc === page.wc) || !auto(page.id) || skip(page.id)) continue;
        lastAuto.set(page.id, now());
        const ticket = owner.ticket(page), result = await run(page.wc, `(${pageClaim})()`);
        if (!owner.mine(ticket)) continue;
        if (result?.status === 'ok') { const text = describe(result); report(page.id, text); history(page.id, `${text} (sozinho).`); }
        await refreshOne(page);
      }
    } finally { autoBusy = false; }
    changed();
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
  const summary = () => {
    const active = pages();
    return { total: active.length, ready: active.filter(p => states.get(p.id) === 'pronto').length, busy: busy || autoBusy };
  };
  async function claimAll() {
    if (busy || autoBusy) throw new Error('Aguarde: o passe ainda está sendo pego nas contas.');
    busy = true; changed();
    let results;
    try {
      results = await Promise.all(pages().map(async page => {
        const ticket = owner.ticket(page), result = await run(page.wc, `(${pageClaim})()`);
        if (!owner.mine(ticket)) return { id: page.id, status: 'erro', text: describe(null) };
        const text = describe(result);
        report(page.id, text);
        if (result?.status === 'ok') history(page.id, `${text}.`);
        return { id: page.id, status: result?.status ?? 'erro', text };
      }));
    } finally { busy = false; }
    await refreshAll();
    return results;
  }
  // Uma conta só (botão da lista de diárias).
  async function claimOne(id) {
    const page = pages().find(p => p.id === id);
    if (!page) throw new Error('Conta fechada.');
    if (busy || autoBusy) throw new Error('Aguarde: o passe ainda está sendo pego nas contas.');
    busy = true; changed();
    const ticket = owner.ticket(page);
    let result;
    try { result = await run(page.wc, `(${pageClaim})()`); } finally { busy = false; }
    if (!owner.mine(ticket)) { changed(); return { id, status: 'erro', text: describe(null) }; }
    const text = describe(result);
    report(id, text);
    if (result?.status === 'ok') history(id, `${text}.`);
    await refreshOne(page);
    changed();
    return { id, status: result?.status ?? 'erro', text };
  }
  return {
    summary,
    stateOf: id => states.get(id) ?? 'unknown',
    refreshAll,
    claimAll,
    claimOne,
    forget(id) { owner.forget(id); states.delete(id); lastAuto.delete(id); }
  };
}

module.exports = { createPasse, describe, pageClaim, QUERY, AUTO_RETRY_MS, REMIND_HOUR };
