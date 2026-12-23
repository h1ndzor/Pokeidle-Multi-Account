// Tela de Ajustes "Acesso pelo celular (beta)": estrutura,
// textos do contrato local e controlador (o código de pareamento só vive aqui,
// some ao expirar ou perder o foco e nunca vai para armazenamento ou log).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const viewApi = require('../src/mobile-access-view');

const html = fs.readFileSync(path.join(__dirname, '../src/index.html'), 'utf8');
const renderer = fs.readFileSync(path.join(__dirname, '../src/renderer.js'), 'utf8');
const moduleSource = fs.readFileSync(path.join(__dirname, '../src/mobile-access-view.js'), 'utf8');

test('aba e seção de Acesso pelo celular: aviso, controles rotulados, estado e alertas acessíveis', () => {
  assert.match(html, /<button type="button" role="tab" id="tab-mobile" data-panel="mobile-panel" title="Acesso pelo celular \(beta\)" aria-label="Acesso pelo celular \(beta\)" aria-controls="mobile-panel">/);
  assert.match(html, /<section id="mobile-panel" class="settings-section" role="tabpanel" aria-labelledby="tab-mobile" tabindex="-1" hidden>/);
  const pages = require('../src/pages');
  assert.ok(pages.groups.ajustes.includes('mobile-panel'));
  assert.equal(pages.pageOf('mobile-panel'), 'ajustes');
  const panel = html.slice(html.indexOf('<section id="mobile-panel"'), html.indexOf('</section>', html.indexOf('<section id="mobile-panel"')));
  assert.ok(panel.length > 1000);
  assert.doesNotMatch(panel, /\s(?:style|on\w+)\s*=/i);
  assert.match(panel, /<p class="section-desc" id="mobile-warning">Por padrão, só leitura\. Se você permitir ações, o celular pode pedir pausar ou retomar a hunt automática e silenciar avisos, sempre com confirmação aqui no PC\. Precisa de senha no app, Tailscale e esta versão beta instalada\. O PC precisa ficar ligado e desbloqueado\.<\/p>/);
  assert.ok(html.includes('id="mobile-warning">' + viewApi.WARNING + '</p>'), 'o módulo e a tela usam o mesmo aviso');
  assert.match(panel, /O celular consulta as contas; ações só se você permitir abaixo, sempre com confirmação no PC\./);
  assert.match(panel, /<p id="mobile-state" class="mobile-state" role="status" aria-live="polite">Indisponível<\/p>/);
  assert.match(panel, /<div id="mobile-error" class="status-box error" role="alert"><\/div>/);
  assert.match(panel, /<div id="mobile-note" class="status-box" role="status" aria-live="polite"><\/div>/);
  assert.match(panel, /<input type="checkbox" id="mobile-enabled" class="switch" role="switch" aria-describedby="mobile-enabled-note">/);
  assert.match(panel, /<label>Endereço HTTPS do PC<input type="text" id="mobile-origin" placeholder="https:\/\/nome\.rede\.ts\.net"[^>]*><\/label>/);
  for (const label of ['Verificar Tailscale', 'Usar este endereço', 'Gerar código', 'Aprovar', 'Negar', 'Revogar todos']) {
    const id = { 'Verificar Tailscale': 'mobile-check', 'Usar este endereço': 'mobile-origin-apply', 'Gerar código': 'mobile-pair-open',
      'Aprovar': 'mobile-pair-approve', 'Negar': 'mobile-pair-deny', 'Revogar todos': 'mobile-revoke-all' }[label];
    assert.match(panel, new RegExp('<button[^>]*\\bid="' + id + '"[^>]*>' + label + '<\\/button>'), label);
  }
  assert.match(panel, /<button[^>]*class="action-danger"[^>]*id="mobile-revoke-all"[^>]*>Revogar todos<\/button>/);
  assert.match(panel, /Sugestão da verificação: <code id="mobile-suggested">—<\/code>/);
  assert.match(panel, /A sugestão nunca é aplicada sozinha\./);
  assert.match(panel, /<pre id="mobile-serve-command" class="mobile-serve-command" tabindex="0" aria-label="Comando manual do Tailscale Serve"><\/pre>/);
  assert.ok(panel.includes('Antes de desligar, bloquear ou sair, encerre o Serve no terminal com Ctrl+C.'));
  assert.match(panel, /<output id="mobile-pair-code" class="mobile-pair-code" aria-label="Código de pareamento de 8 dígitos"><\/output>/);
  assert.match(panel, /<output id="mobile-pair-fingerprint" class="mobile-pair-code mobile-fingerprint" aria-label="Impressão da chave do celular" hidden><\/output>/);
  const serveBox = panel.slice(panel.indexOf('id="mobile-serve-box"'), panel.indexOf('id="mobile-pair-card"'));
  assert.doesNotMatch(serveBox, /<button/, 'o bloco do Serve não tem botão que execute o comando');
  assert.match(panel, /<ul id="mobile-devices" class="mobile-devices" aria-label="Aparelhos autorizados"><\/ul>/);
  assert.match(panel, /<input type="checkbox" id="mobile-actions-enabled" class="switch" role="switch" aria-describedby="mobile-actions-note">/);
  assert.match(panel, /Desligado por padrão\. Ligar pede confirmação no PC\./);
  assert.match(panel, /pertencem ao app e não somem ao desligar o acesso do celular nem ao parar o servidor do celular\./);
  for (const id of ['mobile-state', 'mobile-reason', 'mobile-enabled', 'mobile-actions-enabled', 'mobile-origin', 'mobile-origin-apply', 'mobile-origin-current',
    'mobile-suggested', 'mobile-check', 'mobile-check-status', 'mobile-check-list', 'mobile-instructions-box', 'mobile-instructions',
    'mobile-serve-box', 'mobile-serve-command', 'mobile-error', 'mobile-note', 'mobile-pair-open', 'mobile-pair-region',
    'mobile-pair-title', 'mobile-pair-code', 'mobile-pair-fingerprint', 'mobile-pair-expiry', 'mobile-pair-actions',
    'mobile-pair-approve', 'mobile-pair-deny', 'mobile-devices', 'mobile-devices-empty', 'mobile-revoke-all']) {
    assert.equal(html.split('id="' + id + '"').length - 1, 1, id + ' aparece uma única vez');
  }
});

test('renderer liga a seção ao módulo, sem novo innerHTML, e mantém CSP e script antes do renderer', () => {
  assert.match(html, /<script src="mobile-access-view\.js"><\/script>\s*<script src="renderer\.js"><\/script>/);
  assert.match(renderer, /const mobileView = window\.PokeMobileAccess\.createMobileAccessView\(\{/);
  assert.match(renderer, /command: \(name, value\) => window\.poke\.command\(name, value\)/);
  assert.match(renderer, /isVisible: \(\) => settingsOpen && currentSection === 'mobile-panel'/);
  assert.match(renderer, /renderSetup\(state\);\s*\n\s*mobileView\.render\(state\);/);
  assert.match(renderer, /if \(id === 'backup-panel'\) drawBackup\(\);[^\n]*\n\s*mobileView\.sync\(\);/);
  assert.match(renderer, /\} else if \(opening\) \{ showSection\(pages\.groups\[state\.page\]\?\.\[0\] \?\? 'identity-panel', true\); \}\s*\n\s*mobileView\.sync\(\);/);
  assert.match(renderer, /mobileView\.clearPasswords\(\);/);
  assert.equal((renderer.match(/innerHTML/g) ?? []).length, 1, 'continua sendo o único innerHTML do renderer');
  assert.doesNotMatch(moduleSource, /innerHTML|outerHTML|insertAdjacentHTML|\.style\b|setAttribute\('style'/);
  assert.doesNotMatch(moduleSource, /localStorage|sessionStorage|indexedDB|console\.|navigator\.clipboard|child_process|execFile|spawn\b/,
    'nada de armazenamento, log, área de transferência ou execução de comandos');
  const commandNames = [...moduleSource.matchAll(/command\('([^']+)'/g)].map(match => match[1]).sort();
  assert.deepEqual(commandNames, ['mobile-serve-check', 'mobile-status']);
  assert.equal((moduleSource.match(/\bcommand\(/g) ?? []).length, 3, 'status, serve-check e o comando já escolhido pela ação');
  for (const name of ['mobile-pair-approve', 'mobile-pair-open', 'mobile-revoke', 'mobile-revoke-all', 'mobile-set-origin',
    'mobile-start', 'mobile-stop']) assert.ok(moduleSource.includes("'" + name + "'"), name);
  assert.doesNotMatch(moduleSource, /\bserve\s+--https/i, 'o módulo não monta nem executa o comando do Serve');
  const css = fs.readFileSync(path.join(__dirname, '../src/styles.css'), 'utf8');
  assert.match(css, /#mobile-panel \{ display:grid; grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css, /\.mobile-serve-command \{[^}]*font:12px\/1\.6 var\(--font-mono\)/);
  assert.match(css, /\.mobile-pair-code \{[^}]*font:700 34px\/1\.15 var\(--font-mono\)/);
});

test('estado disponível só com beta instalada, senha e aplicativo aberto; motivo em português simples', () => {
  assert.deepEqual(viewApi.panelView({}), {
    available: false, password: false, locked: false, canAdmin: false, stateText: 'Indisponível',
    reason: 'Disponível só na versão beta instalada do aplicativo.', enabled: false
  });
  const semSenha = viewApi.panelView({ mobileAccess: { available: true, enabled: false }, passwordLock: { enabled: false } });
  assert.equal(semSenha.stateText, 'Indisponível');
  assert.equal(semSenha.reason, 'Configure uma senha do aplicativo para ligar o acesso pelo celular.');
  assert.equal(semSenha.enabled, false);
  const bloqueado = viewApi.panelView({ locked: true, mobileAccess: { available: true, enabled: true }, passwordLock: { enabled: true } });
  assert.equal(bloqueado.stateText, 'Indisponível');
  assert.match(bloqueado.reason, /bloqueado/);
  const ok = viewApi.panelView({ mobileAccess: { available: true, enabled: true }, passwordLock: { enabled: true } });
  assert.equal(ok.canAdmin, true);
  assert.equal(ok.stateText, 'Disponível');
  assert.equal(ok.reason, '');
  assert.equal(ok.enabled, true);
});

test('status e pareamento são validados pelo contrato, sem aceitar código ou impressão fora do formato', () => {
  const s = viewApi.statusView({ available: true, enabled: true, origin: 'https://painel.rede.ts.net', port: 52123,
    devices: [{ id: 'AbCdEfGhIjKl', issuedAt: 1000, lastUsedAt: 2000, expiresAt: 3000 },
      { id: 'curto', issuedAt: 1 }, { id: 'Z9y8X7w6V5u4', issuedAt: 1000, lastUsedAt: null, expiresAt: 3000 }],
    pair: { code: '00428173', expiresIn: 90 } });
  assert.equal(s.enabled, true);
  assert.equal(s.port, 52123);
  assert.equal(s.devices.length, 2);
  assert.deepEqual(s.devices[1], { id: 'Z9y8X7w6V5u4', issuedAt: 1000, lastUsedAt: null, expiresAt: 3000 });
  assert.deepEqual(s.pair, { kind: 'code', code: '00428173', expiresIn: 90 });
  assert.equal(viewApi.statusView({ pair: { code: '1234567', expiresIn: 90 } }).pair, null);
  assert.equal(viewApi.statusView({ pair: { code: '12345678', expiresIn: 0 } }).pair, null);
  assert.equal(viewApi.statusView({ pair: { code: '12345678', expiresIn: 91 } }).pair, null);
  assert.deepEqual(viewApi.statusView({ pair: { id: 'AbCdEfGhIjKl', fingerprint: 'A1B2-C3D4-E5F6-0718', expiresIn: 60 } }).pair,
    { kind: 'approval', id: 'AbCdEfGhIjKl', fingerprint: 'A1B2-C3D4-E5F6-0718', expiresIn: 60 });
  assert.equal(viewApi.statusView({ pair: { id: 'AbCdEfGhIjKl', fingerprint: 'a1b2-c3d4-e5f6-0718', expiresIn: 60 } }).pair, null);
  assert.equal(viewApi.statusView({ pair: { id: 'AbCdEfGhIjKl', fingerprint: 'A1B2-C3D4-E5F6-0718', expiresIn: 61 } }).pair, null);
  assert.equal(viewApi.statusView({ port: 70000 }).port, null);
  assert.equal(viewApi.statusView({ origin: 42 }).origin, '');
  assert.deepEqual(viewApi.statusView('lixo'), { available: false, enabled: false, origin: '', port: null, devices: [], pair: null, actions: false });
});

test('diagnóstico estruturado: null vira "Não confirmado", nunca "Não"; Funnel e 443 aparecem como problema', () => {
  const result = { checkedAt: Date.UTC(2026, 11, 22, 15, 30), installed: true, connected: true, magicDNS: false, https: null,
    funnel: false, conflict443: true, suggestedOrigin: 'https://painel.rede.ts.net',
    command: '& "C:\\Program Files\\Tailscale\\tailscale.exe" serve --https=443 http://127.0.0.1:52123',
    instructions: ['  Ative HTTPS em DNS.  ', '', 42] };
  const v = viewApi.serveView(result);
  const byKey = Object.fromEntries(v.rows.map(row => [row.key, row]));
  assert.equal(byKey.magicDNS.text, 'Não');
  assert.equal(byKey.magicDNS.tone, 'warn');
  assert.equal(byKey.https.text, 'Não confirmado');
  assert.equal(byKey.https.tone, 'unknown');
  assert.equal(byKey.installed.text, 'Sim');
  assert.equal(byKey.funnel.tone, 'ok');
  assert.equal(byKey.conflict443.text, 'Sim');
  assert.equal(byKey.conflict443.tone, 'bad');
  assert.equal(v.pending, true);
  assert.deepEqual(v.instructions, ['Ative HTTPS em DNS.']);
  assert.equal(v.suggestedOrigin, 'https://painel.rede.ts.net');
  assert.equal(v.command, result.command);
  assert.match(v.summary, /^Verificado às \d\d:\d\d · há pontos para conferir abaixo$/);
  const limpo = viewApi.serveView({ installed: true, connected: true, magicDNS: true, https: true, funnel: false, conflict443: false,
    suggestedOrigin: 'https://painel.rede.ts.net', instructions: [], command: null });
  assert.equal(limpo.pending, false);
  assert.match(limpo.summary, /sem problemas nos itens conferidos/);
  assert.equal(limpo.command, '');
  assert.equal(limpo.suggestedOrigin, 'https://painel.rede.ts.net');
  assert.equal(viewApi.serveView({ suggestedOrigin: 'http://painel.rede.ts.net/', command: 'x' }).suggestedOrigin, '');
  assert.equal(viewApi.serveView(null), null);
});

test('datas dos aparelhos e mensagens de erro em texto simples', () => {
  const nowMs = new Date(2026, 11, 22, 12, 0, 0).getTime();
  const at = new Date(2026, 11, 22, 11, 5, 0).getTime();
  const texts = viewApi.deviceTexts({ id: 'AbCdEfGhIjKl', issuedAt: at - 3600000, lastUsedAt: at, expiresAt: nowMs + 600000 }, nowMs);
  assert.equal(texts.id, 'AbCdEfGhIjKl');
  assert.match(texts.created, /^criado em 22\/12 \d\d:\d\d$/);
  assert.match(texts.lastUsed, /^último uso em 22\/12 \d\d:\d\d$/);
  assert.match(texts.expires, /^expira em 22\/12 \d\d:\d\d$/);
  assert.equal(viewApi.deviceTexts({ id: 'AbCdEfGhIjKl', issuedAt: null, lastUsedAt: null, expiresAt: nowMs - 1 }, nowMs).expires, 'expirou em 22/12 11:59');
  assert.equal(viewApi.secondsLeft(1000, 0), 1);
  assert.equal(viewApi.secondsLeft(1000, 1000), 0);
  assert.equal(viewApi.friendlyError(new Error("Error invoking remote method 'poke': Error: Pedido vencido. Faça o pareamento novamente.")), 'Pedido vencido. Faça o pareamento novamente.');
  assert.equal(viewApi.friendlyError(new Error('Operação cancelada.')), 'Operação cancelada.');
  assert.equal(viewApi.friendlyError(''), 'Não foi possível concluir a operação.');
});

test('origem HTTPS canônica: aceita o formato do contrato e recusa barra, caminho, IP e porta explícita 443', () => {
  for (const good of ['https://painel.rede.ts.net', 'https://meu-pc.minha-rede.ts.net', 'https://a.b.ts.net:8443'])
    assert.equal(viewApi.isOrigin(good), true, good);
  for (const bad of ['https://painel.rede.ts.net/', 'http://painel.rede.ts.net', 'https://painel.rede.ts.net/caminho',
    'https://192.168.0.10', 'https://localhost', 'https://painel.rede.ts.net:443', 'https://painel.rede.ts.net:0',
    'https://Painel.rede.ts.net', 'https://painel.rede.ts.net?x=1', 'https://user@painel.rede.ts.net', 'https://painel.ts.net',
    'https://painel.rede.ts.net#frag', '', 'https://painel.rede.ts.net:65536'])
    assert.equal(viewApi.isOrigin(bad), false, bad);
});

// --- Controlador com DOM e temporizadores simulados -------------------------
function fakeElement() {
  const listeners = new Map();
  const el = {
    children: [], hidden: false, disabled: false, checked: false, value: '', textContent: '', className: '',
    attributes: {}, onclick: null, onchange: null, onkeydown: null,
    classList: {
      values: new Set(),
      toggle(name, force) { const on = force === undefined ? !this.values.has(name) : force === true; if (on) this.values.add(name); else this.values.delete(name); return on; }
    },
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...nodes) { this.children = nodes; },
    setAttribute(name, value) { this.attributes[name] = String(value); },
    getAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null; },
    focus() { if (el._document) el._document.activeElement = el; },
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); }
  };
  return el;
}

function environment() {
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  const elements = new Map(ids.map(id => [id, fakeElement()]));
  let nowMs = new Date(2026, 11, 22, 15, 0, 0).getTime();
  const timers = new Map();
  let nextTimer = 1;
  const docListeners = new Map();
  const doc = {
    activeElement: null, hidden: false, visibilityState: 'visible',
    getElementById: id => elements.get(id) ?? null,
    createElement: () => fakeElement(),
    addEventListener(type, fn) { if (!docListeners.has(type)) docListeners.set(type, []); docListeners.get(type).push(fn); },
    dispatch(type) { for (const fn of docListeners.get(type) ?? []) fn({ type }); }
  };
  for (const el of elements.values()) el._document = doc;
  const winListeners = new Map();
  const win = {
    addEventListener(type, fn) { if (!winListeners.has(type)) winListeners.set(type, []); winListeners.get(type).push(fn); },
    dispatch(type) { for (const fn of winListeners.get(type) ?? []) fn({ type }); }
  };
  const calls = [];
  const handlers = new Map();
  const command = (name, value) => {
    calls.push({ name, value });
    if (!handlers.has(name)) return Promise.reject(new Error('Comando inesperado: ' + name));
    const handler = handlers.get(name);
    try { return Promise.resolve(typeof handler === 'function' ? handler(value, { now: nowMs, calls }) : structuredClone(handler)); }
    catch (error) { return Promise.reject(error); }
  };
  const setTimer = (fn, ms) => { const id = nextTimer++; timers.set(id, { fn, at: nowMs + ms }); return id; };
  const clearTimer = id => { timers.delete(id); };
  function advance(ms) {
    const target = nowMs + ms;
    for (;;) {
      let pick = null;
      for (const [id, timer] of timers) {
        if (timer.at <= target && (pick === null || timer.at < timers.get(pick).at)) pick = id;
      }
      if (pick === null) break;
      const timer = timers.get(pick);
      timers.delete(pick);
      nowMs = timer.at;
      timer.fn();
    }
    nowMs = target;
  }
  const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
  let visible = false;
  const view = viewApi.createMobileAccessView({
    document: doc, window: win, command, isVisible: () => visible, now: () => nowMs, setTimer, clearTimer
  });
  const el = id => elements.get(id);
  const setVisible = value => { visible = value; view.sync(); };
  const setNow = value => { nowMs = value; };
  return { view, doc, win, el, calls, handlers, advance, flush, setVisible, setNow, timers };
}

const estado = (extra = {}) => ({
  mobileAccess: { available: true, enabled: false }, passwordLock: { enabled: true }, ...extra
});
const statusBase = (extra = {}) => ({
  available: true, enabled: false, origin: '', port: null, devices: [], pair: null, actions: false, ...extra
});

test('controlador: indisponível desliga tudo; disponível consulta mobile-status ao abrir e só então libera', async () => {
  const env = environment();
  env.view.render({ mobileAccess: { available: false, enabled: false }, passwordLock: { enabled: false } });
  assert.equal(env.el('mobile-state').textContent, 'Indisponível');
  assert.match(env.el('mobile-reason').textContent, /versão beta instalada/);
  assert.equal(env.el('mobile-enabled').disabled, true);
  assert.equal(env.el('mobile-enabled').checked, false);
  assert.equal(env.el('mobile-check').disabled, true);
  assert.equal(env.el('mobile-origin').disabled, true);
  assert.equal(env.el('mobile-origin-apply').disabled, true);
  assert.equal(env.el('mobile-pair-open').disabled, true);
  assert.equal(env.el('mobile-revoke-all').disabled, true);
  env.setVisible(true);
  await env.flush();
  assert.equal(env.calls.length, 0, 'sem beta ou sem senha, a tela não consulta nada');

  env.handlers.set('mobile-status', statusBase());
  env.view.render(estado());
  await env.flush();
  assert.deepEqual(env.calls, [{ name: 'mobile-status', value: undefined }]);
  assert.equal(env.el('mobile-state').textContent, 'Disponível');
  assert.equal(env.el('mobile-reason').textContent, '');
  assert.equal(env.el('mobile-enabled').disabled, false);
  assert.equal(env.el('mobile-enabled').checked, false, 'desligado por padrão');
  assert.equal(env.el('mobile-check').disabled, false);
  assert.equal(env.el('mobile-origin-apply').disabled, false);
  assert.equal(env.el('mobile-origin').disabled, false);
  assert.equal(env.el('mobile-origin-current').textContent, 'Nenhum endereço salvo.');
  assert.equal(env.el('mobile-check-status').textContent, '');
  assert.equal(env.el('mobile-pair-open').disabled, true, 'server desligado não gera código');
});

test('controlador: código de 8 dígitos com contagem de 90 s, some ao expirar e some ao perder o foco', async () => {
  const env = environment();
  const t0 = new Date(2026, 11, 22, 15, 0, 0).getTime();
  env.handlers.set('mobile-status', (value, info) => {
    const left = 90 - Math.floor((info.now - t0) / 1000);
    return statusBase({ enabled: true, origin: 'https://painel.rede.ts.net', port: 52123,
      pair: left > 0 ? { code: '00428173', expiresIn: left } : null });
  });
  env.view.render(estado({ mobileAccess: { available: true, enabled: true } }));
  env.setVisible(true);
  await env.flush();
  assert.equal(env.el('mobile-pair-region').hidden, false);
  assert.equal(env.el('mobile-pair-code').textContent, '00428173');
  assert.equal(env.el('mobile-pair-code').hidden, false);
  assert.equal(env.el('mobile-pair-expiry').textContent, 'Expira em 90 s');
  assert.equal(env.el('mobile-pair-actions').hidden, true);
  assert.equal(env.el('mobile-pair-open').disabled, false);
  env.advance(1000);
  assert.match(env.el('mobile-pair-expiry').textContent, /^Expira em (89|90) s$/);
  env.advance(90000);
  await env.flush();
  assert.equal(env.el('mobile-pair-region').hidden, true);
  assert.equal(env.el('mobile-pair-code').textContent, '');
  assert.equal(env.el('mobile-pair-fingerprint').textContent, '');
  assert.match(env.el('mobile-note').textContent, /O código expirou|expirou/);

  // Perder o foco da página apaga o código na hora; voltar não o traz de novo sozinho.
  const env2 = environment();
  env2.handlers.set('mobile-status', statusBase({ enabled: true, origin: 'https://painel.rede.ts.net', port: 52123,
    pair: { code: '90001234', expiresIn: 80 } }));
  env2.view.render(estado({ mobileAccess: { available: true, enabled: true } }));
  env2.setVisible(true);
  await env2.flush();
  assert.equal(env2.el('mobile-pair-code').textContent, '90001234');
  env2.win.dispatch('blur');
  assert.equal(env2.el('mobile-pair-code').textContent, '');
  assert.equal(env2.el('mobile-pair-region').hidden, true);
  env2.win.dispatch('focus');
  await env2.flush();
  assert.equal(env2.el('mobile-pair-code').textContent, '', 'o código não reaparece sozinho ao voltar o foco');
  env2.advance(2000);
  await env2.flush();
  assert.equal(env2.el('mobile-pair-code').textContent, '');
  env2.doc.visibilityState = 'hidden'; env2.doc.hidden = true; env2.doc.dispatch('visibilitychange');
  assert.equal(env2.el('mobile-pair-code').textContent, '');
});

test('controlador: pedido pendente mostra a impressão e aprova/nega com id e impressão exibidos', async () => {
  const env = environment();
  env.handlers.set('mobile-status', statusBase({ enabled: true, origin: 'https://painel.rede.ts.net', port: 52123,
    pair: { id: 'AbCdEfGhIjKl', fingerprint: 'A1B2-C3D4-E5F6-0718', expiresIn: 60 } }));
  env.handlers.set('mobile-pair-approve', statusBase({ enabled: true, origin: 'https://painel.rede.ts.net', port: 52123,
    devices: [{ id: 'AbCdEfGhIjKl', issuedAt: 1000, lastUsedAt: 1000, expiresAt: 5000 }] }));
  env.view.render(estado({ mobileAccess: { available: true, enabled: true } }));
  env.setVisible(true);
  await env.flush();
  assert.equal(env.el('mobile-pair-code').textContent, '');
  assert.equal(env.el('mobile-pair-fingerprint').textContent, 'A1B2-C3D4-E5F6-0718');
  assert.equal(env.el('mobile-pair-fingerprint').hidden, false);
  assert.equal(env.el('mobile-pair-actions').hidden, false);
  assert.equal(env.el('mobile-pair-approve').disabled, false);
  assert.match(env.el('mobile-pair-title').textContent, /Pedido recebido/);
  assert.match(env.el('mobile-pair-expiry').textContent, /^Expira em (59|60) s$/);
  env.el('mobile-pair-approve').onclick();
  const call = env.calls.at(-1);
  assert.deepEqual(call, { name: 'mobile-pair-approve', value: { id: 'AbCdEfGhIjKl', fingerprint: 'A1B2-C3D4-E5F6-0718', approve: true } });
  assert.deepEqual(Object.keys(call.value).sort(), ['approve', 'fingerprint', 'id'], 'sem expiresIn');
  assert.equal(env.el('mobile-pair-approve').disabled, true, 'desativa enquanto o comando responde');
  await env.flush();
  assert.equal(env.el('mobile-pair-region').hidden, true);
  assert.equal(env.el('mobile-devices').children.length, 1);
  assert.equal(env.el('mobile-devices').children[0].children[1].textContent, 'Revogar');
  assert.equal(env.el('mobile-devices').children[0].children[1].getAttribute('aria-label'), 'Revogar aparelho AbCdEfGhIjKl');

  // Negar manda approve:false com os mesmos campos.
  const env2 = environment();
  env2.handlers.set('mobile-status', statusBase({ enabled: true, origin: 'https://painel.rede.ts.net', port: 52123,
    pair: { id: 'AbCdEfGhIjKl', fingerprint: 'A1B2-C3D4-E5F6-0718', expiresIn: 60 } }));
  env2.handlers.set('mobile-pair-approve', statusBase({ enabled: true, origin: 'https://painel.rede.ts.net', port: 52123 }));
  env2.view.render(estado({ mobileAccess: { available: true, enabled: true } }));
  env2.setVisible(true);
  await env2.flush();
  env2.el('mobile-pair-deny').onclick();
  assert.deepEqual(env2.calls.at(-1), { name: 'mobile-pair-approve', value: { id: 'AbCdEfGhIjKl', fingerprint: 'A1B2-C3D4-E5F6-0718', approve: false } });
  await env2.flush();
  assert.equal(env2.el('mobile-pair-region').hidden, true);
  assert.equal(env2.el('mobile-devices').children.length, 0);
});

test('controlador: código pedido pelo botão aparece depois do diálogo nativo, mesmo com a janela sem foco durante ele', async () => {
  const env = environment();
  let resolvePair;
  const pairResult = new Promise(resolve => { resolvePair = resolve; });
  const comCodigo = statusBase({ enabled: true, origin: 'https://painel.rede.ts.net', port: 52123,
    pair: { code: '13572468', expiresIn: 90 } });
  env.handlers.set('mobile-status', statusBase({ enabled: true, origin: 'https://painel.rede.ts.net', port: 52123 }));
  env.handlers.set('mobile-pair-open', () => pairResult);
  env.view.render(estado({ mobileAccess: { available: true, enabled: true } }));
  env.setVisible(true);
  await env.flush();
  assert.equal(env.el('mobile-pair-open').disabled, false);
  env.el('mobile-pair-open').onclick();
  assert.equal(env.calls.at(-1).name, 'mobile-pair-open');
  // O diálogo nativo do app tira o foco da janela antes de o código existir.
  env.win.dispatch('blur');
  await env.flush();
  resolvePair(comCodigo);
  await env.flush();
  assert.equal(env.el('mobile-pair-code').textContent, '', 'sem foco, o código ainda não fica na tela');
  assert.equal(env.el('mobile-pair-region').hidden, true);
  // Ao voltar o foco, o status relido traz o código pedido pelo usuário.
  env.handlers.set('mobile-status', comCodigo);
  env.win.dispatch('focus');
  await env.flush();
  assert.equal(env.el('mobile-pair-code').textContent, '13572468');
  assert.equal(env.el('mobile-pair-region').hidden, false);
  // Perder o foco depois de exibido volta a apagar o código.
  env.win.dispatch('blur');
  assert.equal(env.el('mobile-pair-code').textContent, '');
});

test('controlador: o endereço só é salvo pelo botão, depois de validado; sugestão nunca é aplicada sozinha', async () => {
  const env = environment();
  env.handlers.set('mobile-status', statusBase());
  env.handlers.set('mobile-serve-check', { checkedAt: Date.now(), installed: true, connected: true, magicDNS: true, https: true,
    funnel: false, conflict443: false, suggestedOrigin: 'https://painel.rede.ts.net',
    instructions: ['Confirme o endereço sugerido.'], command: null });
  env.handlers.set('mobile-set-origin', value => statusBase({ origin: value }));
  env.view.render(estado());
  env.setVisible(true);
  await env.flush();
  env.el('mobile-check').onclick();
  await env.flush();
  assert.equal(env.el('mobile-suggested').textContent, 'https://painel.rede.ts.net');
  assert.equal(env.el('mobile-origin').value, '', 'a sugestão não é aplicada sozinha no campo');
  assert.equal(env.calls.filter(call => call.name === 'mobile-set-origin').length, 0);
  env.el('mobile-origin').value = 'https://painel.rede.ts.net/';
  env.el('mobile-origin-apply').onclick();
  await env.flush();
  assert.equal(env.el('mobile-error').textContent, viewApi.ORIGIN_HINT);
  assert.equal(env.calls.filter(call => call.name === 'mobile-set-origin').length, 0, 'barra no final é recusada antes do IPC');
  env.el('mobile-origin').value = 'https://painel.rede.ts.net';
  env.el('mobile-origin-apply').onclick();
  await env.flush();
  const call = env.calls.find(entry => entry.name === 'mobile-set-origin');
  assert.deepEqual(call, { name: 'mobile-set-origin', value: 'https://painel.rede.ts.net' });
  assert.equal(env.el('mobile-error').textContent, '');
  assert.equal(env.el('mobile-origin-current').textContent, 'Endereço salvo: https://painel.rede.ts.net');
  assert.match(env.el('mobile-note').textContent, /Endereço salvo\. O acesso foi desligado/);
});

test('controlador: Verificar Tailscale desativa o botão, mostra o diagnóstico e descarta resultado se porta/origem mudar', async () => {
  const env = environment();
  let resolveCheck;
  const pending = new Promise(resolve => { resolveCheck = resolve; });
  env.handlers.set('mobile-status', statusBase({ enabled: true, origin: 'https://painel.rede.ts.net', port: 52123 }));
  env.handlers.set('mobile-serve-check', () => pending);
  env.view.render(estado({ mobileAccess: { available: true, enabled: true } }));
  env.setVisible(true);
  await env.flush();
  const before = env.calls.filter(call => call.name === 'mobile-status').length;
  env.el('mobile-check').onclick();
  assert.deepEqual(env.calls.at(-1), { name: 'mobile-serve-check', value: undefined });
  assert.equal(env.el('mobile-check').disabled, true);
  assert.match(env.el('mobile-check-status').textContent, /Verificando o Tailscale/);
  await env.flush();
  assert.equal(env.calls.filter(call => call.name === 'mobile-serve-check').length, 1, 'não repete a consulta em loop');
  resolveCheck({ checkedAt: new Date(2026, 11, 22, 15, 0, 0).getTime(), installed: true, connected: true, magicDNS: false,
    https: true, funnel: true, conflict443: false, suggestedOrigin: 'https://painel.rede.ts.net',
    instructions: ['Funnel detectado: não prossiga.'], command: '& "C:\\Program Files\\Tailscale\\tailscale.exe" serve --https=443 http://127.0.0.1:52123' });
  await env.flush();
  assert.equal(env.el('mobile-check').disabled, false);
  assert.equal(env.el('mobile-check-list').children.length, 6);
  const rows = env.el('mobile-check-list').children.map(row => row.children.map(cell => cell.textContent));
  assert.ok(rows.some(([label, text]) => label === 'MagicDNS ligado' && text === 'Não'));
  assert.ok(rows.some(([label, text]) => label === 'Funnel (publicação pública)' && text === 'Sim'));
  assert.match(env.el('mobile-check-status').textContent, /^Verificado às \d\d:\d\d · há pontos para conferir abaixo$/);
  assert.equal(env.el('mobile-instructions-box').hidden, false);
  assert.match(env.el('mobile-instructions').children.map(item => item.textContent).join(' '), /Funnel detectado/);
  assert.equal(env.el('mobile-serve-box').hidden, false);
  assert.match(env.el('mobile-serve-command').textContent, /serve --https=443 http:\/\/127\.0\.0\.1:52123/);
  assert.equal(env.el('mobile-suggested').textContent, 'https://painel.rede.ts.net');
  env.advance(4000);
  await env.flush();
  assert.equal(env.calls.filter(call => call.name === 'mobile-serve-check').length, 1, 'a verificação não foi consultada de novo');
  // Nova porta no status local: o diagnóstico anterior deixa de valer.
  env.handlers.set('mobile-status', statusBase({ enabled: true, origin: 'https://painel.rede.ts.net', port: 52124 }));
  env.advance(4000);
  await env.flush();
  assert.equal(env.el('mobile-serve-command').textContent, '');
  assert.equal(env.el('mobile-check-list').children.length, 0);
  assert.equal(env.el('mobile-serve-box').hidden, true);
  assert.equal(env.el('mobile-suggested').textContent, '—');
});

test('controlador: lista de aparelhos, Revogar e Revogar todos usam os comandos do contrato', async () => {
  const env = environment();
  const base = new Date(2026, 11, 22, 15, 0, 0).getTime();
  const devices = (count) => Array.from({ length: count }, (_, i) => ({
    id: 'Aparelho' + String(i + 1).padStart(4, '0'), issuedAt: base - 3600000 + i, lastUsedAt: base - 60000 + i,
    expiresAt: base + 3600000 + i
  }));
  let currentDevices = devices(2);
  env.handlers.set('mobile-status', () => statusBase({ enabled: true, origin: 'https://painel.rede.ts.net', port: 52123, devices: currentDevices }));
  env.handlers.set('mobile-revoke', id => { currentDevices = currentDevices.filter(d => d.id !== id); return statusBase({ enabled: true, origin: 'https://painel.rede.ts.net', port: 52123, devices: currentDevices }); });
  env.handlers.set('mobile-revoke-all', () => { currentDevices = []; return statusBase({ enabled: true, origin: 'https://painel.rede.ts.net', port: 52123, devices: [] }); });
  env.view.render(estado({ mobileAccess: { available: true, enabled: true } }));
  env.setVisible(true);
  await env.flush();
  assert.equal(env.el('mobile-devices').children.length, 2);
  assert.equal(env.el('mobile-devices-empty').hidden, true);
  const first = env.el('mobile-devices').children[0];
  assert.equal(first.children[0].children[0].textContent, 'Aparelho0001');
  assert.match(first.children[0].children[1].textContent, /^criado em /);
  assert.match(first.children[0].children[2].textContent, /^último uso em /);
  assert.match(first.children[0].children[3].textContent, /^expira em /);
  assert.equal(first.children[1].textContent, 'Revogar');
  assert.equal(env.el('mobile-revoke-all').disabled, false);
  first.children[1].onclick();
  assert.deepEqual(env.calls.at(-1), { name: 'mobile-revoke', value: 'Aparelho0001' });
  await env.flush();
  assert.equal(env.el('mobile-devices').children.length, 1);
  assert.equal(env.el('mobile-devices').children[0].children[0].children[0].textContent, 'Aparelho0002');
  env.el('mobile-revoke-all').onclick();
  assert.deepEqual(env.calls.at(-1), { name: 'mobile-revoke-all', value: undefined });
  await env.flush();
  assert.equal(env.el('mobile-devices').children.length, 0);
  assert.equal(env.el('mobile-devices-empty').textContent, 'Nenhum aparelho autorizado.');
  assert.equal(env.el('mobile-devices-empty').hidden, false);
  assert.equal(env.el('mobile-revoke-all').disabled, true);
});

test('controlador: Revogar todos também é duas etapas na tela (classe action-danger) e o erro fica no role=alert', async () => {
  assert.match(html, /<button type="button" class="action-danger" id="mobile-revoke-all">Revogar todos<\/button>/);
  const env = environment();
  env.handlers.set('mobile-status', statusBase({ enabled: true, origin: 'https://painel.rede.ts.net', port: 52123,
    pair: { code: '12345678', expiresIn: 90 } }));
  env.handlers.set('mobile-serve-check', () => { throw new Error("Error invoking remote method 'poke': Error: Operação cancelada."); });
  env.view.render(estado({ mobileAccess: { available: true, enabled: true } }));
  env.setVisible(true);
  await env.flush();
  assert.equal(env.el('mobile-pair-code').textContent, '12345678');
  env.el('mobile-check').onclick();
  await env.flush();
  assert.equal(env.el('mobile-error').textContent, 'Operação cancelada.');
  assert.equal(env.el('mobile-pair-code').textContent, '', 'em erro o código some');
  assert.equal(env.el('mobile-pair-region').hidden, true);
  assert.equal(env.el('mobile-note').textContent, '');
});

test('controlador: consulta sem sobreposição, descarta resposta atrasada ao sair e para de consultar escondido', async () => {
  const env = environment();
  let hold = false, heldResolve = null;
  env.handlers.set('mobile-status', () => hold
    ? new Promise(resolve => { heldResolve = resolve; })
    : statusBase({ enabled: true, origin: 'https://painel.rede.ts.net', port: 52123, devices: [] }));
  env.view.render(estado({ mobileAccess: { available: true, enabled: true } }));
  env.setVisible(true);
  await env.flush();
  const first = env.calls.filter(call => call.name === 'mobile-status').length;
  assert.equal(first, 1);
  // Próxima consulta fica pendente; mesmo passando mais um intervalo, não abre outra.
  hold = true;
  env.advance(4000);
  await env.flush();
  const pendingCalls = env.calls.filter(call => call.name === 'mobile-status').length;
  assert.equal(pendingCalls, 2);
  env.advance(4000);
  await env.flush();
  assert.equal(env.calls.filter(call => call.name === 'mobile-status').length, 2, 'não sobrepõe consultas');
  // Sair da tela invalida a resposta atrasada e para os temporizadores.
  env.setVisible(false);
  heldResolve(statusBase({ enabled: true, origin: 'https://painel.rede.ts.net', port: 59999, devices: [] }));
  await env.flush();
  assert.equal(env.el('mobile-origin-current').textContent, '', 'a resposta atrasada não foi aplicada');
  const callsAfterLeave = env.calls.length;
  env.advance(20000);
  await env.flush();
  assert.equal(env.calls.length, callsAfterLeave, 'fora da tela não consulta');
  assert.equal(env.el('mobile-check').disabled, true);
  assert.equal(env.el('mobile-pair-region').hidden, true);
  // Ao reabrir, relê o status e não fica preso à consulta antiga.
  hold = false;
  env.setVisible(true);
  await env.flush();
  assert.ok(env.calls.filter(call => call.name === 'mobile-status').length >= 3);
  assert.equal(env.el('mobile-origin-current').textContent, 'Endereço salvo: https://painel.rede.ts.net');
});

test('controlador: clearPasswords apaga código, aparelhos, diagnóstico e estado local', async () => {
  const env = environment();
  env.handlers.set('mobile-status', statusBase({ enabled: true, origin: 'https://painel.rede.ts.net', port: 52123,
    devices: [{ id: 'AbCdEfGhIjKl', issuedAt: 1000, lastUsedAt: 2000, expiresAt: 3000 }],
    pair: { code: '12345678', expiresIn: 90 } }));
  env.view.render(estado({ mobileAccess: { available: true, enabled: true } }));
  env.setVisible(true);
  await env.flush();
  assert.equal(env.el('mobile-pair-code').textContent, '12345678');
  assert.equal(env.el('mobile-devices').children.length, 1);
  env.view.clearPasswords();
  assert.equal(env.el('mobile-pair-code').textContent, '');
  assert.equal(env.el('mobile-pair-region').hidden, true);
  assert.equal(env.el('mobile-devices').children.length, 0);
  assert.equal(env.el('mobile-origin-current').textContent, '');
  assert.equal(env.el('mobile-check-status').textContent, '');
});

test('controlador: opt-in de ações fica desligado por padrão, pede o comando próprio e reflete o status', async () => {
  const env = environment();
  let actions = false;
  env.handlers.set('mobile-status', () => statusBase({ enabled: true, actions }));
  env.handlers.set('mobile-actions-opt-in', value => { actions = value === true; return statusBase({ enabled: true, actions }); });
  env.view.render(estado({ mobileAccess: { available: true, enabled: true } }));
  env.setVisible(true);
  await env.flush();
  assert.equal(env.el('mobile-actions-enabled').checked, false, 'desligado por padrão');
  assert.equal(env.el('mobile-actions-enabled').disabled, false);
  env.el('mobile-actions-enabled').checked = true;
  env.el('mobile-actions-enabled').onchange();
  await env.flush();
  assert.deepEqual(env.calls.at(-1), { name: 'mobile-actions-opt-in', value: true });
  assert.equal(env.el('mobile-actions-enabled').checked, true);
  assert.match(env.el('mobile-note').textContent, /Cada pedido do celular ainda pede sua confirmação aqui no PC/);
  env.el('mobile-actions-enabled').checked = false;
  env.el('mobile-actions-enabled').onchange();
  await env.flush();
  assert.deepEqual(env.calls.at(-1), { name: 'mobile-actions-opt-in', value: false });
  assert.equal(env.el('mobile-actions-enabled').checked, false);
});
