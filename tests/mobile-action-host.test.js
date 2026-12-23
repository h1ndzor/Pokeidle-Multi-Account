'use strict';

// Ponte principal das ações do celular: ponto único de efetivação (a trava em
// memória), falhas de atualização visual depois dele não viram recusa e falhas
// antes dele não deixam efeito. Motor e executor são os reais.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createMobileActionHost } = require('../src/mobile-action-host');
const { createMobileActions, createMobileHolds } = require('../src/mobile-actions');
const { createExecutor } = require('../src/hunt-executor');

const ID = 'MDEyMzQ1Njc4OWFiY2RlZg';
const flush = () => new Promise(resolve => setImmediate(resolve));

function fixture(opts = {}) {
  let wall = 1000;
  const events = [], reports = [], calls = { motor: 0, observe: 0, publish: 0 };
  const holds = createMobileHolds();
  if (opts.prePaused) holds.pause(0);
  if (opts.preMuted) holds.mute(0);
  const wc = { destroyed: false, isDestroyed() { return this.destroyed; } };
  const config = { accountCount: 1, enabled: [true], autoHunt: [true] };
  const accounts = [{ view: { webContents: wc } }];
  const gate = { locked: false };
  const changing = new Set();
  let closing = false;
  const executor = createExecutor({ now: () => wall, read: () => ({}), persist() {}, note() {} });
  const motor = { interromper() { calls.motor++; if (opts.motorThrows) throw new Error('motor'); } };
  const exposed = opts.holdThrows
    ? { ...holds, pause() { throw new Error('trava'); } }
    : holds;
  const host = createMobileActionHost({
    getConfig: () => config, getAccounts: () => accounts, getGate: () => gate,
    isClosing: () => closing, isChanging: id => changing.has(id), holds: exposed,
    getExecutor: () => executor, getMotor: () => motor,
    observe: () => { calls.observe++; if (opts.observeThrows) throw new Error('observar'); },
    publish: () => { calls.publish++; if (opts.publishThrows) throw new Error('publicar'); },
    report: error => reports.push(error.message)
  });
  const actions = createMobileActions({
    enabled: () => true, active: () => true, check: host.check, apply: host.apply,
    confirm: () => true,
    audit: { record: (event, device, detail) => events.push([event, device, detail]) },
    now: () => wall, randomBytes: () => Buffer.from('0123456789abcdef')
  });
  return { actions, host, holds, config, accounts, wc, gate, changing, calls, events, reports, executor,
    setClosing: value => { closing = value; } };
}
async function approved(f, action) {
  const r = f.actions.intent({ action, account: 0, deviceId: 'aparelho-1' });
  assert.equal(r.ok, true);
  await flush();
  return r.body;
}
const confirm = f => f.actions.confirm({ id: ID, deviceId: 'aparelho-1' });

test('ações: falha de atualização visual depois do efeito não vira recusa (quatro ações)', async () => {
  const cases = [
    { action: 'hunt.pause', pre: {}, held: 'paused', expect: true, effect: f => f.calls.motor },
    { action: 'hunt.resume', pre: { prePaused: true }, held: 'paused', expect: false, effect: f => f.calls.observe },
    { action: 'alerts.mute', pre: {}, held: 'muted', expect: true, effect: () => 0 },
    { action: 'alerts.unmute', pre: { preMuted: true }, held: 'muted', expect: false, effect: () => 0 }
  ];
  for (const c of cases) {
    const f = fixture({ ...c.pre, motorThrows: true, observeThrows: true, publishThrows: true });
    await approved(f, c.action);
    const done = confirm(f);
    assert.equal(done.ok, true, c.action);
    assert.equal(done.status, 200, c.action);
    assert.deepEqual(done.body, { state: 'done', action: c.action, account: 0 });
    assert.equal(f.holds[c.held](0), c.expect, c.action + ': efeito aplicado');
    assert.equal(c.effect(f), c.action.startsWith('alerts') ? 0 : 1, c.action + ': dependência tentada');
    assert.equal(f.calls.publish, 1, c.action + ': tela tentou atualizar');
    assert.ok(f.reports.length >= 1, c.action + ': falha registrada');
    assert.equal(f.events.filter(([event]) => event === 'action-done').length, 1);
    // Uso único: repetir não reaplica nem chama a tela de novo.
    const again = confirm(f);
    assert.equal(again.ok, false);
    assert.equal(again.status, 409);
    assert.equal(f.calls.publish, 1);
    assert.equal(f.holds[c.held](0), c.expect);
  }
});

test('ações: falha antes do ponto de efetivação não deixa efeito nem marca aplicada', async () => {
  // Estado muda entre a aprovação e a confirmação.
  const f = fixture();
  await approved(f, 'hunt.pause');
  f.config.autoHunt[0] = false;
  const denied = confirm(f);
  assert.equal(denied.ok, false);
  assert.equal(denied.status, 409);
  assert.equal(f.holds.paused(0), false);
  assert.equal(f.calls.publish, 0);
  assert.equal(f.events.some(([event]) => event === 'action-done'), false);
  // A trava lança antes de mudar: nenhum efeito e o pedido é consumido.
  const g = fixture({ holdThrows: true });
  await approved(g, 'hunt.pause');
  const failed = confirm(g);
  assert.equal(failed.ok, false);
  assert.equal(failed.status, 409);
  assert.equal(g.holds.paused(0), false);
  assert.equal(g.calls.publish, 0);
  assert.equal(g.events.some(([event]) => event === 'action-done'), false);
  assert.equal(confirm(g).ok, false);
});

test('ações: conta em transição, sem webContents ou destruída é recusada no pedido e na aplicação', async () => {
  const broken = [
    { name: 'em transição', apply: f => f.changing.add(0) },
    { name: 'sem webContents', apply: f => { f.accounts[0].view = {}; } },
    { name: 'webContents destruída', apply: f => { f.wc.destroyed = true; } }
  ];
  for (const c of broken) {
    // No pedido: nem cria pendência nem abre diálogo.
    const f = fixture();
    c.apply(f);
    assert.equal(f.host.check('alerts.mute', 0), false, c.name);
    const denied = f.actions.intent({ action: 'alerts.mute', account: 0, deviceId: 'aparelho-1' });
    assert.equal(denied.ok, false, c.name);
    assert.equal(denied.status, 403, c.name);
    assert.equal(f.calls.publish, 0);
    assert.equal(f.events.some(([event]) => event === 'action-asked'), false, c.name);
    // Na aplicação: aprovado antes, a conta quebra antes da confirmação.
    const g = fixture();
    await approved(g, 'alerts.mute');
    c.apply(g);
    const refused = confirm(g);
    assert.equal(refused.ok, false, c.name);
    assert.equal(refused.status, 409, c.name);
    assert.equal(g.holds.muted(0), false, c.name + ': sem efeito');
    assert.equal(g.calls.publish, 0, c.name);
    assert.equal(g.events.some(([event]) => event === 'action-done'), false, c.name);
    assert.equal(confirm(g).ok, false, c.name + ': pedido consumido');
  }
});
