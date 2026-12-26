// Gera tests/fixtures/avisos.json: os trechos REAIS de src/main.js que decidem os avisos (showNotification, "Não incomodar",
// celular, resumos, monitor e saúde da página), com relógio controlado e serviços falsos. A cada passo ficam congelados as
// notificações, os envios, a Atividade e o que foi para as preferências. Nada aqui usa a internet.
process.env.TZ = 'America/Sao_Paulo';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { createRequire } = require('node:module');
const src = path.join(__dirname, '../../../../src');
const main = fs.readFileSync(path.join(src, 'main.js'), 'utf8').replace(/\r/g, '');
const r = createRequire(path.join(src, 'main.js'));
const { padraoExiste } = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/config.json'), 'utf8'));
function trecho(inicio, fim, inclui = false) {
  const a = main.indexOf(inicio), b = main.indexOf(fim, a);
  if (a < 0 || b < 0) throw Error('trecho não encontrado: ' + inicio);
  return main.slice(a, inclui ? b + fim.length : b);
}
const TRECHOS = [
  trecho('function showNotification(', '// Memória de cada conta (processo da página)'),
  trecho('// Recusa o novo segredo antes', '// Travas temporárias das ações do celular'),
  trecho('const summaries = periods.dispatcher({', 'const gameStates = new Map();'),
  trecho('const resumoEstoque = createResumoEstoque({', '// Não persistir autorização nem incluir no backup.'),
  'function saude(i, account, number) {\n' + trecho('account.health = createHealth({', 'changed: publish });', true) + '\n}',
  'return { monitor, remote, summaries, objectiveAlerts, saude };'
].join('\n');

const INICIO = 1766600000000; // 24/12/2025, 15:13 em Brasília.
const MIN = 60000, H = 60 * MIN;
const LINK = 'https://ntfy.invalid/topico-falso';
const respirar = () => new Promise(ok => setImmediate(ok));

async function abrir(extra) {
  let agora = INICIO, online = true, servico = 200;
  const timers = [], notificacoes = [], enviados = [];
  const at = (fn, ms, cada = 0) => { const t = { fn, quando: agora + ms, cada }; timers.push(t); return t; };
  const cancel = t => { const k = timers.indexOf(t); if (k >= 0) timers.splice(k, 1); };
  class Relogio extends Date { constructor(...a) { super(...(a.length ? a : [agora])); } static now() { return agora; } }
  const config = structuredClone(padraoExiste);
  for (const [k, v] of Object.entries(structuredClone(extra))) config[k] = v && typeof v === 'object' && !Array.isArray(v) ? { ...config[k], ...v, ...(v.types ? { types: { ...config[k].types, ...v.types } } : {}) } : v;
  const paginas = [0, 1, 2, 3].map(() => ({ inGame: true, taken: false, alert: null, vote: false, nick: 'Ana', session: null, purchases: [] }));
  const accounts = [0, 1, 2, 3].map(i => {
    const wc = { debugger: Object.assign(new EventEmitter(), { isAttached: () => false, attach() {}, detach() {}, sendCommand: async () => {} }), getURL: () => 'https://pokeidle.io/', isDestroyed: () => false,
      executeJavaScript: async () => { if (!paginas[i]) throw Error('x'); return paginas[i]; } };
    return { view: { webContents: wc, getVisible: () => true, getBounds: () => ({ width: 1, height: 1 }) }, status: '', linkStatus: '' };
  });
  class Notification {
    static isSupported() { return true; }
    constructor(o) { this.o = o; }
    on() {} close() {}
    show() { notificacoes.push({ at: agora, titulo: this.o.title, texto: this.o.body }); }
  }
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'avisos-'));
  const periods = r('./period-summary'), nada = () => {};
  const mundo = {
    config, gate: { locked: false }, closing: false, Notification, notifications: new Set(), focusAccount: nada, setTimeout: () => ({ unref: nada }), Date: Relogio, performance: { now: () => agora },
    outing: r('./quiet-hours').outing, silences: r('./quiet-hours').silences, safeStorage: {}, publish: nada, save: nada, appLog: { info: nada, warn: nada, error: nada },
    net: { isOnline: () => online, fetch: async (url, init) => { enviados.push({ url, corpo: JSON.parse(init.body) }); if (servico === 'fora') throw new TypeError('x'); return { ok: servico >= 200 && servico < 300, status: servico }; } },
    createRemoteAlerts: o => r('./remote-alerts').createRemoteAlerts({ ...o, now: () => agora, wait: ms => new Promise(ok => at(ok, ms)) }),
    periods: { ...periods, dispatcher: o => periods.dispatcher({ ...o, clock: () => new Relogio() }) }, periodStats: periods.open(path.join(pasta, 'period-stats.json'), fs),
    gameStates: new Map(), diagnostics: { frames: nada }, createResumoEstoque: r('./estoque-resumo').createResumoEstoque, ruleEngine: r('./alert-rules').create(), rare: { record: nada },
    createMonitor: o => r('./monitor').createMonitor({ ...o, now: () => agora, every: (fn, ms) => at(fn, ms, ms), stop: cancel, at, cancel }),
    createObjectiveAlerts: r('./objective-alerts').createObjectiveAlerts, createHealth: o => r('./account-health').createHealth({ ...o, later: at, cancel }),
    accounts, selected: null, refreshAccount: nada, accountMemory: () => new Map(), choiceRunner: { observe: nada, forget: nada }, torreSwap: { observe: nada }, torreAuto: { observe: nada }, observeAutoHunt: nada,
    mobile: { forward: nada }, mobileHolds: { muted: () => false }, win: { isVisible: () => true, isMinimized: () => false }
  };
  const app = new Function(...Object.keys(mundo), TRECHOS)(...Object.values(mundo));
  accounts.forEach((a, i) => { app.saude(i, a, 'Conta 0' + (i + 1)); app.monitor.attach(i, a.view.webContents); });
  accounts.forEach(a => a.health.loaded());
  // Como em src/main.js: rede a cada 15 s, resumos e objetivos a cada 20 s, e o vigia.
  at(() => { if (!online) accounts.forEach(a => a.health.fail('Rede indisponível no Windows')); }, 15000, 15000);
  at(() => { void app.summaries(); app.objectiveAlerts.tick(); }, 20000, 20000);
  app.monitor.start();
  return {
    async fazer(p) {
      if (p.passar) for (let t = 0; t < p.passar; t += p.cada) {
        agora += p.cada;
        for (let k; (k = timers.findIndex(x => x.quando <= agora)) >= 0;) {
          const x = timers[k];
          if (x.cada) x.quando = Math.max(x.quando + x.cada, agora + 1); else timers.splice(k, 1);
          x.fn();
          for (let n = 0; n < 4; n++) await respirar();
        }
      }
      if (p.rede) accounts[p.rede[0]].view.webContents.debugger.emit('message', {}, 'Network.' + p.rede[1], p.rede[2]);
      if (p.pagina) paginas[p.pagina[0]] = p.pagina[1];
      if (p.saude) { const h = accounts[p.saude[0]].health; if (p.saude[1]) h.loaded(); else h.fail('A página não abriu'); }
      if ('online' in p) online = p.online;
      if ('servico' in p) servico = p.servico;
      if (p.resumoAgora) await app.summaries(true);
      if (p.testar) await app.remote.test();
      for (let n = 0; n < 6; n++) await respirar();
    },
    ver() {
      const s = app.remote.status();
      const v = { notificacoes: notificacoes.splice(0), enviados: enviados.splice(0), recentes: app.monitor.state().recent, situacao: { ok: s.ok, text: s.text }, votedAt: config.votedAt, resumo: [config.estoqueResumoAt, config.estoqueResumoTentativaEm] };
      return JSON.parse(JSON.stringify(v));
    },
    fechar() { fs.rmSync(pasta, { recursive: true, force: true }); }
  };
}

const celular = (types = {}) => ({ remote: { channel: 'ntfy', secret: LINK, types } });
const jogo = extra => ({ inGame: true, taken: false, alert: null, vote: false, nick: 'Ana', session: null, purchases: [], ...extra });
const caca = (min, abates) => ({ session: { ms: min * MIN, xpTreinador: abates * 100, gold: abates * 7, abates } });
const quadro = (i, m) => ({ rede: [i, 'webSocketFrameReceived', { requestId: 'a', response: { opcode: 1, payloadData: JSON.stringify(m) } }] });
const abrirJogo = (i, estado) => [{ rede: [i, 'webSocketCreated', { requestId: 'a', url: 'wss://pokeidle.io/ws' }] }, quadro(i, { t: 'welcome', estado: { nick: 'Ana', huntSlug: 'rota-1', ...estado } })];
const vivo = (i, estado = {}) => quadro(i, { t: 'estado', estado });
const shiny = (i, nome) => quadro(i, { t: 'batalha', ev: [{ k: 'capturado', pokemon: { nome, level: 9, shiny: true } }] });
const rajada = (i, n) => quadro(i, { t: 'batalha', ev: Array.from({ length: n }, (_, k) => ({ k: 'capturado', pokemon: { nome: 'Raro' + k, level: 9, shiny: true } })) });
const drop = (i, tipo) => quadro(i, { t: 'drop.raro', nick: 'Ana', tipo, raridade: 'Lendário' });
// O app bate uma vez por segundo; nas esperas longas, menos, para o teste não demorar.
const passar = (ms, cada = ms >= H ? 10 * MIN : 1000) => ({ passar: ms, cada });
const vezes = (n, f) => Array.from({ length: n }, (_, k) => f(k)).flat();
const live = aoVivo => ({ twitch: { oficiais: [{ login: 'canal', ativo: true, aoVivo, espectadores: 3 }] } });
const estoque = (qtd, revives = 200) => ({ items: { 10: qtd, 20: revives }, balls: { 1: 50 }, automation: { potionIds: [10], autoPotion: true, reviveIds: [20], autoRevive: true } });
const regra = (type, account, limit, minutes, enabled = true) => ({ enabled, type, account, limit, minutes });
const nomes = { names: ['Ana', 'Bia', 'Caio', 'Davi'] };

const roteiros = {
  'shiny e drop em lote, com celular': [{ ...nomes, ...celular() }, [...abrirJogo(0), ...vezes(6, n => [shiny(0, 'Raro' + n)]), drop(0, 'casa'), passar(3000), ...abrirJogo(2), shiny(2, 'Outro'), passar(30000)]],
  'fila cheia perde os mais velhos': [celular(), [...abrirJogo(0), rajada(0, 30), passar(60000)]],
  'não incomodar': [{ ...celular(), quietHours: { enabled: true, start: '15:00', end: '15:20' } }, [...abrirJogo(0), drop(0, 'casa'), shiny(0, 'Raro'), { pagina: [1, jogo({ taken: true })] }, { saude: [2, false] }, passar(60000), { pagina: [3, jogo({ vote: true })] }, passar(10 * MIN), drop(0, 'casa'), { pagina: [3, jogo({ taken: true })] }, passar(60000)]],
  'privado': [{ ...nomes, ...celular({ estoque: true }), privateAlerts: true, alertRules: [regra('drop', -1, 1, 5)] }, [...abrirJogo(0, estoque(30)), drop(0, 'casa'), { saude: [1, false] }, { pagina: [2, jogo({ taken: true, vote: true })] }, passar(60000)]],
  'canais por conta e por tipo': [{ ...celular({ shiny: false, drop: false }), notify: { quedas: false }, accountAlerts: { windows: [false, true, true, true], remote: [true, false, true, true] } }, [...abrirJogo(0), ...abrirJogo(1), shiny(0, 'A'), shiny(1, 'B'), drop(1, 'casa'), { pagina: [0, jogo({ taken: true })] }, { pagina: [1, jogo({ taken: true })] }, { pagina: [2, jogo({ taken: true })] }, passar(60000)]],
  'windows desligado': [{ ...celular(), alerts: false }, [...abrirJogo(0), shiny(0, 'A'), { saude: [1, false] }, { pagina: [2, jogo({ taken: true })] }, passar(60000)]],
  'login, tomada e aviso do jogo': [celular(), [{ pagina: [0, { inGame: false }] }, passar(20000), passar(20000), passar(60000), { pagina: [0, jogo({ alert: 'Conta em análise' })] }, passar(60000), { pagina: [0, jogo()] }, passar(20000), { pagina: [0, jogo({ taken: true })] }, passar(20000)]],
  'conexão caiu': [celular(), [...abrirJogo(0), passar(40000), { rede: [0, 'webSocketClosed', { requestId: 'a' }] }, passar(3 * MIN), ...abrirJogo(0), passar(60000)]],
  'página falha e volta': [celular(), [{ saude: [0, false] }, passar(30000), { saude: [0, false] }, { saude: [0, true] }, passar(30000), { saude: [0, false] }, passar(5000), { saude: [0, true] }, passar(61000), { saude: [0, false] }, passar(5000)]],
  'rede do computador cai': [celular(), [passar(16000), { online: false }, passar(60000)]],
  'serviço recusa e some': [celular(), [{ servico: 429 }, ...abrirJogo(0), shiny(0, 'A'), shiny(0, 'B'), passar(10000), { servico: 'fora' }, shiny(0, 'C'), passar(10000), { testar: true }, { servico: 204 }, { testar: true }]],
  '18h': [celular(), [passar(2 * H + 40 * MIN), passar(4 * MIN), passar(4 * MIN)]],
  'votos': [{ ...nomes, ...celular() }, [{ pagina: [0, jogo({ vote: true })] }, passar(20000), { pagina: [2, jogo({ vote: true })] }, { pagina: [3, jogo({ vote: true })] }, passar(60000), { pagina: [0, jogo()] }, passar(20000), passar(24 * H)]],
  'voto feito ontem': [{ votedAt: [INICIO - 24 * H + 30 * MIN, INICIO - 24 * H + 30 * MIN + 3000, 0, 0], ...celular() }, [passar(25 * MIN), passar(10 * MIN)]],
  'regras de taxa': [{ ...celular(), alertRules: [regra('xpH', -1, 5000, 5), regra('goldH', 1, 100, 10), regra('goldH', 0, 100, 5, false)] }, [{ pagina: [0, jogo(caca(60, 10))] }, { pagina: [1, jogo(caca(60, 8))] }, passar(4 * MIN), passar(3 * MIN), passar(10 * MIN), { pagina: [0, jogo(caca(60, 100))] }, passar(60000), { pagina: [0, jogo(caca(60, 10))] }, passar(40 * MIN)]],
  'regra sem leitura': [{ ...celular(), alertRules: [regra('missing', 0, 1, 5)] }, [passar(60000), { pagina: [0, null] }, passar(7 * MIN), { pagina: [0, jogo()] }, passar(60000), { pagina: [0, { inGame: false }] }, passar(40 * MIN)]],
  'regra de drop': [{ ...celular(), alertRules: [regra('drop', -1, 1, 5), regra('drop', 2, 1, 5)] }, [...abrirJogo(0), ...abrirJogo(2), drop(0, 'casa'), drop(0, 'casa'), drop(2, 'casa'), passar(20000), passar(31 * MIN), drop(0, 'casa'), passar(20000)]],
  'lives': [{ ...celular({ lives: true, liveEnded: true }), notify: { lives: true, liveEnded: true } }, [...abrirJogo(0, live(false)), ...abrirJogo(1, live(false)), passar(20000), vivo(0, live(true)), vivo(1, live(true)), passar(20000), vivo(0, live(false)), vivo(1), passar(20000), vivo(1, live(false)), vivo(0), passar(20000), vivo(0, live(true)), passar(20000)]],
  'objetivos': [{ ...celular(), objectives: { tasks: [{ id: 'a', text: 'Votar', period: 'diaria', doneAt: 0 }, { id: 'b', text: 'Torre', period: 'semanal', doneAt: 0 }, { id: 'c', text: 'x', period: 'diaria', doneAt: 0 }] } }, [passar(20 * H)]],
  'estoque acabando': [{ ...celular({ estoque: true }), notify: { estoque: true } }, [...abrirJogo(0, estoque(400)), passar(20000), ...vezes(12, n => [vivo(0, estoque(Math.max(0, 360 - n * 35))), passar(60000)])]],
  'estoque só no windows': [{ notify: { estoque: true } }, [...abrirJogo(0, estoque(400)), passar(20000), ...vezes(12, n => [vivo(0, estoque(Math.max(0, 360 - n * 35))), passar(60000)])]],
  'resumo do estoque a cada 6 h': [celular({ estoqueResumo: true }), [...abrirJogo(0, estoque(9000)), { servico: 500 }, ...vezes(4, n => [vivo(0, estoque(9000 - n * 5)), passar(60000)]), { servico: 200 }, ...vezes(12, n => [vivo(0, estoque(8900 - n * 5)), passar(60000)]), ...vezes(37, n => [vivo(0, estoque(8000 - n * 50)), passar(10 * MIN, 20000)])]],
  'resumo do estoque em silêncio': [{ ...celular({ estoqueResumo: true }), quietHours: { enabled: true, start: '15:00', end: '15:20' } }, [...abrirJogo(0, estoque(9000)), ...vezes(12, n => [vivo(0, estoque(9000 - n * 5)), passar(60000)])]],
  'resumo do dia': [{ ...celular(), periodSummary: { daily: true, weekly: true, hour: 18 } }, [{ pagina: [0, jogo(caca(10, 50))] }, { resumoAgora: true }, passar(40000), { pagina: [0, jogo(caca(11, 90))] }, passar(20000), { resumoAgora: true }, passar(3 * H), passar(H), passar(26 * H), passar(3 * 24 * H)]],
  'resumo do dia em silêncio e privado': [{ ...celular(), privateAlerts: true, quietHours: { enabled: true, start: '17:30', end: '19:00' }, periodSummary: { daily: true, weekly: false, hour: 18 } }, [{ pagina: [0, jogo(caca(10, 50))] }, passar(40000), { pagina: [0, jogo(caca(11, 90))] }, passar(3 * H), passar(H), passar(26 * H)]],
  'ritmo caiu': [celular(), [...abrirJogo(0), ...vezes(100, n => [{ pagina: [0, jogo(caca(n + 1, n < 80 ? n * 10 : 800 + (n - 80)))] }, vivo(0, { huntSlug: 'rota-1' }), passar(60000)])]]
};
(async () => {
  const saida = [];
  for (const [nome, [config, passos]] of Object.entries(roteiros)) {
    const app = await abrir(config), feitos = [];
    // Só os passos em que algo saiu, ou o último, trazem o que conferir: os outros esperam "nada".
    let antes = '';
    for (const p of passos) {
      await app.fazer(p);
      const { recentes, ...v } = app.ver(), chave = JSON.stringify([recentes, v.situacao, v.votedAt, v.resumo]);
      feitos.push({ ...p, ver: { ...v, ...(chave === antes ? { igual: true, situacao: undefined, votedAt: undefined, resumo: undefined } : { recentes }) } });
      antes = chave;
    }
    app.fechar();
    saida.push({ nome, config, passos: feitos });
  }
  fs.writeFileSync(path.join(__dirname, 'fixtures/avisos.json'), JSON.stringify({ inicio: INICIO, roteiros: saida }) + '\n');
  for (const x of saida) console.log(x.nome, '| notificações', x.passos.flatMap(p => p.ver.notificacoes).length, '| envios', x.passos.flatMap(p => p.ver.enviados).length);
})();
