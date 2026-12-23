'use strict';
// Tela "Acesso pelo celular (beta)" em Ajustes.
// Só formata o estado e conversa com o contrato de administração local
// (docs/MOBILE-ADMIN-V1.md): nenhum código de pareamento é guardado fora desta
// tela, nada é registrado em log e todo o texto entra por textContent.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PokeMobileAccess = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  const WARNING = 'Por padrão, só leitura. Se você permitir ações, o celular pode pedir pausar ou retomar a hunt automática e silenciar avisos, sempre com confirmação aqui no PC. Precisa de senha no app, Tailscale e esta versão beta instalada. O PC precisa ficar ligado e desbloqueado.';
  const SERVE_WARNING = 'Antes de desligar, bloquear ou sair, encerre o Serve no terminal com Ctrl+C.';
  const ORIGIN_HINT = 'Use https://maquina.rede.ts.net sem barra no final.';
  const PAIR_SECONDS = 90;
  const APPROVAL_SECONDS = 60;
  const MAX_DEVICES = 4;
  const POLL_MS = 4000;
  const PAIR_POLL_MS = 1000;
  const TICK_MS = 1000;

  const CHECK_FIELDS = ['installed', 'connected', 'magicDNS', 'https', 'funnel', 'conflict443'];
  const CHECK_LABELS = {
    installed: 'Tailscale instalado',
    connected: 'Conectado à rede Tailscale',
    magicDNS: 'MagicDNS ligado',
    https: 'HTTPS nos certificados',
    funnel: 'Funnel (publicação pública)',
    conflict443: 'Porta 443 ocupada'
  };
  const ORIGIN_RE = /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.ts\.net(?::[1-9]\d{0,4})?$/;
  const CODE_RE = /^\d{8}$/;
  const ID_RE = /^[A-Za-z0-9_-]{12}$/;
  const FINGERPRINT_RE = /^[A-F0-9]{4}(?:-[A-F0-9]{4}){3}$/;

  function isOrigin(value) {
    if (typeof value !== 'string' || value.length > 267 || !ORIGIN_RE.test(value)) return false;
    try {
      const url = new URL(value);
      return url.origin === value && url.hostname.split('.').every(label =>
        label.length <= 63 && !label.startsWith('-') && !label.endsWith('-') && label !== 'localhost');
    } catch { return false; }
  }

  function text(value, max = 2000) {
    return typeof value === 'string' ? value.trim().slice(0, max) : '';
  }

  // "Disponível" só quando a versão beta está instalada, há senha e o app está aberto.
  function panelView(state = {}) {
    const s = state && typeof state === 'object' ? state : {};
    const access = s.mobileAccess && typeof s.mobileAccess === 'object' ? s.mobileAccess : {};
    const lock = s.passwordLock && typeof s.passwordLock === 'object' ? s.passwordLock : {};
    const available = access.available === true;
    const password = lock.enabled === true;
    const locked = s.locked === true;
    const canAdmin = available && password && !locked;
    let reason = '';
    if (locked) reason = 'O aplicativo está bloqueado. Desbloqueie para administrar o acesso pelo celular.';
    else if (!available) reason = 'Disponível só na versão beta instalada do aplicativo.';
    else if (!password) reason = 'Configure uma senha do aplicativo para ligar o acesso pelo celular.';
    return {
      available, password, locked, canAdmin,
      stateText: canAdmin ? 'Disponível' : 'Indisponível',
      reason,
      enabled: canAdmin && access.enabled === true
    };
  }

  function numberAt(value) {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
  }

  function deviceOf(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    if (typeof value.id !== 'string' || !ID_RE.test(value.id)) return null;
    return { id: value.id, issuedAt: numberAt(value.issuedAt), lastUsedAt: numberAt(value.lastUsedAt), expiresAt: numberAt(value.expiresAt) };
  }

  function pairOf(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const expiresIn = value.expiresIn;
    if (typeof value.code === 'string' && CODE_RE.test(value.code) &&
        Number.isInteger(expiresIn) && expiresIn >= 1 && expiresIn <= PAIR_SECONDS)
      return { kind: 'code', code: value.code, expiresIn };
    if (typeof value.id === 'string' && ID_RE.test(value.id) &&
        typeof value.fingerprint === 'string' && FINGERPRINT_RE.test(value.fingerprint) &&
        Number.isInteger(expiresIn) && expiresIn >= 1 && expiresIn <= APPROVAL_SECONDS)
      return { kind: 'approval', id: value.id, fingerprint: value.fingerprint, expiresIn };
    return null;
  }

  function statusView(value) {
    const s = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    const port = Number.isInteger(s.port) && s.port >= 1 && s.port <= 65535 ? s.port : null;
    const devices = Array.isArray(s.devices)
      ? s.devices.slice(0, MAX_DEVICES).map(deviceOf).filter(Boolean)
      : [];
    return {
      available: s.available === true,
      enabled: s.enabled === true,
      origin: typeof s.origin === 'string' && s.origin.length <= 267 ? s.origin : '',
      port,
      devices,
      pair: pairOf(s.pair),
      actions: s.actions === true
    };
  }

  function checkRow(key, value) {
    const v = value === true ? true : value === false ? false : null;
    const goodWhenTrue = key !== 'funnel' && key !== 'conflict443';
    let tone = 'unknown';
    if (v !== null) {
      if (v === goodWhenTrue) tone = 'ok';
      else if (key === 'funnel' || key === 'conflict443' || key === 'installed') tone = 'bad';
      else tone = 'warn';
    }
    return { key, label: CHECK_LABELS[key], value: v, tone,
      text: v === true ? 'Sim' : v === false ? 'Não' : 'Não confirmado' };
  }

  function clock(ms) {
    const date = new Date(ms);
    const two = n => String(n).padStart(2, '0');
    return two(date.getHours()) + ':' + two(date.getMinutes());
  }

  function stamp(ms) {
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return '—';
    const date = new Date(ms);
    const two = n => String(n).padStart(2, '0');
    return two(date.getDate()) + '/' + two(date.getMonth() + 1) + ' ' + two(date.getHours()) + ':' + two(date.getMinutes());
  }

  function serveView(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const rows = CHECK_FIELDS.map(key => checkRow(key, value[key]));
    const instructions = Array.isArray(value.instructions)
      ? value.instructions.map(line => text(line, 2000)).filter(Boolean)
      : [];
    const suggestedOrigin = isOrigin(value.suggestedOrigin) ? value.suggestedOrigin : '';
    const command = text(value.command, 2000);
    const checkedAt = typeof value.checkedAt === 'number' && Number.isFinite(value.checkedAt) && value.checkedAt > 0
      ? value.checkedAt : null;
    const pending = rows.some(row => row.tone !== 'ok');
    const summary = (checkedAt === null ? 'Verificação concluída' : 'Verificado às ' + clock(checkedAt)) +
      (pending ? ' · há pontos para conferir abaixo' : ' · sem problemas nos itens conferidos');
    return { rows, instructions, suggestedOrigin, command, checkedAt, pending, summary };
  }

  function deviceTexts(device, nowMs) {
    const expired = device.expiresAt !== null && device.expiresAt <= nowMs;
    return {
      id: device.id,
      created: 'criado em ' + stamp(device.issuedAt),
      lastUsed: device.lastUsedAt === null ? 'último uso: —' : 'último uso em ' + stamp(device.lastUsedAt),
      expires: device.expiresAt === null ? 'expira: —'
        : (expired ? 'expirou em ' : 'expira em ') + stamp(device.expiresAt)
    };
  }

  function secondsLeft(deadline, nowMs) {
    return Math.max(0, Math.ceil((deadline - nowMs) / 1000));
  }

  function friendlyError(error) {
    const raw = error && typeof error === 'object' && 'message' in error ? error.message : error;
    const message = String(raw ?? '').replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, '').trim();
    return message && message.length <= 300 ? message : 'Não foi possível concluir a operação.';
  }

  function sameContext(a, b) {
    return Boolean(a && b) && a.origin === b.origin && a.port === b.port && a.enabled === b.enabled;
  }

  function createMobileAccessView({ document, window: win, command, isVisible, now = Date.now,
    setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = id => clearTimeout(id) }) {
    const get = id => document.getElementById(id);
    const e = {
      state: get('mobile-state'), reason: get('mobile-reason'), enabled: get('mobile-enabled'),
      actionsEnabled: get('mobile-actions-enabled'),
      origin: get('mobile-origin'), originApply: get('mobile-origin-apply'),
      originCurrent: get('mobile-origin-current'), suggested: get('mobile-suggested'),
      check: get('mobile-check'), checkStatus: get('mobile-check-status'),
      checkList: get('mobile-check-list'), instructionsBox: get('mobile-instructions-box'),
      instructions: get('mobile-instructions'), serveBox: get('mobile-serve-box'),
      serveCommand: get('mobile-serve-command'),
      error: get('mobile-error'), note: get('mobile-note'),
      pairOpen: get('mobile-pair-open'), pairRegion: get('mobile-pair-region'),
      pairTitle: get('mobile-pair-title'), pairCode: get('mobile-pair-code'),
      pairFingerprint: get('mobile-pair-fingerprint'), pairExpiry: get('mobile-pair-expiry'),
      pairActions: get('mobile-pair-actions'), pairApprove: get('mobile-pair-approve'),
      pairDeny: get('mobile-pair-deny'), devices: get('mobile-devices'),
      devicesEmpty: get('mobile-devices-empty'), revokeAll: get('mobile-revoke-all')
    };

    let available = false, passwordEnabled = false, locked = true, summaryEnabled = false;
    let status = null;
    let check = null, checkInFlight = false, checkToken = 0, lastCheck = null, lastChecking = false;
    let pair = null, pairSuppressed = false, revealPairOnResume = false;
    let visible = false, focused = true, suspended = false;
    let errorText = '', noteText = '', errorFromPoll = false;
    let generation = 0, statusInFlight = false, refreshQueued = false, actionSeq = 0;
    let pollTimer = null, tickTimer = null;
    let devicesSignature = '';
    const deviceButtons = new Map();
    const busy = new Set();
    const deviceBusy = () => busy;

    const isAdmin = () => available && passwordEnabled && !locked;
    const pageVisible = () => document.visibilityState !== 'hidden' && document.hidden !== true;
    const isActive = () => visible && focused && !suspended && pageVisible() && isAdmin();
    const setText = (node, value) => { if (node && node.textContent !== value) node.textContent = value; };

    function clearMessages() {
      errorText = ''; noteText = ''; errorFromPoll = false;
      drawMessages();
    }
    function setNote(value) {
      noteText = value; errorText = ''; errorFromPoll = false;
      drawMessages();
    }
    function showError(value, fromStatus = false) {
      errorText = value || 'Não foi possível concluir a operação.';
      noteText = ''; errorFromPoll = fromStatus === true;
      pair = null; pairSuppressed = true; revealPairOnResume = false; stopTick();
      drawPair(); drawMessages(); drawFixedButtons(); drawDevices();
    }
    function drawMessages() {
      setText(e.error, errorText);
      setText(e.note, noteText);
    }

    function stopPoll() {
      if (pollTimer !== null) { clearTimer(pollTimer); pollTimer = null; }
    }
    function stopTick() {
      if (tickTimer !== null) { clearTimer(tickTimer); tickTimer = null; }
    }
    function schedulePoll() {
      if (pollTimer !== null) { clearTimer(pollTimer); pollTimer = null; }
      if (!visible || suspended || !focused || !pageVisible() || !isAdmin()) return;
      if (!status || status.enabled !== true) return;
      const delay = pair ? PAIR_POLL_MS : POLL_MS;
      pollTimer = setTimer(() => {
        pollTimer = null;
        if (!visible || suspended || !focused || !pageVisible() || !isAdmin()) return;
        if (!status || status.enabled !== true) return;
        refreshStatus();
        if (pollTimer === null) schedulePoll();
      }, delay);
    }
    function runQueued() {
      if (!refreshQueued) return;
      refreshQueued = false;
      if (isActive()) refreshStatus();
    }
    function refreshStatus() {
      if (!isActive()) return;
      if (statusInFlight) { refreshQueued = true; return; }
      statusInFlight = true;
      const gen = generation;
      Promise.resolve().then(() => command('mobile-status')).then(raw => {
        statusInFlight = false;
        if (gen !== generation || !isActive()) { runQueued(); return; }
        if (errorFromPoll) { errorText = ''; errorFromPoll = false; drawMessages(); }
        applyStatus(raw);
        runQueued();
      }, error => {
        statusInFlight = false;
        if (gen === generation && isActive()) {
          showError(friendlyError(error), true);
          schedulePoll();
        }
        runQueued();
      });
    }

    function clearPairView() {
      pair = null;
      stopTick();
      drawPair();
    }
    function expirePair() {
      if (!pair) return;
      const kind = pair.kind;
      pair = null; pairSuppressed = true; stopTick();
      drawPair(); drawFixedButtons();
      setNote(kind === 'code' ? 'O código expirou. Gere outro para continuar.' : 'Pedido vencido. Faça o pareamento novamente.');
      refreshStatus();
    }
    function scheduleTick() {
      if (tickTimer !== null || !pair) return;
      tickTimer = setTimer(() => {
        tickTimer = null;
        if (!pair) return;
        if (now() >= pair.deadline) { expirePair(); return; }
        drawPair();
        scheduleTick();
      }, TICK_MS);
    }
    function setPair(next) {
      pair = next;
      drawPair();
      scheduleTick();
    }

    function applyStatus(raw) {
      const next = statusView(raw);
      status = next;
      if (check && check.context && !sameContext(check.context, next)) {
        check = null; checkToken++;
      }
      if (e.origin && document.activeElement !== e.origin && next.origin && e.origin.value !== next.origin)
        e.origin.value = next.origin;
      if (next.pair && !pairSuppressed) {
        const deadline = now() + next.pair.expiresIn * 1000;
        if (next.pair.kind === 'code') setPair({ kind: 'code', code: next.pair.code, deadline });
        else setPair({ kind: 'approval', id: next.pair.id, fingerprint: next.pair.fingerprint, deadline });
      } else {
        if (!next.pair) pairSuppressed = false;
        clearPairView();
      }
      drawAll();
      schedulePoll();
    }

    function drawState() {
      const view = panelView({
        mobileAccess: { available, enabled: summaryEnabled },
        passwordLock: { enabled: passwordEnabled },
        locked
      });
      setText(e.state, view.stateText);
      setText(e.reason, view.reason);
      if (e.state && e.state.classList) e.state.classList.toggle('mobile-state-ok', view.canAdmin);
    }

    function drawOrigin() {
      const suggested = check && check.view ? check.view.suggestedOrigin : '';
      setText(e.suggested, suggested || '—');
      let current = '';
      if (status) current = status.origin ? 'Endereço salvo: ' + status.origin : 'Nenhum endereço salvo.';
      setText(e.originCurrent, current);
      if (e.origin && document.activeElement !== e.origin && status && status.origin && e.origin.value !== status.origin)
        e.origin.value = status.origin;
    }

    function drawCheck() {
      const checking = checkInFlight;
      const statusText = checking ? 'Verificando o Tailscale… (pode levar até 10 s).'
        : check && check.view ? check.view.summary : '';
      setText(e.checkStatus, statusText);
      if (lastCheck === check && lastChecking === checking) return;
      lastCheck = check; lastChecking = checking;
      if (e.checkList) e.checkList.replaceChildren();
      if (e.instructions) e.instructions.replaceChildren();
      if (check && check.view) {
        for (const row of check.view.rows) {
          const item = document.createElement('div');
          item.className = 'mobile-check-row mobile-tone-' + row.tone;
          const term = document.createElement('dt'); term.textContent = row.label;
          const value = document.createElement('dd'); value.textContent = row.text;
          item.append(term, value);
          if (e.checkList) e.checkList.append(item);
        }
        for (const line of check.view.instructions) {
          const item = document.createElement('li'); item.textContent = line;
          if (e.instructions) e.instructions.append(item);
        }
        if (e.instructionsBox) e.instructionsBox.hidden = check.view.instructions.length === 0;
        setText(e.serveCommand, check.view.command);
        if (e.serveBox) e.serveBox.hidden = !check.view.command;
      } else {
        if (e.instructionsBox) e.instructionsBox.hidden = true;
        if (e.serveBox) e.serveBox.hidden = true;
        setText(e.serveCommand, '');
      }
    }

    function drawPair() {
      const active = pair && pair.deadline > now() ? pair : null;
      if (!active) {
        if (e.pairRegion) e.pairRegion.hidden = true;
        setText(e.pairTitle, '');
        setText(e.pairCode, '');
        setText(e.pairFingerprint, '');
        setText(e.pairExpiry, '');
        if (e.pairActions) e.pairActions.hidden = true;
        return;
      }
      if (e.pairRegion) e.pairRegion.hidden = false;
      if (active.kind === 'code') {
        setText(e.pairTitle, 'Digite este código no celular:');
        if (e.pairCode) { e.pairCode.hidden = false; e.pairCode.textContent = active.code; }
        if (e.pairFingerprint) { e.pairFingerprint.hidden = true; e.pairFingerprint.textContent = ''; }
        if (e.pairActions) e.pairActions.hidden = true;
      } else {
        setText(e.pairTitle, 'Pedido recebido de um celular. Confira se os dois aparelhos mostram a mesma impressão:');
        if (e.pairCode) { e.pairCode.hidden = true; e.pairCode.textContent = ''; }
        if (e.pairFingerprint) { e.pairFingerprint.hidden = false; e.pairFingerprint.textContent = active.fingerprint; }
        if (e.pairActions) e.pairActions.hidden = false;
      }
      setText(e.pairExpiry, 'Expira em ' + secondsLeft(active.deadline, now()) + ' s');
    }

    function drawDevices() {
      const rows = status ? status.devices.map(device => deviceTexts(device, now())) : [];
      const canRevoke = isAdmin() && status !== null && status.enabled === true;
      const signature = JSON.stringify(rows);
      if (signature !== devicesSignature) {
        const active = document.activeElement;
        let focusedId = null;
        for (const [id, button] of deviceButtons) if (button === active) focusedId = id;
        devicesSignature = signature;
        deviceButtons.clear();
        const items = rows.map(row => {
          const item = document.createElement('li');
          item.className = 'mobile-device';
          const info = document.createElement('div');
          info.className = 'mobile-device-info';
          const id = document.createElement('strong'); id.textContent = row.id;
          const created = document.createElement('span'); created.textContent = row.created;
          const lastUsed = document.createElement('span'); lastUsed.textContent = row.lastUsed;
          const expires = document.createElement('span'); expires.textContent = row.expires;
          info.append(id, created, lastUsed, expires);
          const button = document.createElement('button');
          button.type = 'button'; button.textContent = 'Revogar';
          button.setAttribute('aria-label', 'Revogar aparelho ' + row.id);
          button.onclick = () => revokeDevice(row.id);
          deviceButtons.set(row.id, button);
          item.append(info, button);
          return item;
        });
        if (e.devices) e.devices.replaceChildren(...items);
        if (focusedId) {
          const target = deviceButtons.get(focusedId);
          if (target && typeof target.focus === 'function') target.focus();
        }
      }
      for (const [id, button] of deviceButtons)
        button.disabled = !canRevoke || deviceBusy().has('revoke:' + id);
      if (e.devicesEmpty) {
        e.devicesEmpty.textContent = status ? 'Nenhum aparelho autorizado.' : '';
        e.devicesEmpty.hidden = !status || rows.length > 0;
      }
      if (e.revokeAll) e.revokeAll.disabled = !canRevoke || rows.length === 0 || busy.has('revokeAll');
    }

    function drawFixedButtons() {
      const admin = isAdmin();
      const serverOn = admin && status !== null && status.enabled === true;
      if (e.enabled) {
        e.enabled.disabled = !admin || busy.has('toggle');
        if (!busy.has('toggle')) e.enabled.checked = status ? status.enabled === true : summaryEnabled;
      }
      if (e.actionsEnabled) {
        e.actionsEnabled.disabled = !admin || busy.has('actions');
        if (!busy.has('actions')) e.actionsEnabled.checked = status ? status.actions === true : false;
      }
      if (e.origin) e.origin.disabled = !admin;
      if (e.originApply) e.originApply.disabled = !admin || busy.has('origin');
      if (e.check) e.check.disabled = !admin || status === null || checkInFlight;
      if (e.pairOpen) e.pairOpen.disabled = !serverOn || busy.has('pairOpen');
      const deciding = busy.has('approve') || busy.has('deny');
      if (e.pairApprove) e.pairApprove.disabled = deciding;
      if (e.pairDeny) e.pairDeny.disabled = deciding;
      if (e.pairActions) e.pairActions.hidden = !pair || pair.kind !== 'approval';
      if (e.revokeAll) e.revokeAll.disabled = !serverOn || !status || status.devices.length === 0 || busy.has('revokeAll');
    }

    function drawAll() {
      drawState(); drawOrigin(); drawCheck(); drawPair(); drawDevices(); drawMessages(); drawFixedButtons();
    }

    function beginAction() {
      actionSeq++;
      generation++;
      clearMessages();
      return actionSeq;
    }
    async function run(key, task) {
      if (busy.has(key)) return;
      busy.add(key);
      drawAll();
      try { await task(); }
      finally { busy.delete(key); drawAll(); }
    }
    function refreshAfterError() { refreshStatus(); }

    async function actionStatus(key, name, value, note, options = {}) {
      await run(key, async () => {
        const token = beginAction();
        if (options.suppressPair === false) pairSuppressed = false;
        try {
          const raw = await command(name, value);
          if (token !== actionSeq || !visible || !isAdmin()) { refreshAfterError(); return; }
          generation++;
          if (key === 'pairOpen') {
            // O diálogo nativo tira o foco da janela: o código novo aparece
            // assim que ela voltar a ficar ativa.
            if (suspended || !focused || !pageVisible()) { pairSuppressed = true; revealPairOnResume = true; }
            else { pairSuppressed = false; revealPairOnResume = false; }
          }
          applyStatus(raw);
          if (note) setNote(typeof note === 'function' ? note(raw) : note);
          if (options.after) options.after(raw);
        } catch (error) {
          if (token === actionSeq) {
            showError(friendlyError(error));
            refreshAfterError();
          }
        }
      });
    }

    function openPair() {
      if (!isAdmin() || !status || status.enabled !== true || busy.has('pairOpen')) return;
      pairSuppressed = false;
      void actionStatus('pairOpen', 'mobile-pair-open', undefined,
        'Código gerado. Digite os 8 dígitos no celular em até 90 segundos.', { suppressPair: false });
    }
    function decide(approve) {
      if (!pair || pair.kind !== 'approval' || busy.has('approve') || busy.has('deny')) return;
      const { id, fingerprint } = pair;
      void actionStatus(approve ? 'approve' : 'deny', 'mobile-pair-approve', { id, fingerprint, approve },
        approve ? 'Aparelho aprovado. O celular já pode abrir o painel.' : 'Pedido negado. O celular não vai abrir o painel.');
    }
    function revokeDevice(id) {
      if (!isAdmin() || !status || status.enabled !== true || busy.has('revoke:' + id)) return;
      void actionStatus('revoke:' + id, 'mobile-revoke', id, 'Aparelho revogado.');
    }
    function revokeAll() {
      if (!isAdmin() || !status || status.enabled !== true || busy.has('revokeAll')) return;
      void actionStatus('revokeAll', 'mobile-revoke-all', undefined, 'Todos os aparelhos foram revogados.');
    }
    function applyOrigin() {
      if (!isAdmin() || busy.has('origin')) return;
      const value = String(e.origin && e.origin.value !== undefined ? e.origin.value : '').trim();
      if (!isOrigin(value)) { showError(ORIGIN_HINT); drawOrigin(); return; }
      void actionStatus('origin', 'mobile-set-origin', value,
        'Endereço salvo. O acesso foi desligado; verifique o Tailscale e ligue de novo.',
        { after: () => { pairSuppressed = true; clearPairView(); } });
    }
    function toggle() {
      if (!isAdmin() || busy.has('toggle') || !e.enabled) return;
      const wanted = e.enabled.checked;
      void actionStatus('toggle', wanted ? 'mobile-start' : 'mobile-stop', undefined,
        wanted ? 'Acesso ligado. O servidor local está em 127.0.0.1; o celular ainda precisa do endereço HTTPS e do Serve.'
          : 'Acesso desligado. O pareamento e os aparelhos foram apagados.');
    }
    function toggleActions() {
      if (!isAdmin() || busy.has('actions') || !e.actionsEnabled) return;
      const wanted = e.actionsEnabled.checked;
      void actionStatus('actions', 'mobile-actions-opt-in', wanted,
        wanted ? 'Ações permitidas. Cada pedido do celular ainda pede sua confirmação aqui no PC.'
          : 'Ações pelo celular desligadas. Nenhum pedido novo será aceito.');
    }

    async function runCheck() {
      if (!isAdmin() || !status || checkInFlight) return;
      const focusedOnButton = document.activeElement === e.check;
      checkInFlight = true;
      check = null;
      const token = ++checkToken;
      const context = { origin: status.origin, port: status.port, enabled: status.enabled };
      clearMessages();
      drawAll();
      try {
        const result = await command('mobile-serve-check');
        if (token !== checkToken || !visible || !isAdmin() || !status || !sameContext(context, status)) return;
        const view = serveView(result);
        if (!view) throw new Error('Não foi possível ler a verificação.');
        check = { view, context };
        setNote(view.pending ? 'Verificação concluída: confira abaixo os itens e os avisos.' : 'Verificação concluída sem problemas nos itens conferidos.');
      } catch (error) {
        if (token === checkToken && visible) {
          showError(friendlyError(error));
          refreshStatus();
        }
      } finally {
        checkInFlight = false;
        if (token === checkToken) { lastCheck = undefined; drawAll(); }
        else drawFixedButtons();
        if (focusedOnButton && e.check && typeof e.check.focus === 'function' && document.activeElement === document.body)
          e.check.focus();
      }
    }

    if (e.enabled) e.enabled.onchange = toggle;
    if (e.actionsEnabled) e.actionsEnabled.onchange = toggleActions;
    if (e.originApply) e.originApply.onclick = applyOrigin;
    if (e.origin) e.origin.onkeydown = event => { if (event.key === 'Enter') { event.preventDefault(); applyOrigin(); } };
    if (e.check) e.check.onclick = () => { void runCheck(); };
    if (e.pairOpen) e.pairOpen.onclick = openPair;
    if (e.pairApprove) e.pairApprove.onclick = () => decide(true);
    if (e.pairDeny) e.pairDeny.onclick = () => decide(false);
    if (e.revokeAll) e.revokeAll.onclick = revokeAll;

    function suspend() {
      if (suspended) return;
      suspended = true;
      generation++;
      stopPoll(); stopTick();
      pair = null; pairSuppressed = true;
      drawPair(); drawFixedButtons();
    }
    function resume() {
      if (!suspended || !focused || !pageVisible()) return;
      suspended = false;
      if (visible && isAdmin()) {
        if (revealPairOnResume) { pairSuppressed = false; revealPairOnResume = false; }
        refreshStatus();
      }
    }
    if (win && typeof win.addEventListener === 'function') {
      win.addEventListener('blur', () => { if (focused) { focused = false; suspend(); } });
      win.addEventListener('focus', () => { if (!focused) { focused = true; resume(); } });
    }
    if (document && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', () => { if (pageVisible()) resume(); else suspend(); });
    }

    function resetAll() {
      generation++;
      stopPoll(); stopTick(); refreshQueued = false;
      status = null; check = null; checkToken++;
      pair = null; pairSuppressed = true;
      revealPairOnResume = false;
      errorText = ''; noteText = ''; errorFromPoll = false;
      lastCheck = undefined; devicesSignature = '';
      deviceButtons.clear();
      if (e.devices) e.devices.replaceChildren();
      drawAll();
    }

    function render(state) {
      if (!state || typeof state !== 'object') return;
      const wasAdmin = isAdmin();
      const view = panelView(state);
      const access = state.mobileAccess && typeof state.mobileAccess === 'object' ? state.mobileAccess : {};
      available = view.available;
      passwordEnabled = view.password;
      locked = view.locked;
      summaryEnabled = view.available && access.enabled === true;
      if (locked || (wasAdmin && !isAdmin())) { resetAll(); return; }
      if (!wasAdmin && isAdmin() && visible) refreshStatus();
      drawAll();
      if (visible && isAdmin() && status === null && !statusInFlight) refreshStatus();
      // O resumo publicado pode chegar antes do status local (ex.: outro caminho ligou/desligou).
      if (visible && isAdmin() && status !== null && status.enabled !== summaryEnabled && !statusInFlight) refreshStatus();
    }

    function sync() {
      const next = typeof isVisible === 'function' ? isVisible() === true : false;
      if (next === visible) return;
      visible = next;
      generation++;
      if (visible) {
        stopPoll(); stopTick();
        pairSuppressed = false; status = null; check = null; checkToken++;
        revealPairOnResume = false;
        errorText = ''; noteText = ''; errorFromPoll = false; refreshQueued = false;
        lastCheck = undefined;
        drawAll();
        if (isAdmin()) refreshStatus();
      } else {
        stopPoll(); stopTick(); refreshQueued = false;
        pairSuppressed = true; status = null; check = null; checkToken++;
        revealPairOnResume = false;
        errorText = ''; noteText = ''; errorFromPoll = false; refreshQueued = false;
        lastCheck = undefined;
        clearPairView();
        drawAll();
      }
    }

    function clearPasswords() { resetAll(); }

    drawAll();
    return { render, sync, clearPasswords };
  }

  return {
    WARNING, SERVE_WARNING, ORIGIN_HINT, PAIR_SECONDS, APPROVAL_SECONDS, MAX_DEVICES,
    POLL_MS, PAIR_POLL_MS, CHECK_FIELDS, CHECK_LABELS,
    isOrigin, panelView, statusView, serveView, checkRow, stamp, clock, deviceTexts,
    secondsLeft, friendlyError, createMobileAccessView
  };
});
