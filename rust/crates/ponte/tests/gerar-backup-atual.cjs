// Gera tests/fixtures/backup-atual.json e backup-atual-reaplicado.json com o código do app atual (src/backup.js):
// o arquivo que o app atual exporta e o que ele exportaria depois de o novo app Rust aplicar esse backup sobre as
// preferências locais (o app em Rust só traz as chaves de RESTAURAVEIS). Dados inventados.
const fs = require('node:fs');
const path = require('node:path');
const { exportOf, parseBackup, mergeInto } = require('../../../../src/backup');
const shortcuts = require('../../../../src/shortcuts');
const schedule = require('../../../../src/schedule');

const VERSION = '0.1.0';
const NOW = 1766600000000; // 24/12/2025, 15:13:20 em Brasília (o relógio do teste).
const vazio = schedule.normalize(null);

// Preferências de onde o app atual exporta o backup. Inclui segredos e chaves que o arquivo não pode levar.
const A = {
  setupDone: true,
  appearance: { palette: 'brasa', density: 'compact', text: 'large', motion: 'off' },
  rail: { collapsed: true },
  focusColumn: { collapsed: false },
  performanceProfile: 'Economia',
  viewMode: 'colunas',
  accountCount: 4,
  alerts: false,
  notify: { quedas: false, lenta: true, shiny: true, p5: false, drop: true, sniper: true, reminders: false, lives: true, liveEnded: false, estoque: true, kick: false, objetivos: true },
  names: ['Backup Um', 'Backup Dois', 'Backup Três', 'Backup Quatro'],
  colors: ['#111111', '#222222', '#333333', '#444444'],
  zoom: [1.25, 1, 0.75, 1.5],
  muted: [true, false, true, false],
  browsers: ['default', 'chrome', 'edge', 'firefox'],
  lightMode: true,
  lightPinned: [true, false, true, false],
  economy: true,
  memory: { enabled: true, limitMb: 800, hours: 4 },
  trayMode: true,
  startWithWindows: false,
  objectives: { tasks: [{ id: 'tarefa_1', text: 'Objetivo de teste', period: 'diaria', doneAt: 0 }] },
  order: [3, 2, 1, 0],
  autoHunt: [false, false, false, false],
  torreAuto: { enabled: [false, false, false, false], alvo: [20, 30, 50, 100], done: ['', '', '', ''], hour: [18, 18, 18, 18], remind: [true, true, true, true], remindHour: [16, 16, 16, 16] },
  torreSwap: { enabled: [false, false, false, false] },
  passeAuto: [false, false, false, false],
  passeRemind: [true, true, false, false],
  url: 'https://beta.pokeidle.io/jogo',
  schedules: vazio,
  kick: { priorityEnabled: true, priority: ['canal_a', 'canal-b'], token: 'ficticio-token-00000000000000000000' },
  alertRules: [],
  updateChannel: 'beta',
  shortcuts: { ...shortcuts.defaults, palette: 'Ctrl+K', grid: 'Ctrl+Alt+G', enabled: true },
  autoRecover: true,
  enabled: [true, true, false, true],
  zoomFull: [1.5, 1, 1, 2],
  keepAwake: true,
  accountAlerts: { windows: [true, false, true, false], remote: [false, true, false, true] },
  quietHours: { enabled: true, start: '23:00', end: '07:00' },
  privateAlerts: true,
  // Não podem ir para o arquivo:
  remote: { channel: 'telegram', secret: 'ficticio-segredo', chat: '12345', types: { quedas: true } },
  twitch: { enabled: true, acceptedRisk: true, autoClaim: true, channel: 'ficticio' },
  sniper: { enabled: [true, true, true, true], autoUpdate: true },
  hunt: { enabled: [true, true, true, true], autoUpdate: true },
  window: { bounds: { x: 10, y: 20, width: 800, height: 600 }, maximized: false },
  reportBounds: { x: 0, y: 0, width: 300, height: 200 },
  votedAt: [1, 2, 3, 4],
  seenVersion: '1.4.0-beta.1',
  livesApp: { enabled: true },
  passwordLock: { hash: 'ficticio' },
  opcaoDesconhecida: { a: 1 },
  token: 'ficticio-token-direto',
};

// Preferências que já estão no computador quando a pessoa importa o backup. O que o backup não traz deve sobreviver.
const B = {
  setupDone: true,
  alerts: true,
  names: ['Atual Um', 'Atual Dois', 'Atual Três', 'Atual Quatro'],
  colors: ['#aaaaaa', '#bbbbbb', '#cccccc', '#dddddd'],
  url: 'https://pokeidle.io',
  appearance: { palette: 'gelo', density: 'comfortable', text: 'standard', motion: 'system' },
  economy: false,
  keepAwake: false,
  trayMode: true,
  miniReport: true,
  periodSummary: { daily: true, weekly: true, hour: 21 },
  startWithWindows: false,
  remote: { channel: 'telegram', secret: 'ficticio-segredo-atual', chat: '67890', types: { quedas: true } },
  kick: { priorityEnabled: false, priority: [], token: 'ficticio-token-atual-000000000000000000' },
  window: { bounds: { x: 30, y: 40, width: 900, height: 700 }, maximized: true },
  votedAt: [5, 6, 7, 8],
  seenVersion: '1.4.0-beta.0',
  twitch: { enabled: false, acceptedRisk: false, autoClaim: false, channel: '' },
};

// O `json!` do teste Rust ordena as chaves; o objeto local entra na mesma ordem para a comparação byte a byte.
const ordenar = valor => Array.isArray(valor) ? valor.map(ordenar)
  : valor && typeof valor === 'object' ? Object.fromEntries(Object.keys(valor).sort().map(k => [k, ordenar(valor[k])])) : valor;
const pasta = path.join(__dirname, 'fixtures');
const arquivo = JSON.stringify(exportOf(A, { version: VERSION, now: NOW }), null, 2);
const lido = parseBackup(arquivo, { strict: true });
if (!lido.ok) throw new Error('fixture inválida: ' + lido.erro);
// Igual a RESTAURAVEIS (crates/preferencias/src/backup.rs).
const RESTAURAVEIS = ['appearance', 'rail', 'focusColumn', 'viewMode', 'names', 'colors', 'zoom', 'order', 'zoomFull', 'miniReport'];
lido.preferencias = Object.fromEntries(Object.entries(lido.preferencias).filter(([chave]) => RESTAURAVEIS.includes(chave)));
const reaplicado = JSON.stringify(exportOf(mergeInto(ordenar(B), lido.preferencias), { version: VERSION, now: NOW }), null, 2);
fs.writeFileSync(path.join(pasta, 'backup-atual.json'), arquivo);
fs.writeFileSync(path.join(pasta, 'backup-atual-reaplicado.json'), reaplicado);
console.log('backup-atual.json:', arquivo.length, 'bytes;', 'reaplicado:', reaplicado.length, 'bytes; descartadas:', lido.descartadas);
