// Torre Eterna diária: lembrete e entrada automática (opção por conta).
//
// A Torre tem uma entrada por dia (renova às 18:00 de Brasília), custa Boss Tokens conforme o andar escolhido e a
// entrada é pelo Centro Pokémon. Com a entrada automática ligada, o app faz o que a pessoa faria, pelos mesmos botões
// do jogo: confere a Torre (abre a janela dela), sai da hunt para o Centro, cura a equipe com a enfermeira, escolhe o
// andar, clica em "Entrar na Torre" e confirma. A troca automática de pokémon (torre-swap) cuida dos andares. Quando a
// subida termina, cura de novo e volta para a hunt em que a conta estava (recarregando a página com ?hunt=, o atalho
// que o próprio jogo aceita). Nada é enviado direto ao servidor.

const { torreDayKey, hourOf, nextTorreReset } = require('./game-clock');

const TICK_RETRY_MS = 10 * 60000; // depois de uma tentativa que não deu, espera isso para tentar de novo
const NO_TOKENS_RETRY_MS = 60 * 60000;
const START_AFTER_RESET_MS = 5 * 60000; // dá um tempo depois da renovação das 18:00
const STOP_BEFORE_RESET_MS = 30 * 60000; // o próprio jogo pede confirmação nos 30 min antes da renovação
const REMIND_HOUR = 16; // lembrete padrão: 2 h antes da renovação
const ENTRY_HOUR = 18; // entrada padrão: logo depois da renovação (18h05)
const AUTO_GRACE_MS = 15 * 60000; // com a entrada automática ligada, o lembrete espera ela tentar
const HOUR_MS = 3600000;
const BACK_DELAY_MS = 8000; // espera a tela de recompensa do fim da subida
const BACK_TIMEOUT_MS = 3 * 60000;
const TARGETS = [10, 20, 30, 40, 50, 60, 100];
const PLACE_NAMES = { arena: 'na arena do Boss', torre: 'na Torre', safari: 'no Safari', mistico: 'no Místico', casa: 'em casa', login: 'na tela de login', outro: 'fora da hunt' };

// ---- Scripts que rodam dentro da página do jogo (precisam ser autocontidos) ----

// Abre a janela da Torre (se nenhuma outra janela do jogo estiver aberta), lê o estado da entrada de hoje e fecha.
async function pageTorreCheck() {
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const $ = selector => document.querySelector(selector);
  const waitFor = async (test, ms) => { const end = Date.now() + ms; let v = test(); while (!v && Date.now() < end) { await sleep(100); v = test(); } return v; };
  const opener = $('button[data-modal="torre"]');
  const app = $('#app');
  if (!opener || (app && app.classList.contains('hidden'))) return { status: 'fora' };
  if (opener.classList.contains('hidden')) return { status: 'fechada' };
  const openModal = () => { const m = $('#modal'); return !m || m.classList.contains('hidden') ? null : ($('#modal .modal-caixa')?.dataset?.modal || 'outro'); };
  const before = openModal();
  if (before && before !== 'torre') return { status: 'ocupada', modal: before };
  if (before !== 'torre') opener.click();
  const box = await waitFor(() => { const el = $('#trr-janela .trr-j-estado'); return el && !el.classList.contains('carregando') ? el : null; }, 6000);
  const status = box ? (['livre', 'usada', 'curso', 'fechada'].find(c => box.classList.contains(c)) || 'carregando') : 'carregando';
  const affordable = [...document.querySelectorAll('#trr-janela [data-trr-alvo]')].filter(b => !b.classList.contains('sem')).map(b => Number(b.dataset.trrAlvo)).filter(Number.isFinite);
  const tokens = Number(($('#trr-janela .trr-j-entrada .trr-j-topo em')?.textContent || '').replace(/\D/g, '')) || 0;
  if (before !== 'torre' && openModal() === 'torre') $('#modal-fechar')?.click();
  return { status, affordable, tokens };
}

// Sai da hunt para o Centro Pokémon pelo botão do jogo (espera o tempo de combate que o jogo exige).
async function pageGoCenter() {
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const $ = selector => document.querySelector(selector);
  const pick = () => { const eco = $('#eco-ir-centro'); return eco && !eco.classList.contains('hidden') ? eco : $('#ir-centro'); };
  const end = Date.now() + 30000;
  let button = pick();
  while ((!button || button.disabled) && Date.now() < end) { await sleep(250); button = pick(); }
  if (!button || button.disabled) return { ok: false };
  button.click();
  return { ok: true };
}

// Cura a equipe com a enfermeira do Centro.
const HEAL = "(() => { const eco = document.querySelector('#eco-curar'); const b = eco && !eco.classList.contains('hidden') ? eco : document.querySelector('#centro-curar'); if (!b) return false; b.click(); return true; })()";

// Escolhe o andar, clica em "Entrar na Torre" e confirma na caixa do jogo ("Entrar na Torre?").
async function pageTorreEnter(alvo) {
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const $ = selector => document.querySelector(selector);
  const waitFor = async (test, ms) => { const end = Date.now() + ms; let v = test(); while (!v && Date.now() < end) { await sleep(100); v = test(); } return v; };
  const opener = $('button[data-modal="torre"]');
  if (!opener) return { ok: false, step: 'botão da Torre' };
  const confirmBox = $('#confirmar');
  if (confirmBox && !confirmBox.classList.contains('hidden')) return { ok: false, step: 'outra confirmação aberta' };
  const openModal = () => { const m = $('#modal'); return !m || m.classList.contains('hidden') ? null : ($('#modal .modal-caixa')?.dataset?.modal || 'outro'); };
  const before = openModal();
  if (before && before !== 'torre') return { ok: false, step: 'janela do jogo aberta' };
  if (before !== 'torre') opener.click();
  const close = () => { if (openModal() === 'torre') $('#modal-fechar')?.click(); };
  const free = await waitFor(() => $('#trr-janela .trr-j-estado.livre'), 6000);
  if (!free) { close(); return { ok: false, step: 'entrada de hoje não está livre' }; }
  const target = $(`#trr-janela [data-trr-alvo="${alvo}"]`);
  if (!target) { close(); return { ok: false, step: 'andar' }; }
  target.click();
  const enter = await waitFor(() => {
    const b = $('#trr-entrar');
    return b && !b.disabled && $(`#trr-janela [data-trr-alvo="${alvo}"]`)?.classList.contains('on') ? b : null;
  }, 3000);
  if (!enter) { close(); return { ok: false, step: 'botão Entrar' }; }
  enter.click();
  const yes = await waitFor(() => {
    const box = $('#confirmar'), sim = $('#confirmar-sim');
    return box && !box.classList.contains('hidden') && sim && !sim.disabled && /torre|tower/i.test($('#confirmar-titulo')?.textContent || '') ? sim : null;
  }, 4000);
  if (!yes) { close(); return { ok: false, step: 'confirmação' }; }
  yes.click();
  await sleep(1500);
  close();
  return { ok: true };
}

// Fecha as telas de recompensa da Torre (drops de cada chefe e o resumo do fim) e devolve os itens que caíram.
async function pageDismissTorreRewards() {
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const $ = selector => document.querySelector(selector);
  const drops = [];
  let closed = 0, idle = 0;
  for (let i = 0; i < 20 && idle < 2; i++) {
    const loot = $('#boss-loot');
    if (loot && !loot.classList.contains('hidden') && loot.dataset.torre) {
      for (const d of loot.querySelectorAll('.boss-loot-drop.trr-caiu')) { const name = (d.getAttribute('title') || '').split(' · ')[0].trim(); if (name) drops.push(name); }
      $('#boss-loot-ok')?.click(); closed++; idle = 0; await sleep(800); continue;
    }
    const reward = $('#recompensa');
    if (reward && !reward.classList.contains('hidden') && reward.classList.contains('rc-torre')) { $('#rc-ok')?.click(); closed++; idle = 0; await sleep(800); continue; }
    idle++;
    await sleep(1500);
  }
  return { closed, drops };
}

const STRIP_HUNT_PARAM = "(() => { if (!/[?&]hunt=/.test(location.search)) return false; history.replaceState(history.state, '', location.pathname + location.hash); return true; })()";

// Horário escolhido (0 a 23, de Brasília) contado a partir da renovação das 18h: 18 = 0 h depois, 16 = 22 h depois.
const hoursAfterReset = hour => ((Math.round(Number(hour)) % 24) - 18 + 24) % 24;
const validHour = hour => Number.isInteger(hour) && hour >= 0 && hour <= 23;
const hourLabel = hour => (hour === ENTRY_HOUR ? '18h05' : `${hour}h`);

// Maior andar que dá para pagar sem passar do escolhido.
function pickTarget(wanted, affordable) {
  const ok = new Set(Array.isArray(affordable) ? affordable : []);
  return TARGETS.filter(t => t <= wanted && ok.has(t)).pop() ?? null;
}

// accounts(): contas abertas ({ id }). settings(id): { enabled, alvo, hour, remind, remindHour } (hour e remindHour: hora de
// Brasília em que a entrada começa e em que o lembrete sai; sem elas, 18h05 e 16h). done: { get(id), set(id, dia) } (dia da Torre já
// feito, salvo). zoomed(): conta ampliada (a pessoa está usando; não mexe). run(id, code): executeJavaScript.
// reloadToHunt(id, slug): recarrega a conta com ?hunt=. report(id, texto): linha de status. history(id, texto): últimos
// avisos. remind(ids, texto): lembrete (notificação). busyElsewhere(id): outra automação mexendo na conta.
function createTorreAuto({ accounts, settings, done, zoomed = () => null, run, reloadToHunt, report = () => {}, history = () => {}, remind = () => {},
  changed = () => {}, busyElsewhere = () => false, now = Date.now, sleep = ms => new Promise(r => setTimeout(r, ms)), timeouts = {} }) {
  const games = new Map();
  const states = new Map();
  const centerTimeout = timeouts.center ?? 45000, startTimeout = timeouts.start ?? 20000, healWait = timeouts.heal ?? 3000;
  let running = false;
  const reminded = new Map(); // conta -> dia da Torre em que o lembrete já saiu
  const st = id => { if (!states.has(id)) states.set(id, { phase: 'idle', status: '', lastTry: 0, retryMs: TICK_RETRY_MS, slug: '', alvo: 0, floor: 0, backSince: 0, check: null }); return states.get(id); };
  const call = async (id, code) => { try { return await run(id, code); } catch { return null; } };
  const waitUntil = async (test, ms) => { const end = now() + ms; while (now() < end) { if (test()) return true; await sleep(1000); } return Boolean(test()); };
  // Cada texto de estado vale para o dia da Torre em que foi escrito ("feita hoje" não pode aparecer amanhã).
  const set = (id, patch) => { Object.assign(st(id), patch, 'status' in patch ? { statusDay: torreDayKey(now()) } : {}); changed(); };
  const sinceReset = t => t - (nextTorreReset(t) - 24 * HOUR_MS);
  const options = id => {
    const s = settings(id) ?? {};
    return { ...s, hour: validHour(s.hour) ? s.hour : ENTRY_HOUR, remind: s.remind !== false, remindHour: validHour(s.remindHour) ? s.remindHour : REMIND_HOUR };
  };
  // A entrada de cada conta começa no horário dela e vai até 30 min antes da renovação (o jogo pede confirmação aí).
  const entryStart = id => Math.max(START_AFTER_RESET_MS, hoursAfterReset(options(id).hour) * HOUR_MS);
  const inWindow = (id, t) => sinceReset(t) >= entryStart(id) && nextTorreReset(t) - t >= STOP_BEFORE_RESET_MS;

  function observe(id, game) { games.set(id, game); }

  async function check(id) {
    const result = await call(id, `(${pageTorreCheck})()`);
    if (result && (result.status === 'usada' || result.status === 'curso')) done.set(id, torreDayKey(now()));
    if (result && ['livre', 'usada', 'curso', 'fechada'].includes(result.status)) st(id).check = { day: torreDayKey(now()), status: result.status, canPay: pickTarget(100, result.affordable) !== null };
    return result;
  }

  async function enter(id, day) {
    const g = games.get(id), s = st(id);
    s.lastTry = now(); s.retryMs = TICK_RETRY_MS;
    const place = g.place();
    if (!['hunt', 'centro'].includes(place)) { set(id, { status: `esperando: a conta está ${PLACE_NAMES[place] ?? 'fora da hunt'}` }); return; }
    set(id, { phase: 'conferindo', status: 'conferindo a Torre de hoje…' });
    const info = await check(id);
    const fail = (status, extra = {}) => set(id, { phase: 'idle', status, ...extra });
    if (!info || info.status === 'fora') return fail('a conta não está no jogo');
    if (info.status === 'ocupada') return fail('janela do jogo aberta: tenta de novo em 10 min');
    if (info.status === 'usada' || info.status === 'curso') return fail('entrada de hoje já usada');
    if (info.status === 'fechada') return fail('a Torre está fechada');
    if (info.status !== 'livre') return fail('não deu para conferir a Torre: tenta de novo em 10 min');
    const alvo = pickTarget(settings(id).alvo, info.affordable);
    if (!alvo) { s.retryMs = NO_TOKENS_RETRY_MS; return fail(`sem Boss Tokens para entrar (tem ${info.tokens})`); }
    const slug = g.hunt();
    if (place === 'hunt') {
      set(id, { phase: 'indo-centro', status: 'indo para o Centro Pokémon…' });
      const went = await call(id, `(${pageGoCenter})()`);
      if (!went?.ok || !(await waitUntil(() => g.inCenter(), centerTimeout))) return fail('não conseguiu ir ao Centro: tenta de novo em 10 min');
    }
    set(id, { phase: 'curando', status: 'curando a equipe…' });
    await call(id, HEAL);
    await sleep(healWait);
    set(id, { phase: 'entrando', status: `entrando na Torre (até o andar ${alvo})…` });
    const result = await call(id, `(${pageTorreEnter})(${alvo})`);
    const started = result?.ok && (await waitUntil(() => g.tower(), startTimeout));
    if (!started) {
      if (place === 'hunt' && slug) reloadToHunt(id, slug);
      return fail(`não entrou na Torre (${result?.step ?? 'sem resposta'}): tenta de novo em 10 min`, { phase: place === 'hunt' && slug ? 'voltando' : 'idle', slug, backSince: now() });
    }
    done.set(id, day);
    set(id, { phase: 'na-torre', status: `na Torre (alvo: andar ${alvo})`, slug, alvo, floor: g.tower()?.andar || 0 });
    report(id, `🗼 Entrou na Torre sozinha (até o andar ${alvo})`);
    history(id, `🗼 Entrou na Torre sozinha (até o andar ${alvo}).`);
  }

  // Fim da subida que o app começou: cura e volta para a hunt de antes.
  async function finish(id) {
    const g = games.get(id), s = st(id);
    set(id, { phase: 'voltando', status: 'subida terminou: voltando para a hunt…', backSince: now() });
    await sleep(BACK_DELAY_MS);
    const floor = s.floor;
    // Ninguém precisa clicar em "Continuar": o app fecha as telas de recompensa e anota os drops.
    const rewards = await call(id, `(${pageDismissTorreRewards})()`);
    const drops = Array.isArray(rewards?.drops) && rewards.drops.length ? ` Drops: ${rewards.drops.join(', ')}.` : '';
    if (g.place() === 'hunt') { set(id, { phase: 'idle', status: `Torre de hoje feita (andar ${floor})` }); history(id, `🗼 Torre feita até o andar ${floor}.${drops}`); return; }
    await call(id, HEAL);
    await sleep(healWait);
    history(id, `🗼 Torre feita até o andar ${floor}${s.slug ? '; voltando para a hunt' : ''}.${drops}`);
    if (s.slug) reloadToHunt(id, s.slug);
    else set(id, { phase: 'idle', status: `Torre de hoje feita (andar ${floor}); a conta ficou no Centro` });
  }

  // Lembrete por conta, no horário dela. Com a entrada automática ligada, espera 15 min depois do horário da entrada:
  // o lembrete vira o aviso de que a entrada automática não deu certo.
  async function remindIfNeeded(t) {
    const day = torreDayKey(t), since = sinceReset(t);
    const due = accounts().filter(({ id }) => {
      if (!games.has(id) || reminded.get(id) === day) return false;
      const o = options(id);
      if (!o.remind) return false;
      let at = hoursAfterReset(o.remindHour) * HOUR_MS;
      if (o.enabled) at = Math.max(at, entryStart(id) + AUTO_GRACE_MS);
      return since >= at;
    });
    if (!due.length) return;
    const pending = [];
    for (const { id } of due) {
      reminded.set(id, day);
      if (done.get(id) === day || games.get(id).tower() || ['conferindo', 'indo-centro', 'curando', 'entrando', 'na-torre', 'voltando'].includes(states.get(id)?.phase)) continue;
      // Confere de verdade (a entrada pode ter sido usada com o app fechado), menos na conta que a pessoa está usando.
      if (zoomed() !== id && !busyElsewhere(id)) {
        const info = await check(id);
        if (info && ['usada', 'curso', 'fechada'].includes(info.status)) continue;
        if (info?.status === 'livre' && !pickTarget(100, info.affordable)) continue; // sem tokens: nem dá para entrar
      }
      pending.push(id);
    }
    if (pending.length) remind(pending, '🗼 Torre de hoje ainda não feita (renova às 18:00)');
  }

  async function tick() {
    if (running) return;
    running = true;
    try {
      const t = now(), day = torreDayKey(t);
      for (const { id } of accounts()) {
        const g = games.get(id);
        if (!g) continue;
        const s = st(id);
        const tower = g.tower();
        if (tower) {
          s.floor = Math.max(s.floor, tower.andar || 0);
          if (done.get(id) !== day) done.set(id, day);
          if (s.phase !== 'na-torre') set(id, { phase: 'na-torre-manual', status: `na Torre (andar ${tower.andar})` });
          continue;
        }
        if (s.phase === 'na-torre') { await finish(id); continue; }
        if (s.phase === 'na-torre-manual') { set(id, { phase: 'idle', status: `Torre de hoje feita (andar ${s.floor})`, floor: 0 }); continue; }
        if (s.phase === 'voltando') {
          if (g.place() === 'hunt') { await call(id, STRIP_HUNT_PARAM); set(id, { phase: 'idle', status: done.get(id) === day ? `Torre de hoje feita (andar ${s.floor || '?'})` : 'de volta à hunt', floor: 0 }); }
          else if (now() - s.backSince > BACK_TIMEOUT_MS) { set(id, { phase: 'idle', status: 'não voltou para a hunt: confira a conta', floor: 0 }); report(id, '🗼 Não voltou para a hunt depois da Torre: confira a conta'); }
          continue;
        }
      }
      for (const { id } of accounts()) {
        const g = games.get(id), s = st(id);
        if (!g || !options(id).enabled || done.get(id) === day || s.phase !== 'idle') continue;
        if (!inWindow(id, t)) {
          // Antes do horário escolhido: mostra quando vai entrar.
          if (sinceReset(t) < entryStart(id)) { const status = `ligada: entra às ${hourLabel(options(id).hour)}`; if (s.status !== status || s.statusDay !== day) set(id, { status }); }
          continue;
        }
        if (zoomed() === id || busyElsewhere(id) || t - s.lastTry < s.retryMs) continue;
        const place = g.place();
        if (!['hunt', 'centro'].includes(place)) {
          const status = `esperando: a conta está ${PLACE_NAMES[place] ?? 'fora da hunt'}`;
          if (s.status !== status) set(id, { status });
          continue;
        }
        await enter(id, day);
        break; // uma conta por vez
      }
      await remindIfNeeded(now());
    } finally { running = false; }
  }

  // Pedido da pessoa (lista de diárias): entra agora, mesmo com a entrada automática desligada ou a conta ampliada.
  async function enterNow(id) {
    const g = games.get(id);
    if (!g) throw new Error('A conta ainda não está no jogo.');
    if (running) throw new Error('Aguarde: a Torre está ocupada com outra conta.');
    const day = torreDayKey(now());
    if (done.get(id) === day) return status(id) || 'Torre de hoje feita';
    running = true;
    try { await enter(id, day); } finally { running = false; }
    return status(id);
  }
  // Abre a janela da Torre só para saber se a entrada de hoje está livre.
  async function checkNow(id) {
    if (!games.has(id)) throw new Error('A conta ainda não está no jogo.');
    if (running) throw new Error('Aguarde: a Torre está ocupada com outra conta.');
    running = true;
    try {
      const info = await check(id);
      const text = !info || info.status === 'fora' ? 'a conta não está no jogo' : info.status === 'ocupada' ? 'janela do jogo aberta: feche e tente de novo'
        : { livre: 'entrada de hoje livre', usada: 'entrada de hoje já usada', curso: 'na Torre agora', fechada: 'a Torre está fechada' }[info.status] ?? 'não deu para conferir';
      set(id, { status: text });
      return text;
    } finally { running = false; }
  }
  // Para a lista de diárias: feita | andamento | livre | sem-tokens | fechada | desconhecida.
  function dayState(id) {
    const s = states.get(id), day = torreDayKey(now());
    if (games.get(id)?.tower() || ['conferindo', 'indo-centro', 'curando', 'entrando', 'na-torre', 'na-torre-manual'].includes(s?.phase)) return 'andamento';
    if (done.get(id) === day) return 'feita';
    if (s?.check?.day === day) return s.check.status === 'livre' ? (s.check.canPay ? 'livre' : 'sem-tokens') : s.check.status === 'fechada' ? 'fechada' : 'feita';
    return 'desconhecida';
  }

  function status(id) {
    const s = states.get(id), day = torreDayKey(now());
    if (s?.status && (s.statusDay === day || !['idle', 'na-torre-manual'].includes(s.phase))) return s.status;
    if (done.get(id) === day) return 'Torre de hoje feita';
    return '';
  }

  return {
    observe,
    tick,
    status,
    enterNow,
    checkNow,
    dayState,
    occupied: () => running,
    busy: id => !['idle', undefined].includes(states.get(id)?.phase) && states.get(id)?.phase !== 'na-torre-manual',
    returning: id => states.get(id)?.phase === 'voltando',
    forget(id) { games.delete(id); states.delete(id); }
  };
}

module.exports = { createTorreAuto, pickTarget, pageTorreCheck, pageTorreEnter, pageGoCenter, pageDismissTorreRewards, HEAL, STRIP_HUNT_PARAM, TARGETS, REMIND_HOUR, ENTRY_HOUR, hoursAfterReset, validHour, hourLabel };
