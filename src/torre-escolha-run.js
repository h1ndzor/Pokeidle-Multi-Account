const { decidir } = require('./torre-escolha');
const { script } = require('./torre-escolha-dom');
const labels = { aoe: 'AoE 3×3', cura: 'cura da equipe', reviver: 'reviver um caído', dano: 'mais dano', defesa: 'menos dano recebido' };
const reasons = new Set(['origem','documento','painel','interação humana','fila de recompensas','interação ou documento alterado',
  'painel trocado','painel fora do topo','andar divergente','tipo divergente','prazo divergente','seleção inicial alterada',
  'opção inválida','opção ambígua','alvo inválido','alvo ausente ou coberto']);
function createChoiceRunner({ enabled, run, remember, changed, warn = () => {}, now = Date.now, random = Math.random,
  later = (fn, ms) => setTimeout(fn, ms) }) {
  const slots = new Map();
  // Sobrevive à troca de documento, mas nunca à reinicialização do app.
  // Só motivos locais (DOM passa pela lista fechada acima); não usar exceções ou campos da página.
  const counts = new Map();
  function record(i, reason) {
    if (!counts.has(i)) counts.set(i, new Map());
    const row = counts.get(i);
    row.set(reason, (row.get(reason) ?? 0) + 1);
    try { warn(i, reason); } catch { /* Registro indisponível não altera a automação. */ }
  }
  function summary(i) {
    return Array.from(counts.get(i) ?? [], ([reason, n]) => reason + ': ' + n).join('; ') || 'nenhuma ocorrência';
  }
  function forget(i) {
    slots.get(i)?.cancel?.('conta, conexão ou página alterada');
    slots.delete(i);
  }
  let serial = 0;
  const fresh = () => ({ outside: false, floor: null, principal: null, lock: null, seen: new Set(), token: null, status: '', aoe: new Set() });
  const get = i => { if (!slots.has(i)) slots.set(i, fresh()); return slots.get(i); };
  const report = (i, a, text) => { a.status = text; remember(i, text); changed(); };
  function observe(i, g) {
    if (!enabled(i)) return;
    const a = get(i), s = g.choiceWindow();
    if (!s.online) { forget(i); return; }
    if (a.cancel && !a.matches(s)) a.cancel('janela encerrada ou alterada antes da ação');
    if (s.pending && !s.inside && !a.invalid) record(i, 'andar inválido ou fora da Torre');
    a.invalid = s.pending && !s.inside;
    if (!s.inside) {
      if (a.floor !== null) { const b = fresh(); b.status = a.status; b.invalid = a.invalid; slots.set(i, b); }
      get(i).outside = s.outside; return;
    }
    if (a.floor !== s.andar) {
      if (a.floor === null && a.outside && s.andar === 1 && !s.pending) {
        a.principal = g.activeId();
        a.installed = run(i, script('instalar')).then(v => v === 'ok' || v === 'origem' ? v : 'documento', () => 'documento');
      }
      a.token = null;
      if (a.lock !== null && s.andar > a.lock) a.lock = null;
      a.floor = s.andar; a.outside = false;
    }
    if (!s.pending) { a.token = null; return; }
    a.lock = s.andar;
    const k = s.andar + ':' + (Number.isSafeInteger(s.ate) ? s.ate : 'inválido');
    if (a.seen.has(k)) return;
    a.seen.add(k);
    a.token = ++serial;
    const token = a.token;
    const matches = t => t.online && t.inside && t.pending && t.andar === s.andar && t.ate === s.ate && t.tipo === s.tipo;
    a.matches = matches;
    const current = () => slots.get(i) === a && enabled(i) && a.token === token && matches(g.choiceWindow());
    const cancel = reason => {
      if (a.cancel !== cancel) return;
      a.cancel = null;
      record(i, reason);
    };
    a.cancel = cancel;
    const ready = () => {
      if (a.cancel === cancel && current()) return true;
      cancel('janela alterada ou automação suspensa');
      return false;
    };
    const skip = reason => {
      if (!ready()) return;
      cancel(reason);
      report(i, a, 'Deixou o padrão: ' + reason);
    };
    const noClock = () => skip(g.choiceClockIssue?.() || 'relógio sem calibração');
    const input = () => {
      const data = g.choicePolicyInput(a.principal);
      if (Array.isArray(data?.equipe)) return { ...data, equipe: data.equipe.map(p =>
        p?.temAoE === false && a.aoe.has(p.id) ? { ...p, temAoE: true } : p) };
      return data;
    };
    const left = clock => clock ? s.ate - now() - clock.offset - clock.error : -Infinity;
    const delay = 2000 + Math.floor(Math.min(0.999999, Math.max(0, random())) * 2000);
    async function attempt() {
      if (!a.installed) return skip('entrada no andar 1 não observada');
      if (!a.principal) return skip('principal não identificado na entrada');
      const installed = await a.installed;
      if (!ready()) return;
      if (installed !== 'ok') return skip(installed === 'origem' ? 'origem' : 'documento não identificado');
      if (!Number.isSafeInteger(s.ate) || s.ate <= 0) return skip('prazo inválido');
      let clock = g.choiceClock();
      if (!clock) return noClock();
      if (left(clock) < delay + 3000) return skip('prazo insuficiente antes do loot');
      const held = await run(i, script('esperar', { token, timeout: Math.min(30000, left(clock) - delay - 3000 + 1) }));
      if (!ready()) return;
      if (held !== 'ok') return skip(reasons.has(held) ? held : 'painel não confirmado');
      clock = g.choiceClock();
      if (!clock) return noClock();
      if (left(clock) < delay + 3000) return skip('prazo insuficiente após loot');
      const first = decidir(input());
      if (first.opcao === 'padrao') return skip(g.choicePolicyIssue?.(a.principal) || first.motivo);
      later(async () => {
        if (!ready()) return;
        clock = g.choiceClock();
        if (!clock) return noClock();
        if (left(clock) < 3000) return skip('prazo insuficiente');
        const decision = decidir(input());
        if (decision.opcao !== first.opcao || decision.alvoId !== first.alvoId) return skip('decisão mudou');
        a.cancel = null; // A partir daqui pode já ter marcado; não classificar como abstenção se o estado avançar.
        let result;
        try { result = await run(i, script('agir', { token, andar: s.andar, tipo: s.tipo, ate: s.ate,
          ...clock, sent: now(), op: decision.opcao, id: decision.alvoId })); } catch { result = 'incerta'; }
        if (slots.get(i) !== a) return;
        if (result === 'incerta' || result === 'ok') {
          if (result === 'incerta') record(i, 'ação com confirmação incerta');
          if (decision.opcao === 'aoe') a.aoe.add(decision.alvoId);
          report(i, a, result === 'ok' ? 'Escolheu: ' + labels[decision.opcao] : 'Seleção marcada; confirmação não verificada');
        } else {
          const reason = reasons.has(result) ? result : 'janela não confirmada';
          record(i, reason);
          if (current()) report(i, a, 'Deixou o padrão: ' + reason);
        }
      }, delay);
    }
    void attempt().catch(() => skip('leitura indisponível'));
  }
  // A sonda pode chegar antes do estado. Contar o sinal separado, sem iniciar nem cancelar tentativa.
  function panel(i, g, busy) {
    const s = g?.choiceWindow();
    if (busy) record(i, 'sonda: painel durante auto-hunt ocupada');
    else if (!s?.online) record(i, 'sonda: painel sem conexão confirmada');
    else if (!s.pending) record(i, 'sonda: painel sem escolha no estado naquele instante');
  }
  return { observe, forget, summary, panel, status: i => slots.get(i)?.status ?? '',
    blocked: i => slots.get(i)?.lock != null };
}
module.exports = { createChoiceRunner };
