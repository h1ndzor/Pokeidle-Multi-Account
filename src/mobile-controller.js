'use strict';

const { validOrigin, validCommand } = require('./mobile-policy');
const { checkServe } = require('./mobile-serve');
const { resolve } = require('./update-channel');
const { createMobileServer } = require('./mobile-server');
const { createMobileAuth } = require('./mobile-auth');
const { createMobileAudit } = require('./mobile-audit');
const { createMobileActions } = require('./mobile-actions');
const { buildMobileSnapshot, createMobileEvents } = require('./mobile-snapshot');

const cancelled = 'Operação cancelada.';
const expired = 'Pedido vencido. Faça o pareamento novamente.';
const short = id => id.slice(0, 12);

// Fachada local inerte. Só start, após consentimento nativo, cria a sessão.
function createMobileController({ version, packaged, gate, epoch, closing, config, save,
  confirm, appLog, sources, actionCheck = () => false, actionApply = () => false,
  makeServer = createMobileServer, inspectServe = checkServe }) {
  const available = packaged === true && resolve(undefined, version) === 'beta';
  const pref = config.mobileAccess;
  pref.enabled = false;
  // Um único diálogo nativo de ação em voo, inclusive entre sessões/paradas.
  const dialogSlot = { busy: false };
  let session = null, revision = 0, checking = false;

  function stop() {
    revision++;
    pref.enabled = false;
    const old = session;
    session = null;
    old?.actions.cancel();
    old?.events.stop();
    // close desabilita a autorização e destrói os sockets antes de retornar.
    if (old) void old.server.close();
  }

  function unlocked() {
    return available && !closing() && gate.locked === false && gate.state().enabled === true;
  }
  function live(s) {
    return session === s && pref.enabled === true && unlocked() &&
      s.epoch === epoch() && s.origin === pref.origin;
  }
  function summary() {
    if (session && (!live(session) || !session.server.sync())) stop();
    return { available, enabled: !!session?.port };
  }
  function status() {
    const state = summary();
    const auth = state.enabled ? session.auth : null;
    return { ...state, origin: pref.origin, port: session?.port ?? null,
      devices: auth ? auth.list().map(({ deviceId, issuedAt, lastUsedAt, expiresAt }) =>
        ({ id: short(deviceId), issuedAt, lastUsedAt, expiresAt })) : [],
      pair: auth?.localPair() ?? null, actions: config.mobileActionsEnabled === true };
  }

  async function start(current) {
    if (session || !validOrigin(pref.origin)) throw Error('Confira a origem HTTPS e se o acesso já está ligado.');
    const origin = pref.origin;
    await ask('Ligar o acesso pelo celular?', origin + (config.mobileActionsEnabled === true
      ? '\n\nO celular poderá consultar as contas e pedir ações permitidas (pausar ou retomar a hunt automática e silenciar avisos). Cada ação ainda pede sua confirmação aqui no PC.'
      : '\n\nO celular só poderá consultar as contas; ações pelo celular estão desligadas.'), current);
    if (!current() || session || origin !== pref.origin) throw Error(cancelled);
    const audit = createMobileAudit({ appLog });
    let actions = null;
    const auth = createMobileAuth({ origin, audit,
      onDeviceLost: id => { actions?.cancelForDevice?.(id); } });
    const events = createMobileEvents({ config: () => config, now: Date.now });
    const s = { origin, auth, events, epoch: epoch(), port: null };
    actions = s.actions = createMobileActions({
      enabled: () => pref.enabled === true && config.mobileActionsEnabled === true,
      active: () => live(s), audit, confirm,
      check: (action, account) => actionCheck(action, account),
      apply: (action, account) => actionApply(action, account), dialogSlot
    });
    try {
      s.server = makeServer({ origin, auth, audit, actions: s.actions,
        state: () => {
          if (!live(s)) throw Error(cancelled);
          return { locked: false, generation: s.epoch };
        },
        snapshot: () => buildMobileSnapshot({ ...sources, enabled: live(s),
          locked: gate.locked, now: Date.now, config, events })
      });
      session = s;
      pref.enabled = true;
      const port = await s.server.start();
      if (!current() || !live(s)) throw Error(cancelled);
      events.start(['shiny', 'drop', 'quedas', 'estoque']);
      s.port = port;
    } catch {
      if (session === s) stop();
      throw Error('Não foi possível ligar o acesso pelo celular.');
    }
  }

  async function ask(message, detail, current) {
    let yes = false;
    try { yes = await confirm(message, detail); } catch { /* negar */ }
    if (yes !== true || !current()) throw Error(cancelled);
  }

  async function command(name, value, trusted) {
    if (!validCommand(name, value) || !trusted() || gate.locked || closing()) throw Error('Comando inválido.');
    if (name === 'mobile-status') return status();
    if (name === 'mobile-stop') { stop(); return status(); }
    if (!available) throw Error('Disponível apenas na versão beta instalada.');
    if (name === 'mobile-set-origin') {
      if (value !== pref.origin) {
        stop();
        const previous = pref.origin;
        pref.origin = value;
        try { save(); } catch {
          pref.origin = previous;
          throw Error('Não foi possível salvar a origem.');
        }
      }
      return status();
    }
    if (!unlocked()) throw Error('Configure e desbloqueie a senha do aplicativo.');
    if (name === 'mobile-serve-check') {
      if (checking) throw Error('Verificação em andamento.');
      const token = revision, before = epoch(), port = session?.port ?? null;
      checking = true;
      try {
        const result = await inspectServe({ origin: pref.origin, port });
        if (token !== revision || before !== epoch() || !trusted() || !unlocked() ||
            port !== (session?.port ?? null) || (session && !live(session))) throw Error(cancelled);
        return result;
      } finally {
        checking = false;
      }
    }
    const token = ++revision, before = epoch();
    const current = () => token === revision && before === epoch() && trusted() && unlocked();
    if (name === 'mobile-start') {
      await start(current);
      if (!current()) throw Error(cancelled);
      return status();
    }
    if (name === 'mobile-actions-opt-in') {
      if (value === (config.mobileActionsEnabled === true)) return status();
      if (value === false) {
        const previous = config.mobileActionsEnabled;
        config.mobileActionsEnabled = false;
        try { save(); } catch { config.mobileActionsEnabled = previous; throw Error('Não foi possível salvar a opção de ações.'); }
        session?.actions?.cancel('action-off');
        return status();
      }
      await ask('Permitir ações pelo celular?',
        'O celular poderá pedir pausar ou retomar a hunt automática e silenciar avisos. Cada ação ainda pede sua confirmação aqui no PC. Nada é ligado sozinho.', current);
      if (!current() || !available) throw Error(cancelled);
      const previous = config.mobileActionsEnabled;
      config.mobileActionsEnabled = true;
      try { save(); } catch { config.mobileActionsEnabled = previous; throw Error('Não foi possível salvar a opção de ações.'); }
      return status();
    }
    if (!summary().enabled) throw Error('Ligue o acesso pelo celular primeiro.');
    const { auth } = session;
    if (name === 'mobile-pair-open') {
      await ask('Gerar código para um celular?', 'Digite o código só no seu celular em ' + pref.origin, current);
      if (!current() || !auth.openPair()) throw Error('Aguarde ou remova um aparelho antes de tentar novamente.');
    } else if (name === 'mobile-pair-approve') {
      const pending = auth.approval();
      if (!pending || short(pending.deviceId) !== value.id || pending.fingerprint !== value.fingerprint)
        throw Error(expired);
      if (value.approve) {
        await ask('Autorizar este celular?', 'Confira se o celular mostra a mesma impressão: ' + pending.fingerprint +
          (config.mobileActionsEnabled === true
            ? '. O celular poderá consultar as contas e pedir ações permitidas (pausar ou retomar a hunt automática e silenciar avisos), sempre com confirmação aqui no PC.'
            : '. O celular só poderá consultar as contas; ações pelo celular estão desligadas.'), current);
        if (!current() || !auth.decide(pending.deviceId, true)) throw Error(expired);
      } else auth.decide(pending.deviceId, false);
    } else if (name === 'mobile-revoke') {
      const matches = auth.list().filter(d => short(d.deviceId) === value);
      if (matches.length !== 1 || !auth.revoke(matches[0].deviceId)) throw Error('Aparelho não encontrado.');
    } else if (name === 'mobile-revoke-all') auth.revokeAll();
    return status();
  }

  function forward({ account, type, at }) {
    if (session?.port && live(session) && config.remote?.types?.[type] === true)
      session.events.push({ account, type, at });
  }
  return { summary, command, stop, forward };
}

module.exports = { createMobileController };
