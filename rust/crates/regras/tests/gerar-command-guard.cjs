// Gera tests/fixtures/command_guard.json rodando o JS original. Entradas sinteticas.
const fs = require('node:fs');
const path = require('node:path');
const { allowed } = require('../../../../src/command-guard');
const NULO = '__undefined__'; // marca undefined no JSON
const UNDEF = { __undefined__: true }; // objeto marcador
const origens = ['ui', 'rail', 'status', 'recovery', 'focus-column', 'lock', 'outra'];
const comandos = [
  'state', 'password-unlock', 'mobile-status', 'mobile-serve-check', 'mobile-start', 'mobile-stop',
  'mobile-pair-open', 'mobile-revoke-all', 'mobile-set-origin', 'mobile-actions-opt-in', 'mobile-revoke',
  'mobile-pair-approve', 'mobile-x', 'lives-app-config', 'lives-app-logout', 'lives-app-open',
  'lives-app-login', 'lives-app-close', 'lives-app-reload', 'lives-app-x', 'setup-open', 'setup-finish',
  'estrito-sites', 'hidden-economy', 'shortcut-capture', 'shortcuts-save', 'update-channel', 'alert-rules',
  'period-options', 'period-test', 'history-read', 'history-export', 'rare-reset', 'password-now',
  'password-save', 'password-remove', 'schedule-save', 'release-notes-dismiss', 'profile-apply',
  'profile-undo', 'auto-hunt-v2-config', 'auto-hunt', 'torre-escolha', 'recovery-refresh',
  'recovery-browser', 'recovery-x', 'focus-collapse', 'focus-switch', 'command-overlay', 'rail-collapse',
  'report-focus', 'report-mini', 'set-palette', 'set-density', 'set-text', 'set-motion', 'set-x',
  'log-read', 'log-clear', 'log-open-folder', 'backup-export', 'backup-preview', 'backup-apply',
  'backup-restart', 'problem-report-copy', 'quiet-options', 'account-menu', 'refresh-active',
  'report-toggle', 'open-section', 'close-panels', 42, null
];
const valores = [
  undefined, null, true, false, 0, 1, 2, 3, 4, -1, 'stable', 'beta', 'ui',
  { id: 0, enabled: true }, { id: 3, enabled: false }, { id: 4, enabled: true }, { id: -1, enabled: true },
  { id: 0.0, enabled: true }, { id: 1.5, enabled: true }, { id: 0 }, { enabled: true },
  { id: 2, enabled: 1 }, [1, 2], {},
  { current: 'a', password: 'b', confirmation: 'b', minutes: 0 },
  { current: 'a', password: 'b', confirmation: 'b', minutes: 5 },
  { current: 'a', password: 'b', confirmation: 'b', minutes: 10 },
  { current: 'a', password: 'b', confirmation: 'b', minutes: 7 },
  { current: 'a', password: 'b', confirmation: 'b', minutes: '0' },
  { current: 'a', password: 'b', confirmation: 'b', minutes: 0.0 },
  { current: '', password: '', confirmation: '', minutes: 60 },
  { current: 'a', password: 'b', confirmation: 'c', minutes: 30 },
  { current: 'a' },
  { current: 'a', password: 'b', confirmation: 'b' },
  { enabled: true, ranges: [] }, { enabled: true, ranges: [{ days: [0, 6], start: '23:00', end: '07:00' }] },
  { enabled: true, ranges: [{ days: [0], start: '07:00', end: '07:00' }] },
  { enabled: false, ranges: [] }, { enabled: true, ranges: [] },
  { enabled: true, ranges: [{ days: [], start: '23:00', end: '07:00' }] },
  { enabled: true, ranges: [{ days: [7], start: '23:00', end: '07:00' }] },
  { enabled: true, ranges: [{ days: [1], start: '24:00', end: '07:00' }] },
  { enabled: true, ranges: [{ days: [1], start: '07:00', end: '7:00' }] },
  { enabled: true, ranges: [{ days: [1, 1], start: '07:00', end: '08:00' }] },
  { enabled: true, ranges: [{ days: [1], start: '07:00', end: '08:00' }, { days: [2], start: '09:00', end: '10:00' }] },
  'Equilibrado', 'Economia', 'Máximo', 'Noite', 'Jogando', 'Outro',
  { sugerirHunt: false, plano: 'farm', modo: 'sugerir', limiarXpEvento: 200, restanteMinimoEvento: 900, carencia: 600 },
  { sugerirHunt: true, plano: 'xp', modo: 'trocar', limiarXpEvento: 0, restanteMinimoEvento: 604800, carencia: 120 },
  { sugerirHunt: true, plano: 'xp', modo: 'trocar', limiarXpEvento: 10001, restanteMinimoEvento: 604800, carencia: 120 },
  { sugerirHunt: true, plano: 'xp', modo: 'trocar', limiarXpEvento: 200, restanteMinimoEvento: 900 },
  { sugerirHunt: true, plano: 'xp', modo: 'trocar', limiarXpEvento: 200, restanteMinimoEvento: 900, carencia: 600, extra: 1 },
  { sugerirHunt: 'n', plano: 'xp', modo: 'trocar', limiarXpEvento: 200, restanteMinimoEvento: 900, carencia: 600 },
  { id: 2, sugerirHunt: true, plano: 'xp', modo: 'trocar', limiarXpEvento: 200, restanteMinimoEvento: 900, carencia: 600 },
  { palette: 'gelo' }, { density: 'compact' }, { density: 'wide' },
  'gelo', 'brasa', 'nevoa', 'comfortable', 'standard', 'large', 'system', 'on', 'off', 'outra-cor',
  { daily: true, weekly: false, hour: 22 }, { daily: 1, weekly: false, hour: 22 },
  { daily: true, weekly: false, hour: 24 }, { daily: true, weekly: false, hour: -1 },
  { daily: true, weekly: false, hour: 23, extra: 0 },
  { enabled: false, start: '23:00', end: '07:00' }, { enabled: true }, { privacy: true },
  { enabled: 'x' }, { start: '9:00' }, { end: '07:60' }, {},
  { acceptedRisk: true, enabled: true, quality160: false, max: 1 },
  { acceptedRisk: true, enabled: true, quality160: false, max: 2 },
  { acceptedRisk: true, enabled: true, quality160: false, max: 3 },
  { acceptedRisk: true, enabled: false, quality160: true, max: 1 },
  { acceptedRisk: false, enabled: true, quality160: true, max: 2 },
  { acceptedRisk: true, enabled: true, quality160: false, saveData: false, hideChat: true, memoryGuard: false, maxTwitch: 2, maxKick: 4 },
  { acceptedRisk: true, enabled: true, quality160: false, saveData: false, hideChat: true, memoryGuard: false, maxTwitch: 3, maxKick: 4 },
  { acceptedRisk: true, enabled: true, quality160: false, saveData: false, hideChat: true, memoryGuard: false, maxTwitch: 0, maxKick: 0, autoBau: true, mostrarPontos: true, dailyKick: true },
  { acceptedRisk: true, enabled: true, quality160: false, saveData: 'x', hideChat: true, memoryGuard: false, maxTwitch: 1, maxKick: 1 },
  { platform: 'twitch', channel: 'CanalBom' }, { platform: 'kick', channel: 'canal-bom' },
  { platform: 'kick', channel: 'canal bom' }, { platform: 'twitch', channel: 'ab' },
  'twitch', 'kick', 'youtube',
  { id: 'abcdefghijklmnop' }, { id: 'short' }, { id: 'a'.repeat(12) },
  { id: 'a'.repeat(12), fingerprint: 'ABCD-EFGH-IJKL-MNOP', approve: true },
  { id: 'a'.repeat(12), fingerprint: 'ABCD-EFGH-IJ0P-MN0P', approve: true },
  { id: 'a'.repeat(12), fingerprint: 'ABCD-EFGH-IJkl-MNOP', approve: true },
  { id: 'a'.repeat(12), fingerprint: 'ABCD-EFGH', approve: true },
  { id: 'a'.repeat(12), fingerprint: 'ABCD-EFGH-IJKL-MNOP', approve: 'yes' },
  { id: 'a'.repeat(12), fingerprint: 'ABCD-EFGH-IJKL-MNOP' },
  'https://a-b.c-d.ts.net', 'https://a-b.c-d.ts.net:8443', 'https://a-b.c-d.ts.net:443',
  'https://a_b.c-d.ts.net', 'https://a.c-d.ts.net', 'https://a-b.c-d.ts.net:0',
  'https://a-b.c-d.ts.net:99999', 'https://a-b.localhost.ts.net', 'https://xn--a.c-d.ts.net',
  'https://a-b.c-d.ts.net/', 'https://a.-b.c-d.ts.net',
  'x'.repeat(300), 'Ctrl+K', 'Ctrl+Alt+G', 'Ctrl+Shift+T', 'Ctrl+Shift+Z', 'Ctrl+Z', 'ctrl+k', 'CTRL+ALT+G',
  'Ctrl+K+L', 'Ctrl+Alt+G ', 'Ctrl+Alt+Alt+G', 'Alt+G', 'Ctrl+Alt+K',
  { palette: 'brasa', grid: 'Ctrl+Alt+G', columns: 'Ctrl+Alt+C', focus: 'Ctrl+Alt+F', collapse: 'Ctrl+Alt+J', painel: 'Ctrl+Alt+H', contas: 'Ctrl+Alt+N', atividade: 'Ctrl+Alt+A', ajustes: 'Ctrl+Alt+T', ultra: 'Ctrl+Alt+U', global: 'Ctrl+Alt+M', enabled: false },
  { palette: 'Ctrl+K', grid: 'Ctrl+Alt+G', columns: 'Ctrl+Alt+C', focus: 'Ctrl+Alt+F', collapse: 'Ctrl+Alt+J', painel: 'Ctrl+Alt+H', contas: 'Ctrl+Alt+N', atividade: 'Ctrl+Alt+A', ajustes: 'Ctrl+Alt+T', ultra: 'Ctrl+Alt+U', global: 'Ctrl+Alt+M', enabled: false },
  { palette: 'Ctrl+K', grid: 'Ctrl+Alt+G', columns: 'Ctrl+Alt+C', focus: 'Ctrl+Alt+F', collapse: 'Ctrl+Alt+J', painel: 'Ctrl+Alt+H', contas: 'Ctrl+Alt+N', atividade: 'Ctrl+Alt+A', ajustes: 'Ctrl+Alt+T', ultra: 'Ctrl+Alt+U', global: 'Ctrl+Alt+U', enabled: false },
  'summary', 'activity', 'objectives', 'twitch', 'kick', 'lives', 'dailies', 'settings', 'outra-secao',
  'a'.repeat(257), 'a'.repeat(256)
];
const genericos = [undefined, null, true, 0, 1, 2, 3, 4, -1, 'stable', 'ui', {}, [1, 2], 'summary', 'x'.repeat(300)];
const casos = [];
const rodar = (origin, command, valor, locked) => {
  // allowed() pode devolver o próprio valor falsy (ex.: schedule-save com 0/null/undefined);
  // o app só usa o booleano, então a fixture guarda Boolean(saida).
  const saida = Boolean(allowed(origin, command, valor, locked));
  casos.push({
    origin, command, locked,
    temValor: valor !== undefined,
    valor: valor === undefined ? NULO : valor,
    saida
  });
};
for (const locked of [false, true]) for (const origin of origens) for (const command of comandos) {
  const lista = locked
    ? [undefined, null, 'state', '', 'a'.repeat(256), 'a'.repeat(257)]
    : (origin === 'ui' || origin === 'rail' ? valores : genericos);
  for (const valor of lista) rodar(origin, command, valor, locked);
}
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures/command_guard.json'), JSON.stringify(casos) + '\n');
console.log(casos.length + ' casos');
