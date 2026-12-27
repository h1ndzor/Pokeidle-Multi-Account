// Gera fixtures/mobile_action_host.json rodando src/mobile-action-host.js com estados e falhas sorteados.
'use strict';
const path = require('node:path');
const { sorteio, gravar } = require('./gerar-comum.cjs');
const { createMobileActionHost } = require('../../../../src/mobile-action-host');
const r = sorteio(4), casos = [];
const PONTOS = ['config', 'gate', 'closing', 'changing', 'accounts', 'busy', 'paused', 'muted', 'pause', 'resume', 'mute', 'unmute', 'motor', 'observe', 'publish'];
for (let i = 0; i < 1500; i++) {
  const bem = r.chance(0.6), b = p => bem ? false : r.chance(p);
  const e = { semConfig: b(0.05), locked: b(0.1), closing: b(0.1), contas: bem ? 4 : r.inteiro(1, 4), ligada: !b(0.15), mudando: b(0.1), pagina: b(0.1) ? 'nenhuma' : b(0.1) ? 'destruida' : 'viva', autoHunt: !b(0.2), ocupado: b(0.15), pausada: r.chance(0.5), silenciada: r.chance(0.5), travaRecusa: b(0.1), falha: r.chance(0.35) ? r.um(PONTOS) : null };
  const acao = r.um(['hunt.pause', 'hunt.resume', 'alerts.mute', 'alerts.unmute', 'outra']), conta = r.chance(0.05) ? 4 : r.inteiro(0, 3), chamadas = [];
  const f = nome => { if (e.falha === nome) throw Error(nome); }, estado = { paused: e.pausada, muted: e.silenciada };
  const trava = (nome, campo, valor) => () => { f(nome); if (e.travaRecusa || estado[campo] === valor) return false; estado[campo] = valor; return true; };
  const host = createMobileActionHost({
    getConfig: () => { f('config'); return e.semConfig ? null : { accountCount: e.contas, enabled: Array(4).fill(e.ligada), autoHunt: Array(4).fill(e.autoHunt) }; }, getGate: () => { f('gate'); return { locked: e.locked }; }, isClosing: () => { f('closing'); return e.closing; }, isChanging: () => { f('changing'); return e.mudando; },
    getAccounts: () => { f('accounts'); return Array(5).fill(e.pagina === 'nenhuma' ? {} : { view: { webContents: { isDestroyed: () => e.pagina === 'destruida' } } }); }, getExecutor: () => ({ busy: () => { f('busy'); return e.ocupado; } }),
    holds: { paused: () => { f('paused'); return estado.paused; }, muted: () => { f('muted'); return estado.muted; }, pause: trava('pause', 'paused', true), resume: trava('resume', 'paused', false), mute: trava('mute', 'muted', true), unmute: trava('unmute', 'muted', false) },
    getMotor: () => ({ interromper: c => { chamadas.push('motor ' + c); f('motor'); } }), observe: c => { chamadas.push('observe ' + c); f('observe'); }, publish: () => { chamadas.push('publish'); f('publish'); }, report: () => chamadas.push('report')
  });
  const seguro = fn => { try { return fn() === true; } catch { return false; } }; // o que mobile-actions faz com a exceção
  casos.push({ e, acao, conta, check: seguro(() => host.check(acao, conta)), apply: seguro(() => host.apply(acao, conta)), chamadas, estado });
}
gravar(path.join(__dirname, 'fixtures'), 'mobile_action_host', { casos });
