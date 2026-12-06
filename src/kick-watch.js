// Vigia da live da Kick. Um script na página da Kick (no Firefox, pelo Violentmonkey) manda o estado da aba a cada
// 30 s para o app (ver kick-bridge.js e kick-userscript.js). Aqui o app decide se está tudo certo, avisa quando para
// e, quando a live acaba, escolhe outra live oficial do PokeIdle que esteja no ar para a aba trocar.
'use strict';

const SILENT_MS = 3 * 60000; // sem notícia da aba
const STOPPED_MS = 2 * 60000; // player parado com a live no ar
const NO_POINTS_MS = 12 * 60000; // a Kick dá 10 pontos a cada 5 min para quem está logado e assistindo
const SWITCH_GAP_MS = 60000; // no máximo uma troca de live por minuto
const RELOAD_AFTER_MS = 3 * 60000; // player parado há 3 min: recarrega a aba (se a opção estiver ligada)
const RELOAD_GAP_MS = 5 * 60000;
const KEEP_MS = 70 * 60000; // histórico de pontos para a conta de pontos por hora

const SLUG = /^[\w-]{1,40}$/;
const LOGIN = /^[\w.-]{1,40}$/;
// Problemas que viram notificação (os outros só aparecem na tela).
const NOTIFY_KINDS = new Set(['silent', 'logout', 'other-login', 'stopped', 'no-points']);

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
  return { slug, login, points, url, live: bool(raw.live), playing: raw.playing === true, hasVideo: raw.hasVideo === true, muted: bool(raw.muted),
    hidden: raw.hidden === true, approx: raw.approx === true, pointsSource: str(raw.pointsSource, 80), version: str(raw.v, 12) };
}

// settings(): { enabled, autoSwitch, autoReload }. officialLives(): lives oficiais da Kick no ar ([{ name, viewers }],
// mais vistas primeiro) ou null se o jogo ainda não contou. linkedLogin(): login da Kick vinculado ao treinador da conta.
// alert(text, notify): registra nos últimos avisos e, com notify, manda notificação (Windows e celular).
function createKickWatch({ now = Date.now, settings, officialLives, linkedLogin = () => null, alert = () => {}, changed = () => {} }) {
  let last = null, lastAt = 0, stoppedSince = null, lastSwitchAt = -Infinity, lastReloadAt = -Infinity, lastOfficial = null;
  let problem = null;
  const history = new Map(); // canal -> [{ at, value }]
  const lastGain = new Map(); // canal -> quando os pontos subiram (ou quando o saldo apareceu)

  const onAir = () => { const lives = officialLives(); return Array.isArray(lives) ? lives.map(l => String(l.name).toLowerCase()) : null; };

  function recordPoints(slug, value, t) {
    const list = history.get(slug) ?? [];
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

  function diagnose(t) {
    const s = settings();
    if (!s.enabled || !last) return null;
    const lives = onAir();
    const anyOn = Boolean(lives?.length);
    if (t - lastAt > SILENT_MS) {
      return anyOn ? { kind: 'silent', text: `A aba da Kick parou de mandar notícia há ${minutes(t - lastAt)} min (aba fechada, descarregada ou Firefox fechado).` } : null;
    }
    const r = last, linked = linkedLogin();
    if (r.slug && r.live && !r.login) return { kind: 'logout', text: 'A Kick está deslogada nessa aba: assim a conta não ganha pontos.' };
    if (r.login && linked && r.login !== linked) return { kind: 'other-login', text: `A aba está logada na Kick como ${r.login}, mas o treinador está vinculado a ${linked}: os resgates não valem.` };
    if (stoppedSince !== null && t - stoppedSince >= STOPPED_MS) return { kind: 'stopped', text: `Player da Kick parado em ${r.slug} há ${minutes(t - stoppedSince)} min.` };
    if (r.slug && r.live && r.playing && history.has(r.slug) && !r.approx && t - lastGain.get(r.slug) >= NO_POINTS_MS) {
      return { kind: 'no-points', text: `Os pontos da Kick não sobem há ${minutes(t - lastGain.get(r.slug))} min em ${r.slug} (a live está tocando).` };
    }
    if (anyOn && !r.slug) return { kind: 'off-live', text: 'A aba da Kick não está numa live.' };
    if (anyOn && r.slug && !lives.includes(r.slug)) return { kind: 'off-live', text: `A aba está em ${r.slug}, que não é live oficial do PokeIdle agora (sem bônus).` };
    return null;
  }

  function evaluate(t = now()) {
    const next = diagnose(t);
    const before = problem;
    problem = next;
    if (next?.kind !== before?.kind) {
      if (next && NOTIFY_KINDS.has(next.kind)) alert(`📺 ${next.text}`, true);
      else if (!next && before && NOTIFY_KINDS.has(before.kind)) alert('📺 Kick: voltou ao normal.', false);
      return true;
    }
    return Boolean(next && before && next.text !== before.text);
  }

  return {
    // Relatório da aba. A resposta diz para onde ir (outra live oficial) e se é para recarregar a aba.
    report(raw) {
      const r = cleanReport(raw), t = now(), s = settings();
      last = r; lastAt = t;
      if (!s.enabled) { changed(); return { ok: true, go: null, reload: false, enabled: false }; }
      if (r.slug && r.points !== null) recordPoints(r.slug, r.points, t);
      stoppedSince = r.live && !r.playing ? stoppedSince ?? t : null;
      const lives = officialLives() ?? [];
      const names = lives.map(l => String(l.name).toLowerCase());
      let go = null;
      if (s.autoSwitch && names.length && t - lastSwitchAt >= SWITCH_GAP_MS) {
        // A live acabou (a página continua no canal) ou a Kick levou a aba para outro canal (raid) depois que a live
        // oficial saiu do ar. Troca para a oficial mais vista que esteja no ar.
        const ended = r.slug && r.live === false;
        const raided = r.slug && lastOfficial && r.slug !== lastOfficial && !names.includes(r.slug) && !names.includes(lastOfficial);
        if (ended || raided) {
          const target = lives.find(l => String(l.name).toLowerCase() !== r.slug && SLUG.test(String(l.name)));
          if (target) {
            go = String(target.name);
            lastSwitchAt = t;
            alert(`📺 A live de ${r.slug} acabou: troquei a aba da Kick para ${go}.`, false);
          }
        }
      }
      if (r.slug && names.includes(r.slug)) lastOfficial = r.slug;
      let reload = false;
      if (!go && s.autoReload && stoppedSince !== null && t - stoppedSince >= RELOAD_AFTER_MS && t - lastReloadAt >= RELOAD_GAP_MS) {
        reload = true; lastReloadAt = t;
        alert(`📺 Player da Kick travado em ${r.slug}: recarreguei a aba.`, false);
      }
      evaluate(t);
      changed();
      return { ok: true, go, reload, enabled: true };
    },
    tick() { if (evaluate()) changed(); },
    problem: () => problem,
    state() {
      const t = now(), r = last, names = onAir();
      return {
        connected: Boolean(r) && t - lastAt <= SILENT_MS, lastAt: r ? lastAt : 0, version: r?.version ?? '',
        slug: r?.slug ?? null, official: Boolean(r?.slug && names?.includes(r.slug)), live: r?.live ?? null, playing: Boolean(r?.playing),
        muted: r?.muted ?? null, hidden: Boolean(r?.hidden), login: r?.login ?? null, linked: linkedLogin(),
        points: r?.points ?? null, approx: Boolean(r?.approx), pointsSource: r?.pointsSource ?? '',
        perHour: r?.slug ? perHour(r.slug, t) : null, lastGainAt: r?.slug ? lastGain.get(r.slug) ?? 0 : 0,
        problem: problem ? { ...problem } : null, lives: names ?? []
      };
    }
  };
}

module.exports = { createKickWatch, cleanReport, NOTIFY_KINDS, SILENT_MS, STOPPED_MS, NO_POINTS_MS };
