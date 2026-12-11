const { decidir } = require('./torre-escolha');
const { script } = require('./torre-escolha-dom');
const labels = { aoe: 'AoE 3×3', cura: 'cura da equipe', reviver: 'reviver um caído', dano: 'mais dano', defesa: 'menos dano recebido' };
const reasons = new Set(['origem','documento','painel','interação humana','fila de recompensas','interação ou documento alterado',
  'painel trocado','painel fora do topo','andar divergente','tipo divergente','prazo divergente','seleção inicial alterada',
  'opção inválida','opção ambígua','alvo inválido','alvo ausente ou coberto']);
function createChoiceRunner({ enabled, run, remember, changed, now = Date.now, random = Math.random,
  later = (fn, ms) => setTimeout(fn, ms) }) {
  const slots = new Map();
  let serial = 0;
  const fresh = () => ({ outside: false, floor: null, principal: null, lock: null, seen: new Set(), token: null, status: '', aoe: new Set() });
  const get = i => { if (!slots.has(i)) slots.set(i, fresh()); return slots.get(i); };
  const report = (i, a, text) => { a.status = text; remember(i, text); changed(); };
  function observe(i, g) {
    if (!enabled(i)) return;
    const a = get(i), s = g.choiceWindow();
    if (!s.online) { slots.delete(i); return; }
    if (!s.inside) {
      if (a.floor !== null) { const b = fresh(); b.status = a.status; slots.set(i, b); }
      get(i).outside = s.outside; return;
    }
    if (a.floor !== s.andar) {
      if (a.floor === null && a.outside && s.andar === 1 && !s.pending) {
        a.principal = g.activeId();
        a.installed = run(i, script('instalar')).then(v => v === 'ok', () => false);
      }
      a.token = null;
      if (a.lock !== null && s.andar > a.lock) a.lock = null;
      a.floor = s.andar; a.outside = false;
    }
    if (!s.pending) { a.token = null; return; }
    a.lock = s.andar;
    const k = s.andar + ':' + s.ate;
    if (a.seen.has(k)) return;
    a.seen.add(k);
    a.token = ++serial;
    const token = a.token;
    const current = () => {
      const t = g.choiceWindow();
      return slots.get(i) === a && enabled(i) && a.token === token && t.online && t.inside && t.pending &&
        t.andar === s.andar && t.ate === s.ate && t.tipo === s.tipo;
    };
    const skip = reason => { if (current()) report(i, a, 'Deixou o padrão: ' + reason); };
    const input = () => {
      const data = g.choicePolicyInput(a.principal);
      if (Array.isArray(data?.equipe)) return { ...data, equipe: data.equipe.map(p =>
        p?.temAoE === false && a.aoe.has(p.id) ? { ...p, temAoE: true } : p) };
      return data;
    };
    const left = clock => clock ? s.ate - now() - clock.offset - clock.error : -Infinity;
    const delay = 2000 + Math.floor(Math.min(0.999999, Math.max(0, random())) * 2000);
    async function attempt() {
      if (!a.principal || !await a.installed) return skip('principal ou documento não identificado');
      if (!current()) return;
      let clock = g.choiceClock();
      if (!clock || left(clock) < delay + 3000) return skip('relógio ou prazo insuficiente');
      const held = await run(i, script('esperar', { token, timeout: Math.min(30000, left(clock) - delay - 3000 + 1) }));
      if (!current()) return;
      if (held !== 'ok') return skip(reasons.has(held) ? held : 'painel não confirmado');
      if (left(g.choiceClock()) < delay + 3000) return skip('prazo insuficiente após loot');
      const first = decidir(input());
      if (first.opcao === 'padrao') return skip(first.motivo);
      later(async () => {
        if (!current()) return;
        clock = g.choiceClock();
        if (!clock || left(clock) < 3000) return skip('prazo insuficiente');
        const decision = decidir(input());
        if (decision.opcao !== first.opcao || decision.alvoId !== first.alvoId) return skip('decisão mudou');
        let result;
        try { result = await run(i, script('agir', { token, andar: s.andar, tipo: s.tipo, ate: s.ate,
          ...clock, sent: now(), op: decision.opcao, id: decision.alvoId })); } catch { result = 'incerta'; }
        if (slots.get(i) !== a) return;
        if (result === 'incerta' || result === 'ok') {
          if (decision.opcao === 'aoe') a.aoe.add(decision.alvoId);
          report(i, a, result === 'ok' ? 'Escolheu: ' + labels[decision.opcao] : 'Seleção marcada; confirmação não verificada');
        } else skip(reasons.has(result) ? result : 'janela não confirmada');
      }, delay);
    }
    void attempt().catch(() => skip('leitura indisponível'));
  }
  return { observe, forget: i => slots.delete(i), status: i => slots.get(i)?.status ?? '',
    blocked: i => slots.get(i)?.lock != null };
}
module.exports = { createChoiceRunner };
