'use strict';
const { decide, FRESH } = require('./auto-hunt');
const { gameURL } = require('./backup');
const { STRIP_HUNT_PARAM } = require('./torre-auto');

function validPage(wc, base) {
  try {
    const url = wc.getURL();
    return !wc.isDestroyed() && gameURL(base) && gameURL(url) &&
      new URL(url).origin === new URL(base).origin;
  } catch { return false; }
}

// A reserva global cobre navegação e confirmação. A vigilância de XP é
// passiva e independente por conta. A proteção de recarga vive na própria
// webContents, mesmo depois de pausar/desligar, até a URL ficar segura.
function createExecutor({ read, persist, note, paused = () => {}, now = Date.now, later = setTimeout }) {
  const states = new Map(), armed = new WeakMap();
  let owner = null;
  const busy = id => owner !== null && (id === undefined || owner.id === id);
  const current = t => states.get(t.id)?.token === t;
  function pause(id, s, reason) {
    if (s.pause === reason) return;
    s.pause = reason;
    if (reason) paused(id, reason);
  }
  function end(t, failed, reason) {
    if (!current(t)) return;
    const s = states.get(t.id);
    s.token = null;
    if (owner === t) owner = null;
    s.memory.failed = failed;
    s.memory.used = failed;
    s.reason = reason;
    if (failed) pause(t.id, s, reason);
    note(t.id, reason);
  }
  function fail(t, reason) {
    end(t, true, reason + ' Confira e desligue/ligue a opção.');
  }
  function same(t) {
    return !t.wc.isDestroyed() && read(t.id).wc === t.wc && validPage(t.wc,t.base);
  }
  async function clean(t) {
    const {wc} = t;
    if (t.document === undefined || armed.get(wc) !== t || t.cleaning || !same(t) || wc.isLoadingMainFrame()) return;
    t.cleaning = true;
    try {
      const frame = wc.mainFrame, href = wc.getURL();
      const valid = () => armed.get(wc) === t && same(t) && !wc.isLoadingMainFrame() &&
        wc.mainFrame === frame && read(t.id).document === t.document;
      if (!valid()) return;
      if (new URL(href).searchParams.has('hunt')) {
        if (href !== t.url) return fail(t,'Endereço inesperado.');
        // Marcar o próprio documento isolado: um sucessor com a mesma URL
        // não recebe a limpeza se trocar entre a validação e o script.
        const run = code => wc.executeJavaScriptInIsolatedWorld(1,[{code}]);
        const stamp = JSON.stringify(t.stamp);
        await run('globalThis.__huntDoc = ' + stamp);
        if (!valid() || wc.getURL() !== href) return;
        const ok = await run('globalThis.__huntDoc === ' + stamp + ' && location.href === ' +
          JSON.stringify(href) + ' && ' + STRIP_HUNT_PARAM);
        if (!ok) return fail(t,'Limpeza não confirmada.');
      }
      if (!valid() || new URL(wc.getURL()).searchParams.has('hunt')) return fail(t,'Limpeza não confirmada.');
      armed.delete(wc);
      t.clean = true;
    } catch { fail(t,'Falha na limpeza.'); }
    finally { t.cleaning = false; }
  }
  function settled(t, ok) {
    t.loaded = ok;
    if (!ok) fail(t,'Falha ao navegar.');
    if (!t.wc.isDestroyed() && armed.get(t.wc) === t) {
      if (!same(t)) return fail(t,'Origem inesperada.');
      void clean(t);
    }
  }
  function committed(wc, document) {
    const t = armed.get(wc);
    if (!t) return;
    if (t.recovering && wc.getURL() === t.base) {
      armed.delete(wc);
      return;
    }
    if (t.document !== undefined) return fail(t,'Documento substituído.');
    t.document = document;
  }
  function refresh(id,wc) {
    const t = armed.get(wc);
    if (!t) return null;
    t.recovering = true;
    fail(t,'Recarga durante o retorno.');
    const s = states.get(id);
    s.memory.failed = true;
    s.reason = 'Recarga protegida. Confira e desligue/ligue a opção.';
    return t.base;
  }
  function check(t, x, at) {
    if (t.switching && (!x.switchEnabled || x.tower || x.arena || x.safari || x.mystic || x.home || x.modal || x.problem))
      return fail(t,'Troca interrompida.');
    if (!x.enabled || x.suspended || !x.active || x.locked || !x.inSchedule || x.manual || x.expanded ||
        x.wc !== t.wc || t.wc.isDestroyed() || x.towerPending || x.busy)
      return fail(t,'Retorno interrompido.');
    if (at < t.start || at >= t.deadline) {
      fail(t,t.confirmed ? 'XP não aumentou em cinco minutos.' : 'Retorno não confirmado em 60 s.');
      if (!t.confirmed) void clean(t);
      return;
    }
    if (x.connection !== t.connection && x.frameAt > t.start && x.welcomed !== false) {
      if (x.place === 'hunt' && x.slug !== t.slug) return fail(t,'Hunt diferente da solicitada.');
      if (x.place === 'hunt') t.arrived = true;
      else if (t.arrived) return fail(t,'Saiu da hunt após o retorno.');
    }
    if (!t.loaded) return;
    if (!same(t) || t.document !== x.document || x.wc.isLoadingMainFrame())
      return fail(t,'Documento substituído.');
    if (!x.connection || x.connection === t.connection || !x.online ||
        !Number.isFinite(x.frameAt) || !Number.isFinite(x.readAt) ||
        x.frameAt <= t.start || x.frameAt > at || x.readAt > at) return;
    if (t.confirmed && x.connection !== t.confirmedConnection)
      return fail(t,'Conexão substituída.');
    if (t.document === undefined || !t.clean || x.place !== 'hunt' || x.readAt <= t.start || !Number.isSafeInteger(x.xp) ||
        x.xp < 0 || at - x.readAt >= FRESH || at - x.frameAt >= FRESH) return;
    if (!t.confirmed) {
      t.confirmed = true;
      t.confirmedConnection = x.connection;
      t.xp = x.xp;
      t.readAt = x.readAt;
      t.deadline = at + 300000;
      owner = null;
      watch(t);
      note(t.id,t.switching ? 'Troca confirmada. Aguardando XP.' : 'Volta à hunt confirmada. Aguardando XP.');
    } else if (x.readAt > t.readAt && x.xp > t.xp) end(t,false,'XP voltou a subir.');
  }
  function watch(t) {
    const deadline = t.deadline;
    later(() => {
      if (!current(t) || deadline !== t.deadline) return;
      try { check(t,read(t.id),now()); }
      catch { fail(t,'Falha no temporizador de confirmação.'); }
    }, Math.max(1,deadline-now()))?.unref?.();
  }
  function observe(id,manual=false,request=null) {
    const x = read(id), at = now();
    if (!states.has(id)) states.set(id,{memory:{attempts:x.attempts || []}});
    const s = states.get(id);
    const status = (paused,reason) => {
      pause(id, s, paused ? reason : null);
      return {enabled:x.enabled,paused,reason};
    };
    if (s.token) {
      check(s.token,{...x,manual},at);
      if (s.token) return status(false,s.token.confirmed ? 'Aguardando XP' : 'Confirmando retorno');
    }
    if (request && (!request.slug || typeof request.accepted !== 'function'))
      return status(false,'Pedido inválido');
    const previous = s.memory;
    const evaluate = (sample, reservation) => decide({...sample, manual, memory:previous,
      switchEnabled: sample.switchEnabled && !!request && request.valid(sample,now()),
      busy:sample.busy || (busy() && owner !== reservation) || armed.has(sample.wc), shortcut:true},now(),request?.slug);
    const unchanged = sample => sample.base === x.base && sample.wc === x.wc &&
      sample.document === x.document && sample.connection === x.connection && sample.slug === x.slug &&
      validPage(x.wc,x.base) && !x.wc.isLoadingMainFrame() && !new URL(x.wc.getURL()).searchParams.has('hunt');
    let d = evaluate(x);
    if (d.action === 'agir') {
      const fresh = read(id);
      d = evaluate(fresh);
      if (d.action !== 'agir' || !unchanged(fresh)) {
        delete s.memory.since;
        return status(false,'Retorno cancelado na conferência.');
      }
      const base = new URL('/',x.base).href;
      const t = {id,switching:!!request,wc:x.wc,base,url:base+'?hunt='+d.slug,slug:d.slug,connection:x.connection,
        start:at,deadline:at+60000,stamp:require('node:crypto').randomUUID()};
      s.memory = d.memory;
      owner = s.token = t;
      try {
        persist(id,d.memory.attempts);
        // save() é síncrono, mas pode demorar até cruzar a agenda ou a validade
        // da amostra. Não devolver a tentativa consumida se um veto aparecer.
        const final = read(id);
        if (!current(t) || !unchanged(final) || evaluate(final,t).action !== 'agir') {
          fail(t,'Retorno cancelado após a reserva.');
          return status(true,s.reason);
        }
        armed.set(t.wc,t);
        watch(t);
        Promise.resolve(t.wc.loadURL(t.url)).then(()=>settled(t,true),()=>settled(t,false));
        // loadURL aceitou o pedido (não é confirmação de chegada).
        t.accepted = true;
        request?.accepted(now());
        note(id,request ? 'Troca de hunt solicitada.' : 'Retorno à última hunt solicitado.');
      } catch {
        if (armed.get(t.wc) === t && request && t.accepted) fail(t,'Falha ao salvar a troca.');
        else settled(t,false);
      }
      return status(s.memory.failed,s.memory.failed ? s.reason : 'Confirmando retorno');
    }
    s.memory = d.memory;
    return status(d.action === 'pausar',s.memory.failed ? s.reason : d.reason);
  }
  function stopped(wc) {
    const t = armed.get(wc);
    if (t && (t.loaded || !current(t))) void clean(t);
  }
  const available = id => !busy() && !states.get(id)?.token && !states.get(id)?.memory.failed;
  return {busy,available,observe,refresh,committed,stopped,pauseReason:id=>states.get(id)?.pause};
}
module.exports = { createExecutor, validPage };
