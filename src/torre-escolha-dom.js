// Serializado no documento do jogo. Somente "esperar" retorna Promise; agir é síncrono.
function pageChoice(mode, p) {
  if (location.origin !== 'https://pokeidle.io' || !['/app', '/app/'].includes(location.pathname)) return 'origem';
  const selector = '#recompensa.rc-torre-escolha[aria-hidden="false"]:not(.hidden)';
  const artSelector = '#rc-arte .trr-esc';
  const key = Symbol.for('pokeidle.multi.choice.v1');
  let state = window[key];
  if (mode === 'instalar') {
    if (state) return 'ok';
    state = window[key] = { touched: new WeakSet(), held: null };
    state.interactions = 0;
    const touch = () => {
      state.interactions++;
      const art = document.querySelector(selector)?.querySelector(artSelector);
      if (art) state.touched.add(art);
      if (state.held) state.held.cancelled = true;
    };
    touch(); // nunca assumir controle de uma janela já aberta
    for (const e of ['pointerdown','keydown','click','input','wheel'])
      document.addEventListener(e, ev => { if (ev.isTrusted) touch(); }, true);
    return 'ok';
  }
  if (!state) return 'documento';
  if (mode === 'esperar') {
    const root = document.querySelector('#recompensa');
    if (!root) return 'painel';
    return new Promise(resolve => {
      const initialInteractions = state.interactions;
      const done = v => { obs.disconnect(); clearTimeout(timer); resolve(v); };
      const check = () => {
        if (!root.matches(selector)) return;
        const art = root.querySelector(artSelector);
        if (!art) return;
        state.held = { token: p.token, art, cancelled: state.touched.has(art) || state.interactions !== initialInteractions };
        done(state.held.cancelled ? 'interação humana' : 'ok');
      };
      const obs = new MutationObserver(check);
      const timer = setTimeout(() => done('fila de recompensas'), p.timeout);
      obs.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-hidden','class'] });
      check();
    });
  }
  const held = state.held;
  state.held = null; // consumir antes de qualquer efeito, mesmo se houver exceção
  if (!held || held.cancelled || held.token !== p.token) return 'interação ou documento alterado';
  const one = (el, s) => { const all = el.querySelectorAll(s); return all.length === 1 ? all[0] : null; };
  const root = one(document, selector), art = root && one(root, artSelector);
  if (!art || art !== held.art || state.touched.has(art)) return 'painel trocado';
  const top = el => {
    if (!el || el.disabled || !el.getClientRects().length || getComputedStyle(el).visibility !== 'visible') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  };
  const ok = one(root, 'button#rc-ok');
  if (!top(ok)) return 'painel fora do topo';
  const floor = one(root, '#rc-lead')?.textContent?.match(/^(?:Chefe derrotado! |Boss defeated! |¡Jefe derrotado! )?(?:Andar (\d+) limpo|Floor (\d+) cleared|Piso (\d+) limpio)$/i);
  if (!floor || Number(floor[1] || floor[2] || floor[3]) !== p.andar) return 'andar divergente';
  const boss = art.classList.contains('trr-esc-chefe'), common = art.classList.contains('trr-esc-comum');
  if (boss === common || (boss ? 'chefe' : 'comum') !== p.tipo) return 'tipo divergente';
  const time = Date.now(), ms = p.ate - (time + p.offset);
  const secs = one(root, '.trr-esc-prazo')?.textContent?.match(/^[^;:\d]*(\d{1,2})\s+s;/);
  if (time < p.sent || time - p.sent > 750 || !secs || ms - p.error < 3000 || Math.abs(+secs[1] - Math.ceil(ms / 1000)) > 2) return 'prazo divergente';
  const def = boss ? 'cura' : 'dano';
  const card = op => one(art, '.trr-esc-op[data-op="' + op + '"]');
  const pressed = () => one(art, 'button[aria-pressed="true"]');
  const selected = () => one(art, '.trr-esc-op.sel');
  const defCard = card(def), initial = defCard && one(defCard, 'button.trr-esc-bt');
  if (!initial || selected() !== defCard || pressed() !== initial || art.querySelector('.trr-esc-pk.sel')) return 'seleção inicial alterada';
  if (!(boss ? ['cura','aoe','reviver'] : ['dano','defesa']).includes(p.op)) return 'opção inválida';
  const dst = card(p.op);
  if (!dst) return 'opção ambígua';
  const targeted = p.op === 'aoe' || p.op === 'reviver';
  if (targeted && !(Number.isSafeInteger(p.id) && p.id > 0)) return 'alvo inválido';
  const btn = one(dst, targeted ? 'button.trr-esc-pk[data-pk="' + p.id + '"]' : 'button.trr-esc-bt');
  if (!top(btn)) return 'alvo ausente ou coberto';
  // Nenhum await entre validar, marcar e confirmar. Handlers de click também podem
  // alterar o DOM sincronamente: nunca acionar o OK de um painel substituto.
  try {
    if (p.op !== def) {
      btn.click();
      if (one(document, selector) !== root || one(root, artSelector) !== art || one(root, 'button#rc-ok') !== ok ||
          !top(ok) || selected() !== dst || pressed() !== btn || (targeted && one(art, '.trr-esc-pk.sel') !== btn)) return 'incerta';
    }
    ok.click();
    return 'ok';
  } catch { return 'incerta'; }
}
const script = (mode, args = {}) => '(' + pageChoice.toString() + ')(' + JSON.stringify(mode) + ',' + JSON.stringify(args) + ')';
module.exports = { script, pageChoice };
