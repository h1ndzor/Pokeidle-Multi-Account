'use strict';

// Ações nomeadas do celular: lista fechada, opt-in desligado por padrão,
// confirmação no PC, uso único, validade e recusa por padrão.
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  LABELS, NAMES, validAction, intentOp, confirmOp, parseIntentOp, parseConfirmOp,
  validOp, summary, createMobileHolds, createMobileActions
} = require('../src/mobile-actions');

const id = 'MDEyMzQ1Njc4OWFiY2RlZg'; // 22 caracteres, igual ao randomBytes do fixture

function fixture(opts = {}) {
  const events = [], dialogs = [];
  let answer = opts.answer ?? true, time = 1000, huge = false, checks = 0, applies = 0;
  let mono = 5000, hugeMono = false, throwWall = false;
  let enabled = opts.enabled ?? false, active = opts.active ?? true;
  const pendingAnswers = [];
  let manual = opts.manualConfirm === true;
  const state = { action: 'hunt.pause', account: 1, okCheck: true, okApply: true, throwCheck: false, throwApply: false };
  const actions = createMobileActions({
    enabled: () => enabled,
    active: () => active,
    check: () => { checks++; if (state.throwCheck) throw new Error('check'); return state.okCheck; },
    apply: () => { applies++; if (state.throwApply) throw new Error('apply'); return state.okApply; },
    confirm: (message, detail) => {
      dialogs.push([message, detail]);
      return manual ? new Promise(resolve => pendingAnswers.push(resolve)) : answer;
    },
    audit: { record: (event, device, detail) => events.push([event, device, detail]) },
    now: () => { if (throwWall) throw new Error('relógio'); return huge ? Number.MAX_SAFE_INTEGER + 1 : time; },
    monotonic: () => (hugeMono ? NaN : mono),
    randomBytes: () => Buffer.from('0123456789abcdef')
  });
  return {
    actions, events, dialogs, state,
    set enabled(v) { enabled = v; }, get enabled() { return enabled; },
    set active(v) { active = v; }, get active() { return active; },
    set answer(v) { answer = v; },
    set manual(v) { manual = v; },
    resolveNext(v) { const resolve = pendingAnswers.shift(); assert.ok(resolve, 'havia diálogo aberto'); resolve(v); },
    get openDialogs() { return pendingAnswers.length; },
    advance(ms) { time += ms; mono += ms; },
    advanceWall(ms) { time += ms; },
    advanceMono(ms) { mono += ms; },
    backWall(ms) { time -= ms; },
    backMono(ms) { mono -= ms; },
    set mono(v) { mono = v; },
    set huge(v) { huge = v; },
    set hugeMono(v) { hugeMono = v; },
    set throwWall(v) { throwWall = v; },
    get checks() { return checks; }, get applies() { return applies; }
  };
}
const flush = () => new Promise(resolve => setImmediate(resolve));
const ask = (f, action = 'hunt.pause', account = 1) => f.actions.intent({ action, account, deviceId: 'aparelho-1' });
const confirm = (f, extra = {}) => f.actions.confirm({ id, deviceId: 'aparelho-1', ...extra });

test('ações: lista fechada, rótulos fixos e operações assinadas', () => {
  assert.deepEqual(NAMES, ['hunt.pause', 'hunt.resume', 'alerts.mute', 'alerts.unmute']);
  assert.deepEqual(Object.keys(LABELS), NAMES);
  for (const action of NAMES) {
    for (let account = 0; account < 4; account++) {
      assert.equal(validAction(action, account), true);
      assert.equal(intentOp(action, account), 'acao-intencao/' + action + '/' + account);
      assert.deepEqual(parseIntentOp(intentOp(action, account)), { action, account });
      assert.equal(validOp(intentOp(action, account)), true);
    }
  }
  for (const [action, account] of [['hunt.pause', 4], ['hunt.pause', -1], ['hunt.pause', 1.5], ['hunt.pause', '1'],
    ['hunt.stop', 1], ['', 1], [null, 1], ['__proto__', 1], ['constructor', 0]]) {
    assert.equal(validAction(action, account), false);
    assert.equal(intentOp(action, account), null);
  }
  assert.equal(confirmOp(id), 'acao-confirmar/' + id);
  assert.equal(parseConfirmOp(confirmOp(id)), id);
  assert.equal(validOp('acao-confirmar/' + id), true);
  for (const op of ['', 'snapshot ', 'acao-intencao/hunt.pause/9', 'acao-intencao/hunt.pause/1 ',
    'acao-confirmar/curto', 'acao-confirmar/' + id + 'x', null, {}, 1]) assert.equal(validOp(op), false);
  assert.equal(summary('alerts.mute', 2), 'Silenciar avisos da conta 3');
  assert.equal(summary('hunt.resume', 9), '');
  assert.equal(summary('outro', 1), '');
});

test('ações: recusa por padrão — opt-in desligado não cria pedido, não abre diálogo e não age', async () => {
  const f = fixture();
  const r = await ask(f);
  assert.equal(r.ok, false);
  assert.equal(r.status, 403);
  assert.equal(f.dialogs.length, 0);
  assert.equal(f.applies, 0);
  assert.deepEqual(f.events, [['action-off', 'aparelho-1', 'Pausar hunt automática da conta 2']]);
  assert.equal((await confirm(f)).ok, false);
});

test('ações: ação fora da lista ou conta inválida é recusada mesmo com opt-in ligado', async () => {
  const f = fixture({ enabled: true });
  for (const [action, account] of [['hunt.stop', 1], ['alerts.mute', 4], ['alerts.mute', '1'], ['', 0], ['__proto__', 0]]) {
    const r = await f.actions.intent({ action, account, deviceId: 'aparelho-1' });
    assert.equal(r.ok, false);
    assert.equal(r.status, 403);
  }
  assert.equal(f.dialogs.length, 0);
  assert.equal(f.applies, 0);
  assert.ok(f.events.every(([event]) => event === 'action-denied'));
});

test('ações: condição falsa, exceção na checagem ou relógio inválido não viram ação', async () => {
  const f = fixture({ enabled: true });
  f.state.okCheck = false;
  assert.equal((await ask(f)).ok, false);
  f.state.okCheck = true; f.state.throwCheck = true;
  assert.equal((await ask(f)).ok, false);
  f.state.throwCheck = false; f.huge = true;
  assert.equal((await ask(f)).ok, false);
  assert.equal(f.dialogs.length, 0);
  assert.equal(f.applies, 0);
});

test('ações: PC nega ou diálogo lança erro — nada é aplicado', async () => {
  const f = fixture({ enabled: true, answer: false });
  assert.equal((await ask(f)).ok, true);
  await flush();
  assert.equal((await confirm(f)).ok, false);
  assert.equal(f.applies, 0);
  assert.ok(f.events.some(([event]) => event === 'action-denied'));
  const failing = createMobileActions({
    enabled: () => true, active: () => true, check: () => true, apply: () => { throw new Error('não devia aplicar'); },
    confirm: () => { throw new Error('diálogo falhou'); }, audit: { record: () => {} }, randomBytes: () => Buffer.from('0123456789abcdef')
  });
  const r = failing.intent({ action: 'alerts.mute', account: 0, deviceId: 'aparelho-1' });
  assert.equal(r.ok, true);
  await flush();
  assert.equal(failing.confirm({ id: r.body.id, deviceId: 'aparelho-1' }).ok, false);
});

test('ações: sem opt-in ou sem sessão viva, o pedido nem nasce', async () => {
  for (const opts of [{ enabled: false }, { enabled: true, active: false }]) {
    const f = fixture(opts);
    const r = await ask(f);
    assert.equal(r.ok, false);
    assert.equal(r.status, 403);
    assert.equal(f.dialogs.length, 0);
    assert.equal(f.applies, 0);
  }
});

test('ações: aprovada no PC, confirmada uma vez e aplicada uma única vez', async () => {
  const f = fixture({ enabled: true });
  const r = await ask(f);
  assert.equal(r.ok, true);
  assert.equal(r.status, 202);
  assert.deepEqual(r.body, { id, action: 'hunt.pause', account: 1,
    summary: 'Pausar hunt automática da conta 2', expiresIn: 30 });
  assert.equal(f.applies, 0);
  const early = await confirm(f);
  assert.equal(early.status, 202);
  assert.deepEqual(early.body, { state: 'pending', expiresIn: 30 });
  await flush();
  assert.equal(f.dialogs.length, 1);
  assert.match(f.dialogs[0][0], /Permitir ação pelo celular\?/);
  assert.match(f.dialogs[0][1], /Pausar hunt automática da conta 2/);
  assert.equal(f.applies, 0);
  const done = await confirm(f);
  assert.equal(done.ok, true);
  assert.equal(done.status, 200);
  assert.deepEqual(done.body, { state: 'done', action: 'hunt.pause', account: 1 });
  assert.equal(f.applies, 1);
  assert.ok(f.events.some(([event]) => event === 'action-asked'));
  assert.ok(f.events.some(([event]) => event === 'action-done'));
  const again = await confirm(f);
  assert.equal(again.ok, false);
  assert.equal(f.applies, 1);
});

test('ações: pedido vence em 30 s, id de outro aparelho não confirma e novo pedido espera o anterior', async () => {
  const f = fixture({ enabled: true });
  const r = await ask(f);
  await flush();
  assert.notEqual((await confirm(f, { deviceId: 'aparelho-2' })).ok, true);
  const second = await ask(f, 'alerts.mute', 0);
  assert.equal(second.ok, false);
  assert.equal(second.status, 409);
  f.advance(30_000);
  const late = await confirm(f);
  assert.equal(late.ok, false);
  assert.equal(late.status, 409);
  assert.equal(f.applies, 0);
  assert.ok(f.events.some(([event]) => event === 'action-expired'));
  // Depois de vencer, outro pedido pode ser feito.
  assert.equal((await ask(f, 'alerts.mute', 0)).ok, true);
});

test('ações: estado mudou ou efeito falhou depois do PC — recusa sem repetir e consome o pedido', async () => {
  for (const change of ['check', 'apply-false', 'apply-throw']) {
    const f = fixture({ enabled: true });
    const r = await ask(f);
    await flush();
    if (change === 'check') f.state.okCheck = false;
    if (change === 'apply-false') f.state.okApply = false;
    if (change === 'apply-throw') f.state.throwApply = true;
    const c = await confirm(f);
    assert.equal(c.ok, false);
    assert.equal(c.status, 409);
    assert.ok(f.applies <= 1);
    assert.equal((await confirm(f)).ok, false);
    assert.ok(!f.events.some(([event]) => event === 'action-done'));
  }
});

test('ações: travas temporárias são só em memória, por conta válida e independentes', () => {
  const h = createMobileHolds();
  for (const account of [null, undefined, -1, 4, 1.5, '0']) {
    assert.equal(h.paused(account), false);
    assert.equal(h.muted(account), false);
    assert.equal(h.pause(account), false);
    assert.equal(h.mute(account), false);
    assert.equal(h.resume(account), false);
    assert.equal(h.unmute(account), false);
  }
  assert.equal(h.pause(0), true);
  assert.equal(h.pause(0), false);
  assert.equal(h.paused(0), true);
  assert.equal(h.paused(1), false);
  assert.equal(h.muted(0), false);
  assert.equal(h.mute(0), true);
  assert.equal(h.mute(0), false);
  assert.equal(h.paused(0), true);
  assert.equal(h.resume(0), true);
  assert.equal(h.muted(0), true);
  assert.equal(h.paused(0), false);
  assert.equal(h.unmute(0), true);
  assert.equal(h.muted(0), false);
  assert.equal(h.resume(0), false);
});

test('ações: prazo de 30 s vence pelo primeiro relógio (civil ou monotônico)', async () => {
  for (const [wall, mono] of [[29_000, 31_000], [31_000, 29_000]]) {
    const f = fixture({ enabled: true });
    assert.equal((await ask(f)).ok, true);
    await flush();
    f.advanceWall(wall);
    f.advanceMono(mono);
    const c = await confirm(f);
    assert.equal(c.ok, false);
    assert.equal(c.status, 409);
    assert.equal(f.applies, 0);
    assert.ok(f.events.some(([event]) => event === 'action-expired'));
  }
  // Aos 30 s exatos em ambos os relógios também vence.
  const f = fixture({ enabled: true });
  await ask(f);
  await flush();
  f.advanceWall(30_000);
  f.advanceMono(30_000);
  assert.equal((await confirm(f)).status, 409);
  assert.equal(f.applies, 0);
});

test('ações: leitura inválida ou regressiva de qualquer relógio invalida o pedido', async () => {
  const modes = ['wall-back', 'mono-back', 'wall-huge', 'mono-nan', 'throw'];
  for (const mode of modes) {
    const f = fixture({ enabled: true });
    assert.equal((await ask(f)).ok, true);
    await flush();
    if (mode === 'wall-back') f.backWall(1);
    if (mode === 'mono-back') f.backMono(1);
    if (mode === 'wall-huge') f.huge = true;
    if (mode === 'mono-nan') f.hugeMono = true;
    if (mode === 'throw') f.throwWall = true;
    const c = await confirm(f);
    assert.equal(c.ok, false, mode);
    assert.equal(c.status, 403, mode);
    assert.equal(f.applies, 0, mode);
    assert.ok(f.events.some(([event]) => event === 'action-expired'), mode);
    // Restabelecido o relógio, o pedido já invalidado não volta a valer.
    f.huge = false; f.hugeMono = false; f.throwWall = false; f.mono = 5000;
    if (mode === 'wall-back') f.advanceWall(1);
    const again = await confirm(f);
    assert.equal(again.ok, false, mode);
    assert.equal(again.status, 409, mode);
    assert.equal(f.applies, 0, mode);
  }
});

test('ações: cancelar registra uma única invalidação auditada, sem duplicar negação já registrada', async () => {
  // Cancelar com diálogo em voo: um desfecho terminal fixo; resposta tardia não aplica.
  const f = fixture({ enabled: true, manualConfirm: true });
  assert.equal(ask(f).ok, true);
  await flush();
  assert.equal(f.dialogs.length, 1);
  assert.equal(f.openDialogs, 1);
  assert.equal(f.actions.cancel(), true);
  assert.equal(f.actions.cancel(), false);
  assert.equal(f.actions.cancel('action-off'), false);
  f.resolveNext(true);
  await flush();
  assert.equal(f.applies, 0);
  assert.deepEqual(f.events.filter(([event]) => event === 'action-cancelled'),
    [['action-cancelled', 'aparelho-1', 'Pausar hunt automática da conta 2']]);
  assert.equal(f.events.filter(([event]) => event === 'action-asked').length, 1);
  assert.equal(f.events.filter(([event]) => event === 'action-done').length, 0);
  // PC negou: a confirmação seguinte não repete a negativa já registrada.
  const denied = fixture({ enabled: true, answer: false });
  assert.equal((await ask(denied)).ok, true);
  await flush();
  assert.equal((await confirm(denied)).ok, false);
  assert.equal(denied.applies, 0);
  assert.equal(denied.events.filter(([event]) => event === 'action-denied').length, 1);
  // Expirar registra uma única vez; cancelar depois não acrescenta evento.
  const expired = fixture({ enabled: true });
  assert.equal((await ask(expired)).ok, true);
  await flush();
  expired.advance(30_000);
  assert.equal((await confirm(expired)).ok, false);
  assert.equal(expired.actions.cancel(), false);
  assert.equal(expired.events.filter(([event]) => event === 'action-expired').length, 1);
  assert.equal(expired.events.filter(([event]) => event === 'action-cancelled').length, 0);
  // Opt-in desligado antes da confirmação: um único motivo auditado.
  const off = fixture({ enabled: true });
  assert.equal((await ask(off)).ok, true);
  await flush();
  off.enabled = false;
  assert.equal((await confirm(off)).ok, false);
  assert.equal(off.applies, 0);
  assert.equal(off.events.filter(([event]) => event === 'action-off').length, 1);
  assert.equal(off.events.filter(([event]) => event === 'action-denied').length, 0);
});

test('ações: no máximo um diálogo de ação em voo; pedido novo espera o antigo sair e resposta tardia não aplica', async () => {
  const f = fixture({ enabled: true, manualConfirm: true });
  assert.equal(ask(f).ok, true);
  await flush();
  assert.equal(f.dialogs.length, 1);
  assert.equal(f.openDialogs, 1);
  // O pedido vence com o diálogo ainda aberto; novo pedido é recusado sem abrir outro.
  f.advance(30_000);
  const blocked = ask(f, 'alerts.mute', 0);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.status, 409);
  assert.equal(f.dialogs.length, 1);
  assert.equal(f.openDialogs, 1);
  assert.equal(f.applies, 0);
  assert.ok(f.events.some(([event]) => event === 'action-expired'));
  // Resposta tardia do diálogo antigo não aplica nem abre caminho para o pedido já recusado.
  f.resolveNext(true);
  await flush();
  assert.equal(f.openDialogs, 0);
  assert.equal(f.applies, 0);
  assert.ok(!f.events.some(([event]) => event === 'action-done'));
  // Só depois de o diálogo sair um novo pedido abre um novo diálogo (um por vez).
  const next = ask(f, 'alerts.mute', 0);
  assert.equal(next.ok, true);
  await flush();
  assert.equal(f.dialogs.length, 2);
  assert.equal(f.openDialogs, 1);
  f.resolveNext(true);
  await flush();
  const done = await confirm(f);
  assert.equal(done.ok, true);
  assert.equal(done.status, 200);
  assert.equal(done.effect, true);
  assert.equal(f.applies, 1);
});

test('ações: pedido cancelado antes de o diálogo abrir não abre diálogo e libera o slot', async () => {
  const f = fixture({ enabled: true, manualConfirm: true });
  assert.equal(ask(f).ok, true);
  assert.equal(f.actions.cancel(), true);
  await flush();
  assert.equal(f.dialogs.length, 0);
  assert.equal(f.openDialogs, 0);
  assert.equal(ask(f, 'alerts.mute', 0).ok, true);
  await flush();
  assert.equal(f.dialogs.length, 1);
  assert.equal(f.openDialogs, 1);
});

test('ações: cancelar depois de uma única microtarefa não chama confirm e libera o slot', async () => {
  const events = [];
  let confirms = 0, resolveConfirm = null;
  const actions = createMobileActions({
    enabled: () => true, active: () => true, check: () => true, apply: () => true,
    confirm: () => { confirms++; return new Promise(resolve => { resolveConfirm = resolve; }); },
    audit: { record: (event, deviceId, detail) => events.push([event, deviceId, detail]) },
    randomBytes: () => Buffer.from('0123456789abcdef')
  });
  const r = actions.intent({ action: 'alerts.mute', account: 0, deviceId: 'aparelho-1' });
  assert.equal(r.ok, true);
  // Uma única microtarefa: o slot já foi reservado, mas o diálogo ainda não abriu.
  await Promise.resolve();
  assert.equal(confirms, 0);
  assert.equal(actions.cancel(), true);
  assert.equal(actions.cancel(), false);
  await flush();
  assert.equal(confirms, 0);
  assert.deepEqual(events, [
    ['action-asked', 'aparelho-1', 'Silenciar avisos da conta 1'],
    ['action-cancelled', 'aparelho-1', 'Silenciar avisos da conta 1']
  ]);
  // O slot foi liberado: o pedido seguinte abre um diálogo e conclui uma vez.
  const next = actions.intent({ action: 'alerts.mute', account: 1, deviceId: 'aparelho-1' });
  assert.equal(next.ok, true);
  await flush();
  assert.equal(confirms, 1);
  resolveConfirm(true);
  await flush();
  const done = actions.confirm({ id: next.body.id, deviceId: 'aparelho-1' });
  assert.equal(done.ok, true);
  assert.equal(done.status, 200);
});

test('ações: erro do diálogo libera o slot e não deixa outro diálogo bloqueado', async () => {
  for (const mode of ['throw', 'reject']) {
    let confirms = 0, fail = true;
    const events = [];
    const actions = createMobileActions({
      enabled: () => true, active: () => true, check: () => true, apply: () => true,
      confirm: () => {
        confirms++;
        if (!fail) return true;
        if (mode === 'throw') throw new Error('diálogo falhou');
        return Promise.reject(new Error('diálogo falhou'));
      },
      audit: { record: (event, deviceId, detail) => events.push([event, deviceId, detail]) },
      randomBytes: () => Buffer.from('0123456789abcdef')
    });
    const first = actions.intent({ action: 'alerts.mute', account: 0, deviceId: 'aparelho-1' });
    assert.equal(first.ok, true, mode);
    await flush();
    assert.equal(confirms, 1, mode);
    const denied = actions.confirm({ id: first.body.id, deviceId: 'aparelho-1' });
    assert.equal(denied.ok, false, mode);
    assert.equal(events.filter(([event]) => event === 'action-denied').length, 1, mode);
    fail = false;
    const second = actions.intent({ action: 'alerts.mute', account: 1, deviceId: 'aparelho-1' });
    assert.equal(second.ok, true, mode);
    await flush();
    assert.equal(confirms, 2, mode);
    const done = actions.confirm({ id: second.body.id, deviceId: 'aparelho-1' });
    assert.equal(done.ok, true, mode);
    assert.equal(done.status, 200, mode);
  }
});
