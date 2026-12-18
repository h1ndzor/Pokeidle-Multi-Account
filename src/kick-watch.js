// Vigia das lives da Kick. Um script na página da Kick (no Firefox, pelo Violentmonkey) manda o estado de cada aba a
// cada 30 s para o app (ver kick-bridge.js e kick-userscript.js). A Kick dá pontos em até 2 lives ao mesmo tempo, então
// cada aba é vigiada separada. Aqui o app decide se está tudo certo, avisa quando para e, quando uma live acaba,
// escolhe outra live oficial do PokeIdle que esteja no ar e que não esteja aberta na outra aba.
'use strict';

const { chooseLive } = require('./kick-priority');

const SILENT_MS = 3 * 60000; // aba sem notícia
const FRESH_MS = 75000; // aba que mandou notícia agora há pouco (o script manda a cada 30 s)
const LEGACY_TAB = 'aba'; // script 1.0.0, que não mandava o nome da aba
const FORGET_MS = 15 * 60000; // aba sem notícia some da lista
const STOPPED_MS = 2 * 60000; // player parado com a live no ar
const NO_POINTS_MS = 12 * 60000; // a Kick dá 10 pontos a cada 5 min para quem está logado e assistindo
const SWITCH_GAP_MS = 60000; // no máximo uma troca de live por minuto em cada aba
const RELOAD_AFTER_MS = 3 * 60000; // player parado há 3 min: recarrega a aba (se a opção estiver ligada)
const RELOAD_GAP_MS = 5 * 60000;
const KEEP_MS = 70 * 60000; // histórico de pontos para a conta de pontos por hora
const GAP_MS = 15 * 60000; // saldo de um canal sem leitura há mais que isso: recomeça a conta (a aba saiu e voltou)
const MAX_LIVES = 2; // a Kick só dá pontos em 2 lives ao mesmo tempo
const DAILY = new Set(['claimed', 'waiting', 'missing']); // Daily Reward: pegou agora, ainda não liberou, não achou na página
const DAILY_MISSING_MS = 30 * 60000; // sem achar o Daily Reward por 30 min: avisa uma vez

const SLUG = /^[\w-]{1,40}$/;
const LOGIN = /^[\w.-]{1,40}$/;
const TAB = /^[a-z0-9]{6,24}$/;
// Problemas que viram notificação (os outros só aparecem na tela).
const NOTIFY_KINDS = new Set(['silent', 'logout', 'other-login', 'stopped', 'no-points']);
const ORDER = ['silent', 'logout', 'other-login', 'stopped', 'no-points', 'same-live', 'off-live', 'too-many'];

const str = (value, max) => String(value ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const bool = value => (typeof value === 'boolean' ? value : null);
const minutes = ms => Math.max(1, Math.round(ms / 60000));

// O que chega do script é tratado como dado de fora: só passa o que tem formato conhecido.
function cleanReport(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Relatório inválido.');
  const slug = typeof raw.slug === 'string' && SLUG.test(raw.slug) ? raw.slug.toLowerCase() : null;
  const login = typeof raw.login === 'string' && LOGIN.test(raw.login) ? raw.login.toLowerCase() : null;
  const points = Number.isSafeInteger(raw.points) && raw.points >= 0 ? raw.points : null;
  let url = '';
  try { const u = new URL(String(raw.url ?? '')); if (u.protocol === 'https:' && (u.hostname === 'kick.com' || u.hostname.endsWith('.kick.com'))) url = u.href.slice(0, 200); } catch { /* Sem endereço. */ }
  // Versão 1.0.0 do script não mandava a aba nem "logada": vale como uma aba só e logada se o saldo aparece.
  const tab = typeof raw.tab === 'string' && TAB.test(raw.tab) ? raw.tab : LEGACY_TAB;
  const loggedIn = typeof raw.loggedIn === 'boolean' ? raw.loggedIn : (login || points !== null ? true : null);
  return { tab, slug, login, loggedIn, points, url, live: bool(raw.live), playing: raw.playing === true, hasVideo: raw.hasVideo === true, muted: bool(raw.muted),
    hidden: raw.hidden === true, approx: raw.approx === true, pointsSource: str(raw.pointsSource, 80), version: str(raw.v, 12), mode: str(raw.mode, 10),
    daily: DAILY.has(raw.daily) ? raw.daily : null };
}

const newer = (a, b) => {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let k = 0; k < 3; k++) if ((pa[k] || 0) !== (pb[k] || 0)) return (pa[k] || 0) > (pb[k] || 0);
  return false;
};

// settings(): { enabled, autoSwitch, autoReload, priorityEnabled, priority }.
// officialLives(): lives oficiais da Kick no ar ([{ name, viewers }],
// mais vistas primeiro) ou null se o jogo ainda não contou. linkedLogin(): login da Kick vinculado ao treinador da conta.
// alert(text, notify): registra nos últimos avisos e, com notify, manda notificação (Windows e celular).
// scriptVersion: versão do script que o app instala hoje (para avisar quando a instalada estiver velha).
function createKickWatch({ now = Date.now, settings, officialLives, linkedLogin = () => null, alert = () => {}, changed = () => {}, scriptVersion = '' }) {
  const tabs = new Map(); // aba -> { last, lastAt, firstAt, stoppedSince, lastOfficial, lastSwitchAt, lastReloadAt, problem }
  const history = new Map(); // canal -> [{ at, value }]
  const lastGain = new Map(); // canal -> quando os pontos subiram (ou quando o saldo apareceu)
  let login = null, loggedIn = null, version = '', mode = '', globalProblem = null;
  // Daily Reward da Kick (um por conta da Kick, então só a primeira aba tenta pegar).
  const daily = { status: null, checkedAt: 0, claimedAt: 0, missingSince: null, missingWarned: false };

  const onAir = () => { const lives = officialLives(); return Array.isArray(lives) ? lives.map(l => String(l.name).toLowerCase()) : null; };
  const active = t => [...tabs.entries()].filter(([, s]) => t - s.lastAt <= SILENT_MS);
  // Para dizer que duas abas estão na mesma live, as duas precisam estar mandando notícia agora (uma aba fechada ou
  // recarregada ainda fica na lista por uns minutos).
  const fresh = t => [...tabs.entries()].filter(([, s]) => t - s.lastAt <= FRESH_MS);
  const ordered = () => [...tabs.entries()].sort((a, b) => a[1].firstAt - b[1].firstAt);
  const label = id => {
    if (tabs.size < 2) return '';
    const index = ordered().findIndex(([key]) => key === id);
    return `Aba ${index + 1}: `;
  };
  // "Aba 2: a live…" com mais de uma aba; "A live…" com uma só.
  const lead = (id, text) => { const prefix = label(id); return prefix ? prefix + text : text.charAt(0).toUpperCase() + text.slice(1); };

  function recordPoints(slug, value, t) {
    let list = history.get(slug) ?? [];
    // A aba voltou para um canal que tinha visitado horas antes: o saldo antigo não serve de base (senão "não sobem
    // há 774 min" aparece no minuto em que a aba chega, e um resgate no meio do caminho parece perda).
    if (list.length && t - list.at(-1).at > GAP_MS) list = [];
    const previous = list.at(-1);
    if (!previous) lastGain.set(slug, t); // primeiro saldo: começa a contar daqui
    else if (value > previous.value) lastGain.set(slug, t);
    if (!previous || previous.value !== value || t - previous.at >= 5 * 60000) list.push({ at: t, value });
    while (list.length && t - list[0].at > KEEP_MS) list.shift();
    history.set(slug, list);
  }

  // Pontos ganhos na última hora (só as subidas: resgate gasta pontos e não conta como perda).
  function perHour(slug, t) {
    const list = (history.get(slug) ?? []).filter(p => t - p.at <= 60 * 60000);
    if (list.length < 2) return null;
    const span = list.at(-1).at - list[0].at;
    if (span < 10 * 60000) return null;
    let gained = 0;
    for (let k = 1; k < list.length; k++) gained += Math.max(0, list[k].value - list[k - 1].value);
    return Math.round(gained / (span / 3600000));
  }

  function diagnoseTab(id, s, t, lives) {
    const anyOn = Boolean(lives?.length);
    if (t - s.lastAt > SILENT_MS) {
      return anyOn ? { kind: 'silent', text: `A aba da Kick parou de mandar notícia há ${minutes(t - s.lastAt)} min (aba fechada, descarregada ou Firefox fechado).` } : null;
    }
    const r = s.last, linked = linkedLogin();
    if (r.slug && r.live && r.loggedIn === false) return { kind: 'logout', text: 'A Kick está deslogada nessa aba: assim a conta não ganha pontos.' };
    if (r.login && linked && r.login !== linked) return { kind: 'other-login', text: `A aba está logada na Kick como ${r.login}, mas o treinador está vinculado a ${linked}: os resgates não valem.` };
    if (s.stoppedSince !== null && t - s.stoppedSince >= STOPPED_MS) {
      // O Firefox não dá play numa aba de fundo que ainda não foi aberta desde que carregou.
      const hint = r.hidden ? ' A aba está em segundo plano: o Firefox só dá play depois que você abre a aba uma vez (recarregar não resolve). Para não travar mais: no Firefox, about:config → media.block-autoplay-until-in-foreground = false.' : '';
      return { kind: 'stopped', text: `Player da Kick parado em ${r.slug} há ${minutes(t - s.stoppedSince)} min.${hint}` };
    }
    if (r.slug && r.live && r.playing && history.has(r.slug) && !r.approx && t - lastGain.get(r.slug) >= NO_POINTS_MS) {
      return { kind: 'no-points', text: `Os pontos da Kick não sobem há ${minutes(t - lastGain.get(r.slug))} min em ${r.slug} (a live está tocando).` };
    }
    const twin = t - s.lastAt <= FRESH_MS && fresh(t).find(([other, o]) => other !== id && o.last.slug && o.last.slug === r.slug && o.firstAt < s.firstAt);
    if (twin) return { kind: 'same-live', text: `Duas abas na mesma live (${r.slug}): a Kick só conta uma.` };
    if (anyOn && !r.slug) return { kind: 'off-live', text: 'A aba da Kick não está numa live.' };
    if (anyOn && r.slug && !lives.includes(r.slug)) return { kind: 'off-live', text: `A aba está em ${r.slug}, que não é live oficial do PokeIdle agora (sem bônus).` };
    return null;
  }

  function evaluate(t = now()) {
    const s = settings();
    let moved = false;
    for (const [id, tab] of [...tabs]) if (t - tab.lastAt > FORGET_MS) { tabs.delete(id); moved = true; }
    const lives = s.enabled ? onAir() : null;
    for (const [id, tab] of tabs) {
      const next = s.enabled ? diagnoseTab(id, tab, t, lives) : null;
      const before = tab.problem;
      tab.problem = next;
      if (next?.kind !== before?.kind) {
        moved = true;
        if (next && NOTIFY_KINDS.has(next.kind)) alert(`📺 ${label(id)}${next.text}`, true);
        else if (!next && before && NOTIFY_KINDS.has(before.kind)) alert(`📺 ${label(id)}Kick: voltou ao normal.`, false);
      } else if (next && before && next.text !== before.text) moved = true;
    }
    const official = active(t).filter(([, tab]) => tab.last.slug && lives?.includes(tab.last.slug)).length;
    const next = s.enabled && official > MAX_LIVES ? { kind: 'too-many', text: `${official} abas em lives oficiais: a Kick só dá pontos em ${MAX_LIVES} ao mesmo tempo.` } : null;
    if (next?.text !== globalProblem?.text) moved = true;
    globalProblem = next;
    return moved;
  }

  // A lista só reordena as oficiais elegíveis; nunca fornece o destino diretamente.
  function pick(id, lives, t, priority) {
    const open = new Set(active(t).filter(([other]) => other !== id).map(([, o]) => o.last.slug).filter(Boolean));
    const current = tabs.get(id)?.last.slug;
    const eligible = lives.filter(l => {
      if (typeof l.name !== 'string' || !SLUG.test(l.name)) return false;
      const name = l.name.toLowerCase();
      return name !== current && !open.has(name);
    });
    return chooseLive(eligible, priority);
  }

  return {
    // Relatório de uma aba. A resposta diz para onde ir (outra live oficial) e se é para recarregar a aba.
    report(raw) {
      const r = cleanReport(raw), t = now(), s = settings();
      // Chegou o script novo (com nome de aba): a entrada do script 1.0.0 era esta mesma aba antes de recarregar.
      if (r.tab !== LEGACY_TAB && tabs.has(LEGACY_TAB)) tabs.delete(LEGACY_TAB);
      let tab = tabs.get(r.tab);
      if (!tab) { tab = { firstAt: t, stoppedSince: null, lastOfficial: null, lastSwitchAt: -Infinity, lastReloadAt: -Infinity, problem: null }; tabs.set(r.tab, tab); }
      tab.last = r; tab.lastAt = t;
      if (r.version) version = r.version;
      if (r.mode) mode = r.mode;
      if (r.login) login = r.login;
      if (r.loggedIn !== null) loggedIn = r.loggedIn;
      if (!s.enabled) { changed(); return { ok: true, go: null, reload: false, enabled: false }; }
      if (r.daily) {
        daily.status = r.daily; daily.checkedAt = t;
        if (r.daily === 'claimed') { daily.claimedAt = t; alert('📺 🎁 Daily Reward da Kick pego.', false); }
        if (r.daily === 'missing') {
          daily.missingSince ??= t;
          if (!daily.missingWarned && t - daily.missingSince >= DAILY_MISSING_MS) { daily.missingWarned = true; alert('📺 Não achei o Daily Reward na página da Kick (a Kick pode ter mudado a tela). Confira se ele aparece na live.', false); }
        } else { daily.missingSince = null; daily.missingWarned = false; }
      }
      if (r.slug && r.points !== null) recordPoints(r.slug, r.points, t);
      tab.stoppedSince = r.live && !r.playing ? tab.stoppedSince ?? t : null;
      const lives = officialLives() ?? [];
      const names = lives.map(l => String(l.name).toLowerCase());
      let go = null;
      if (s.autoSwitch && names.length && t - tab.lastSwitchAt >= SWITCH_GAP_MS) {
        // A live acabou (a página continua no canal), a Kick levou a aba para outro canal (raid) depois que a live
        // oficial saiu do ar, ou esta aba está na mesma live que uma aba mais antiga.
        const ended = r.slug && r.live === false;
        const raided = r.slug && tab.lastOfficial && r.slug !== tab.lastOfficial && !names.includes(r.slug) && !names.includes(tab.lastOfficial);
        const twin = r.slug && names.includes(r.slug) && fresh(t).some(([other, o]) => other !== r.tab && o.last.slug === r.slug && o.firstAt < tab.firstAt);
        if (ended || raided || twin) {
          const target = pick(r.tab, lives, t, s.priorityEnabled === true ? s.priority : []);
          if (target) {
            go = String(target.name);
            tab.lastSwitchAt = t;
            alert(twin ? `📺 Duas abas estavam em ${r.slug}: troquei uma para ${go}.` : `📺 ${lead(r.tab, `a live de ${r.slug} acabou: troquei a aba da Kick para ${go}.`)}`, false);
          }
        }
      }
      if (r.slug && names.includes(r.slug)) tab.lastOfficial = r.slug;
      let reload = false;
      // Aba de fundo não ganha recarga: o Firefox bloqueia o play de novo até a aba ser aberta, e a recarga só repetia.
      if (!go && s.autoReload && !r.hidden && tab.stoppedSince !== null && t - tab.stoppedSince >= RELOAD_AFTER_MS && t - tab.lastReloadAt >= RELOAD_GAP_MS) {
        reload = true; tab.lastReloadAt = t;
        alert(`📺 ${lead(r.tab, `player da Kick travado em ${r.slug}: recarreguei a aba.`)}`, false);
      }
      evaluate(t);
      changed();
      // Só a aba mais antiga que está mandando notícia cuida do Daily Reward.
      const first = active(t).sort((a, b) => a[1].firstAt - b[1].firstAt)[0]?.[0];
      return { ok: true, go, reload, enabled: true, daily: s.dailyReward !== false && first === r.tab };
    },
    tick() { if (evaluate()) changed(); },
    // Problema mais importante (para o selo e o resumo).
    problem() {
      const all = [...[...tabs.values()].map(tab => tab.problem), globalProblem].filter(Boolean);
      all.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
      return all[0] ?? null;
    },
    state() {
      const t = now(), names = onAir();
      const list = ordered().map(([id, tab], index) => {
        const r = tab.last;
        return {
          id, index: index + 1, connected: t - tab.lastAt <= SILENT_MS, lastAt: tab.lastAt,
          slug: r.slug, official: Boolean(r.slug && names?.includes(r.slug)), live: r.live, playing: r.playing, muted: r.muted, hidden: r.hidden,
          points: r.points, approx: r.approx, pointsSource: r.pointsSource,
          perHour: r.slug ? perHour(r.slug, t) : null, lastGainAt: r.slug ? lastGain.get(r.slug) ?? 0 : 0,
          problem: tab.problem ? { ...tab.problem } : null
        };
      });
      const problems = [...list.filter(tab => tab.problem).map(tab => ({ ...tab.problem, text: `${list.length > 1 ? `Aba ${tab.index}: ` : ''}${tab.problem.text}` })), ...(globalProblem ? [{ ...globalProblem }] : [])];
      problems.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
      return {
        connected: list.some(tab => tab.connected), lastAt: Math.max(0, ...list.map(tab => tab.lastAt)), version, mode,
        outdated: Boolean(version && scriptVersion && newer(scriptVersion, version)),
        tabs: list, login, loggedIn, linked: linkedLogin(), maxLives: MAX_LIVES,
        daily: { status: daily.status, checkedAt: daily.checkedAt, claimedAt: daily.claimedAt },
        problem: problems[0] ?? null, problems, lives: names ?? []
      };
    }
  };
}

module.exports = { createKickWatch, cleanReport, NOTIFY_KINDS, SILENT_MS, STOPPED_MS, NO_POINTS_MS, MAX_LIVES };
