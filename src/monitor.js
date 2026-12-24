// Acompanha o jogo de cada conta e cuida de: avisos de conta caída ou parada, alertas (shiny, P5, drops raros,
// compras do Sniper), resumo da sessão, lembretes (18h e voto), lives oficiais no ar e a recarga automática que
// devolve a memória que a página do jogo acumula com as horas, sem recarregar a conta ampliada.
//
// Fontes (ver game-watch.js): o depurador do Chromium em cada conta, só para LER os frames do WebSocket do jogo
// (Network.webSocketFrameReceived), e uma consulta curta à página a cada 20 s. Nada é enviado ao jogo por aqui (a troca
// automática da Torre, em torre-swap.js, é a única ação, e só quando ligada).
const { createGameState, PROBE, purchaseText } = require('./game-watch');

const { criarEstoque, painelDe } = require('./estoque-monitor');

const PROBE_MS = 20000;
const PACE_MIN = 30; // abates em 15 min na hora anterior: abaixo disso, o ritmo é baixo demais para comparar
const PACE_DROP = 0.4;
const PACE_EVERY_MS = 60 * 60000;
const isSlow = pace => Boolean(pace && pace.prev >= PACE_MIN && pace.last < pace.prev * PACE_DROP);
const MEMORY_MS = 60000;
const BATCH_MS = 4000; // eventos de uma conta em sequência viram uma notificação só
const RELOAD_GAP_MS = 3 * 60000; // entre duas recargas automáticas (uma conta por vez)
const MIN_UPTIME_MS = 20 * 60000; // conta recém-carregada não é recarregada de novo
const BASELINE_MS = 5 * 60000; // memória "de base" da conta, medida 5 min depois de carregar
const AFTER_RELOAD_MS = 3 * 60000; // conferência de que a conta voltou para a hunt
const VOTE_MS = 24 * 3600000;
const TIME_ZONE = 'America/Sao_Paulo';
const RECENT_MAX = 150; // avisos guardados em cada lista (jogo e Kick); a tela rola
const IMMEDIATE = new Set(['taken', 'alert']); // os outros problemas precisam aparecer em duas consultas seguidas

// Próximo horário "hora:00" no fuso do jogo (Brasília), em ms.
function nextDaily(hour, from = Date.now(), timeZone = TIME_ZONE) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(from)).map(p => [p.type, p.value]));
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  const offset = asUtc - Math.floor(from / 1000) * 1000;
  let target = Date.UTC(+parts.year, +parts.month - 1, +parts.day, hour, 0, 0) - offset;
  if (target <= from + 1000) target += 86400000;
  return target;
}

// Limite que dispara a recarga: o escolhido, ou 60% acima do que a conta usa logo depois de abrir (contas com
// muitos pokémon já começam maiores e não devem recarregar em ciclo).
const memoryLimit = (limitMb, baseline) => Math.max(limitMb, baseline ? Math.round(baseline * 1.6) : 0);

const PLACE_NAMES = { hunt: 'Caçando', centro: 'Centro Pokémon', casa: 'Casa', arena: 'Arena do Boss', torre: 'Torre Eterna',
  mistico: 'Místico', safari: 'Safari', login: 'Tela de login', outro: 'No jogo' };

// Resumo do estoque a cada 6 h: estoqueResumo(id) entrega o contrato do estoque-monitor.js
// (opt-in, último envio confirmado, tentativa pendente e destino); null = sem resumo nenhum.
function createMonitor({ discarded = () => {}, leitoresEstoque, estoqueResumo = () => null, ruleSample = () => [], ruleForget = () => {}, periodSample = () => {}, recordRare = () => {}, accounts, label, options, focused = () => null, saveVotes = () => {}, notify, reload, memory, changed, diagnose = () => {}, observe = () => {}, disconnect = () => {}, forward = () => {}, muted = () => false, now = Date.now,
  every = (fn, ms) => { const t = setInterval(fn, ms); t.unref?.(); return t; }, stop = clearInterval,
  at = (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; }, cancel = clearTimeout }) {
  const estoques = new Map();
  const games = new Map(); // conta -> createGameState()
  const debuggers = new Map(); // conta -> webContents com o depurador ligado
  const pending = new Map(); // conta -> { kind, count }: problema visto nas últimas consultas
  const active = new Map(); // conta -> problema confirmado { kind, text }
  const voteShown = new Map(); // conta -> voto disponível já avisado
  const lastVote = new Map(); // conta -> voto disponível na consulta anterior
  const loadedAt = new Map(), baseline = new Map(), lastMemory = new Map();
  const reloads = new Map(); // conta -> { at, mb, place, hunt, checked }
  const batches = new Map(); // conta -> { items, timer }
  const paceAlerted = new Map(); // conta -> quando avisou do ritmo caindo
  let votesPending = null; // { accounts: Set, timer }: votos disponíveis de várias contas viram um aviso só
  // Últimos avisos: os do jogo e os da Kick em listas separadas, para um não empurrar o outro para fora.
  const recent = [], recentKick = [];
  let lives = [], livesKnown = null, lastReloadAt = -Infinity, timers = [], dailyTimer = null;
  const probing = new Map(), readings = new Map();
  const readingSource = new WeakMap();

  const opt = () => options();
  const game = i => { if (!games.has(i)) games.set(i, createGameState({ now, discarded: (stats, expected) => discarded(i, stats, expected), record: key => recordRare(i, key) })); return games.get(i); };
  const allowed = type => opt().alerts !== false &&
    (type === 'liveEnded' || type === 'estoque' ? opt().notify?.[type] === true : opt().notify?.[type] !== false);

  // Um aviso de "Últimos avisos". Com `silenced`, o "Não incomodar" está valendo para ele (decisão de quem chama, em quiet-hours.js):
  // fica registrado com a marca e não sai do app.
  function record(account, type, text, silenced) {
    const list = type === 'kick' ? recentKick : recent;
    const item = { at: now(), account, type, text, ...(silenced ? { silenced: true } : {}) };
    list.unshift(item);
    if (list.length > RECENT_MAX) list.length = RECENT_MAX;
    return item;
  }
  function remember(account, type, text, localOnly = false, fixedTitle = false, confirmar, silencedKnown) {
    let silenced = false;
    if (!localOnly) {
      if (silencedKnown === true || silencedKnown === false) silenced = silencedKnown;
      else { try { silenced = muted(account, type) === true; } catch { /* Uma falha na decisão nunca segura o aviso. */ } }
    }
    const item = record(account, type, text, silenced);
    // Avisos no celular (cada tipo ligado ou não lá): os mesmos de "Últimos avisos". Com
    // `confirmar`, o resultado do envio volta para quem espera (hoje, só o resumo do estoque):
    // silenciado, recusado ou falha confirmam false; serviço aceitou o pedido (HTTP 2xx), true.
    if (localOnly || silenced) { if (typeof confirmar === 'function') confirmar(false); return item; }
    try { forward({ account, type, text, ...(fixedTitle ? {fixedTitle:true} : {}), ...(typeof confirmar === 'function' ? { confirmar } : {}) }, item.at); }
    catch { if (typeof confirmar === 'function') confirmar(false); /* O envio nunca atrapalha o monitor. */ }
    return item;
  }
  function lerEstoque(id, state) {
    if (!estoques.has(id)) estoques.set(id, criarEstoque(leitoresEstoque));
    const ligado = allowed('estoque') || opt().remote?.types?.estoque === true;
    // Contrato do resumo de 6 h (estoque-resumo.js): o destino e o Não incomodar são
    // consultados só quando o resumo pode sair (opt-in, dado fresco e período vencido).
    // Falha ao decidir o silêncio ou o destino adia a tentativa, sem marcar pendência.
    const base = estoqueResumo(id);
    let resumo = null;
    if (base) {
      resumo = { ...base,
        silenciado: () => { try { return muted(id, 'estoqueResumo') === true; } catch { return true; } },
        destinoOk: () => { try { return base.destinoOk ? base.destinoOk() !== false : true; } catch { return false; } } };
    }
    const instancia = estoques.get(id);
    const mensagens = instancia.ler(state.entradaEstoque(), now(), ligado, resumo);
    const token = instancia.tentativaResumo?.() ?? null;
    for (const mensagem of mensagens) {
      // O resumo periódico ("Estoque — …") é um tipo próprio: só no celular e na Atividade, sem notificação no Windows.
      const doResumo = mensagem.startsWith('Estoque — ');
      const text = 'Conta ' + (id + 1) + ': ' + mensagem;
      // A confirmação do resumo usa o contrato por conta (estoque-resumo.js), fora da
      // instância descartável do jogo: aceito pelo serviço grava o último envio; falha vira retentativa.
      const item = remember(id, doResumo ? 'estoqueResumo' : 'estoque', text, false, true,
        doResumo && token !== null && typeof base?.confirmar === 'function' ? ok => {
          try { base.confirmar(token, ok === true, now()); } catch { /* A gravação registra o próprio erro. */ }
        } : undefined, doResumo ? false : undefined);
      if (!doResumo && !item.silenced && allowed('estoque')) notify({ title: 'PokeIdle Multi', body: text, account: id });
    }
  }

  function evaluateRules(id,wc,data) {
    for (const {type,text} of ruleSample(id,wc,data)) {
      const entry = remember(id,type,text,false,true);
      if (!entry.silenced && allowed(type)) notify({title:'Conta '+(id+1),body:text,account:id});
    }
  }
  // Notificação já agrupada: até 4 linhas por conta a cada BATCH_MS. O aviso silenciado fica de fora da notificação.
  function push(i, type, text) {
    const item = remember(i, type, text);
    if (!allowed(type) || item.silenced) return;
    if (i === null) { notify({ title: 'PokeIdle Multi', body: text }); return; }
    let batch = batches.get(i);
    if (!batch) {
      batch = { items: [], timer: at(() => {
        batches.delete(i);
        const extra = batch.items.length > 4 ? `\n+${batch.items.length - 4} outros avisos` : '';
        notify({ title: label(i), body: batch.items.slice(0, 4).join('\n') + extra, account: i });
      }, BATCH_MS) };
      batches.set(i, batch);
    }
    batch.items.push(text);
  }

  function attach(i, wc) {
    detach(i);
    const state = game(i);
    state.reset();
    const dbg = wc.debugger;
    try { if (!dbg.isAttached()) dbg.attach('1.3'); } catch { return false; } // DevTools aberto: a conta fica sem vigia
    debuggers.set(i, wc);
    let socketId = null;
    const ignored = new Set();
    const gameHost = url => {
      try {
        const host = new URL(url).hostname;
        return /(^|\.)pokeidle\.io$/i.test(host) || host === new URL(wc.getURL()).hostname;
      } catch { return false; }
    };
    const adopt = id => { if (socketId !== id && !ignored.has(id)) { socketId = id; disconnect(i); state.socketOpened(); } };
    const onMessage = (_event, method, params) => {
      if (method === 'Network.webSocketFrameReceived') {
        if (params?.response?.opcode !== 1) return;
        // Um socket já aberto quando o vigia ligou é adotado pelo primeiro frame do jogo.
        if (!socketId && !ignored.has(params.requestId) && String(params.response.payloadData).startsWith('{"t":')) adopt(params.requestId);
        if (params.requestId !== socketId) return;
        for (const e of state.onFrame(params.response.payloadData)) { push(i, e.type, e.text); if (e.type === 'drop') evaluateRules(i,wc,{drop:true}); }
        try { observe(i, state); } catch { /* Um erro na Torre não pode parar o vigia. */ }
      } else if (method === 'Network.webSocketCreated') {
        if (gameHost(params?.url)) adopt(params.requestId); else ignored.add(params?.requestId);
      } else if (method === 'Network.webSocketWillSendHandshakeRequest') {
        if (params.requestId === socketId) state.choiceHandshake(params.wallTime * 1000);
      } else if (method === 'Network.webSocketHandshakeResponseReceived') {
        if (!socketId) adopt(params?.requestId);
      } else if (method === 'Network.webSocketClosed') {
        if (params?.requestId === socketId) { socketId = null; state.socketClosed(); disconnect(i); }
      }
    };
    dbg.on('message', onMessage);
    dbg.once('detach', () => { dbg.removeListener('message', onMessage); if (debuggers.get(i) === wc) { debuggers.delete(i); state.socketClosed(); disconnect(i); } });
    // Buffers mínimos: só os frames interessam, não o corpo das respostas HTTP.
    Promise.resolve(dbg.sendCommand('Network.enable', { maxTotalBufferSize: 1048576, maxResourceBufferSize: 262144, maxPostDataSize: 0 })).catch(() => {});
    return true;
  }
  function detach(i) {
    const wc = debuggers.get(i);
    debuggers.delete(i);
    try { if (wc && !wc.isDestroyed() && wc.debugger.isAttached()) wc.debugger.detach(); } catch { /* Já desligado. */ }
  }

  function checkProblem(id, state) {
    const problem = state.problem();
    const kind = problem?.kind ?? null;
    const seen = pending.get(id);
    const count = seen?.kind === kind ? seen.count + 1 : 1;
    pending.set(id, { kind, count });
    if (!problem) { active.delete(id); return; }
    if (!IMMEDIATE.has(kind) && count < 2) return;
    const previous = active.get(id);
    active.set(id, problem);
    if (previous?.kind !== kind) {
      const item = remember(id, 'quedas', problem.text);
      if (!item.silenced && allowed('quedas')) notify({ title: `${label(id)} precisa de atenção`, body: problem.text, account: id });
    }
  }

  // Ritmo de abates caiu para menos de 40% da hora anterior (sem a conta ter parado de vez): um aviso por hora.
  function checkPace(id, state) {
    const pace = state.pace?.();
    if (!isSlow(pace) || active.has(id)) return;
    if (now() - (paceAlerted.get(id) ?? -Infinity) < PACE_EVERY_MS) return;
    paceAlerted.set(id, now());
    push(id, 'lenta', `📉 Ritmo caiu: ${pace.last} abates nos últimos 15 min (antes, uns ${pace.prev}).`);
  }

  function checkVote(id, state) {
    const vote = state.vote();
    const votes = opt().votedAt;
    if (vote && !voteShown.get(id)) { voteShown.set(id, true); voteAvailable(id, '🗳 Voto disponível no IdleHub'); }
    if (!vote && lastVote.get(id) === true && Array.isArray(votes)) { votes[id] = now(); voteShown.set(id, false); saveVotes(); }
    if (Array.isArray(votes) && votes[id] && now() - votes[id] >= VOTE_MS) {
      votes[id] = 0; voteShown.set(id, true); saveVotes();
      voteAvailable(id, '🗳 Voto liberado de novo no IdleHub (24 h desde o último)');
    }
    lastVote.set(id, vote);
  }

  function voteAvailable(id, text) {
    if (remember(id, 'reminders', `${text}.`).silenced) return; // Silenciado: não entra no aviso do grupo.
    if (!votesPending) {
      const pending = { accounts: new Set(), text, timer: at(() => {
        votesPending = null;
        const names = [...pending.accounts].sort((a, b) => a - b).map(label);
        if (allowed('reminders')) notify({ title: 'PokeIdle Multi', body: `${pending.text}: ${names.join(', ')}.`, account: pending.accounts.size === 1 ? [...pending.accounts][0] : null });
      }, BATCH_MS) };
      votesPending = pending;
    }
    votesPending.accounts.add(id);
  }

  function checkReload(id, state) {
    const info = reloads.get(id);
    if (!info || info.checked || now() - info.at < AFTER_RELOAD_MS) return;
    info.checked = true;
    if (info.place !== 'hunt') return;
    if (state.place() === 'hunt') remember(id, 'memoria', `Voltou para a hunt depois da recarga (${info.mb} MB liberados).`);
    else push(id, 'quedas', `Recarregada para liberar memória, mas não voltou para a hunt${info.hunt ? ` ${info.hunt}` : ''}. Confira a conta.`);
  }

  async function probeAll() {
    function report(id, status) {
      if (readings.get(id) !== status) { readings.set(id, status); diagnose(id, status); }
    }
    await Promise.all(accounts().map(async ({ id, wc, document }) => {
      if (probing.get(id) === wc) { report(id, 'consulta pendente'); evaluateRules(id,wc,{missing:true}); return; }
      probing.set(id, wc);
      const current = () => probing.get(id) === wc;
      try {
        const connection = games.get(id)?.connectionId();
        const result = await wc.executeJavaScript(PROBE, false);
        if (!current()) return;
        report(id, !result?.inGame ? 'fora do jogo' : !result.session ? 'sem sessão de caça' : 'sessão disponível');
        const state = game(id);
        state.setProbe(result);
        if (result && typeof result === 'object' && typeof result.inGame === 'boolean')
          readingSource.set(state, { wc, document, connection });
        else readingSource.delete(state);
        lerEstoque(id, state);
        evaluateRules(id,wc,{...(result?.inGame ? state.summary() : {}),missing:!result?.inGame});
        periodSample(id,result,wc);
        for (const p of Array.isArray(result?.purchases) ? result.purchases.slice(0, 20) : []) push(id, 'sniper', purchaseText(p));
        checkProblem(id, state);
        checkPace(id, state);
        checkVote(id, state);
        checkReload(id, state);
        updateLives();
        changed();
      } catch { if (current()) { readingSource.delete(games.get(id)); report(id, 'consulta falhou'); evaluateRules(id,wc,{missing:true}); } }
      finally { if (current()) probing.delete(id); }
    }));
  }

  // A mesma conexão precisa ter visto o canal ao vivo e depois fora do ar.
  // Várias contas podem receber a mudança em consultas diferentes.
  let previousLive = new Map();
  function updateEnded(sources) {
    const { notify, remote } = opt();
    if (notify?.liveEnded !== true && remote?.types?.liveEnded !== true) {
      previousLive.clear();
      return;
    }
    const next = new Map(), online = new Set(), ended = new Set();
    for (const { id } of sources) {
      const signals = game(id).liveSignals();
      if (!signals) continue;
      const { connection, online: current, offline } = signals;
      next.set(connection, current);
      for (const key of current) online.add(key);
      for (const key of offline) if (previousLive.get(connection)?.has(key)) ended.add(key);
    }
    previousLive = next;
    for (const key of ended) {
      if (online.has(key)) continue;
      const platform = key.startsWith('kick:') ? 'Kick' : 'Twitch';
      push(null, 'liveEnded', '🎥 Uma live oficial do PokeIdle terminou na ' + platform + '.');
    }
  }

  function updateLives() {
    const seen = new Map();
    let known = false;
    const sources = accounts();
    updateEnded(sources);
    for (const { id } of sources) {
      const { twitch, kick } = game(id).lives();
      if (twitch || kick) known = true;
      for (const c of twitch ?? []) if (!seen.has(`twitch:${c.name}`)) seen.set(`twitch:${c.name}`, { platform: 'twitch', ...c });
      for (const c of kick ?? []) if (!seen.has(`kick:${c.name}`)) seen.set(`kick:${c.name}`, { platform: 'kick', ...c });
    }
    if (!known) return;
    if (livesKnown) {
      for (const [key, live] of seen) {
        if (!livesKnown.has(key)) push(null, 'lives', `🎥 ${live.name} entrou ao vivo na ${live.platform === 'kick' ? 'Kick' : 'Twitch'} (live oficial do PokeIdle).`);
      }
    }
    livesKnown = new Set(seen.keys());
    lives = [...seen.values()].sort((a, b) => b.viewers - a.viewers);
  }

  function checkMemory() {
    let sample;
    try { sample = memory(); } catch { return; }
    for (const { id } of accounts()) {
      const mb = sample.get(id);
      if (!Number.isFinite(mb) || mb < 0) { lastMemory.delete(id); continue; }
      lastMemory.set(id, Math.round(mb));
      if (!baseline.has(id) && now() - (loadedAt.get(id) ?? now()) >= BASELINE_MS) baseline.set(id, Math.round(mb));
    }
    const settings = opt().memory;
    if (!settings?.enabled || now() - lastReloadAt < RELOAD_GAP_MS) return;
    // A conta ampliada espera sair do foco, sem consumir o intervalo entre recargas.
    const candidates = [];
    for (const { id } of accounts()) {
      if (id === focused()) continue;
      const mb = lastMemory.get(id);
      if (mb == null) continue;
      const age = now() - (loadedAt.get(id) ?? now());
      const tooBig = mb != null && mb > memoryLimit(settings.limitMb, baseline.get(id));
      const tooOld = settings.hours > 0 && age > settings.hours * 3600000;
      if ((tooBig || tooOld) && age > MIN_UPTIME_MS && game(id).safeToReload()) candidates.push({ id, mb: mb ?? 0, tooBig });
    }
    if (!candidates.length) return;
    candidates.sort((a, b) => b.mb - a.mb);
    const pick = candidates[0], state = game(pick.id);
    lastReloadAt = now();
    reloads.set(pick.id, { at: now(), mb: pick.mb, place: state.place(), hunt: state.hunt(), checked: false });
    const interval = settings.hours < 1 ? `${settings.hours * 60} min` : `${settings.hours} h`;
    const reason = pick.tooBig ? `Recarregada para liberar memória (${pick.mb} MB).` : `Recarregada após ${interval} aberta, para liberar memória.`;
    remember(pick.id, 'memoria', reason);
    reload(pick.id, reason);
    changed();
  }

  function scheduleDaily() {
    if (dailyTimer) cancel(dailyTimer);
    dailyTimer = at(() => {
      push(null, 'reminders', '⏰ 18h: a Torre Eterna renovou (tentativa nova) e o prêmio do Boss trocou.');
      changed();
      scheduleDaily();
    }, Math.max(1000, nextDaily(18, now()) - now()));
  }

  return {
    start() {
      timers = [every(() => { void probeAll(); }, PROBE_MS), every(checkMemory, MEMORY_MS)];
      scheduleDaily();
    },
    stopAll() {
      probing.clear(); readings.clear();
      timers.forEach(stop); timers = [];
      if (dailyTimer) cancel(dailyTimer);
      dailyTimer = null;
      for (const batch of batches.values()) cancel(batch.timer);
      batches.clear();
      if (votesPending) cancel(votesPending.timer);
      votesPending = null;
      for (const i of [...debuggers.keys()]) detach(i);
    },
    attach,
    detach,
    watching: i => debuggers.has(i),
    pageLoaded(i, wc) {
      loadedAt.set(i, now()); baseline.delete(i);
      if (wc && !debuggers.has(i)) attach(i, wc); // o depurador cai junto com um processo interrompido
    },
    forget(i) {
      ruleForget(i);
      probing.delete(i); readings.delete(i);
      paceAlerted.delete(i);
      detach(i);
      for (const map of [games, estoques, pending, active, voteShown, lastVote, loadedAt, baseline, lastMemory, reloads]) map.delete(i);
      const batch = batches.get(i); if (batch) { cancel(batch.timer); batches.delete(i); }
      changed();
    },
    probeAll,
    checkMemory,
    // Eventos internos do vigia de memória: Atividade e Windows, nunca encaminhar ao celular.
    liveMemory(text) {
      const windows = opt().notify?.lives === true && allowed('lives');
      const silenced = windows && muted(null, 'lives') === true;
      record(null, 'lives', text, silenced);
      if (windows && !silenced) notify({ title: 'PokeIdle Multi', body: text });
      changed();
    },
    localNote: (i, type, text) => { remember(i, type, text, true); changed(); },
    // Aviso de fora do jogo (saúde da página) que o "Não incomodar" segurou, decidido por quem chama: fica só na lista, marcado como silenciado.
    held: (i, type, text) => { record(i, type, text, true); changed(); },
    note: (i, type, text) => { remember(i, type, text); changed(); },
    // Aviso com notificação (respeita a opção do tipo nos alertas).
    alert: (i, type, text) => { push(i, type, text); changed(); },
    // Lembrete com notificação (respeita "Lembretes" nos alertas). Uma conta só: o clique abre a conta.
    remind: (text, ids = []) => { push(ids.length === 1 ? ids[0] : null, 'reminders', text); changed(); },
    // Uma consulta iniciada no documento ou socket anterior não vale no novo.
    currentReading(i, wc, document, state) {
      const source = readingSource.get(state);
      return !!source && games.get(i) === state && debuggers.get(i) === wc &&
        source.wc === wc && source.document === document && source.connection === state.connectionId();
    },
    problemOf: i => active.get(i) ?? null,
    safeToHibernate: i => debuggers.has(i) && games.get(i)?.safeToHibernate() === true,
    accountState(i) {
      const g = games.get(i);
      if (!g) return null;
      const place = g.place(), settings = opt().memory;
      const estoque = estoques.get(i)?.painel(g.entradaEstoque(), now()) ?? painelDe(null);
      return { estoque, nick: g.nick(), place, placeName: place ? PLACE_NAMES[place] : '', hunt: g.hunt(), summary: g.summary(), vote: g.vote(),
        slow: isSlow(g.pace?.()), problem: active.get(i)?.text ?? null, memory: lastMemory.get(i) ?? null,
        memoryLimit: settings ? memoryLimit(settings.limitMb, baseline.get(i)) : null,
        reload: reloads.get(i) ? { at: reloads.get(i).at, mb: reloads.get(i).mb } : null, watching: debuggers.has(i), stats: g.stats() };
    },
    state: () => ({ lives: lives.map(l => ({ ...l })), livesKnown: Boolean(livesKnown), recent: recent.map(r => ({ ...r })), recentKick: recentKick.map(r => ({ ...r })), nextDaily: nextDaily(18, now()) })
  };
}

module.exports = { createMonitor, nextDaily, memoryLimit, PLACE_NAMES };
