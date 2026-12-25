// Gera tests/fixtures/leitura.json: o createMonitor REAL de src/monitor.js recebe avisos de rede e consultas sintéticas,
// com relógio controlado, e o que ele mostra (accountState e avisos recentes) fica congelado a cada passo.
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { createMonitor } = require('../../../../src/monitor.js');

const INICIO = 1766600000000;
const MIN = 60000;
let agora = INICIO;
const abrir = () => {
  let resposta;
  const wc = { debugger: Object.assign(new EventEmitter(), { isAttached: () => false, attach() {}, detach() {}, sendCommand: async () => {} }),
    getURL: () => 'https://pokeidle.io/', isDestroyed: () => false, executeJavaScript: async () => { if (resposta === undefined) throw Error('x'); return resposta; } };
  const m = createMonitor({ accounts: () => [{ id: 0, wc }], label: () => 'Conta', options: () => ({ alerts: true, notify: {}, memory: null, votedAt: [0, 0, 0, 0] }), notify() {}, reload() { throw Error('recarregou'); },
    memory: () => new Map(), changed() {}, now: () => agora, every: () => 0, stop() {}, at: () => 0, cancel() {} });
  m.attach(0, wc);
  return { rede: (metodo, p) => wc.debugger.emit('message', {}, metodo, p), sonda: async r => { resposta = r; await m.probeAll(); }, ver: () => {
    const { memory, memoryLimit, reload, ...estado } = m.accountState(0);
    // Votos, lives e avisos de estoque não entram nesta etapa.
    return { estado, recentes: m.state().recent.filter(r => !['reminders', 'lives', 'estoque'].includes(r.type)) };
  } };
};
const criar = (id, url = 'wss://pokeidle.io/ws') => ({ rede: ['Network.webSocketCreated', { requestId: id, url }] });
const quadro = (id, m, opcode = 1) => ({ rede: ['Network.webSocketFrameReceived', { requestId: id, response: { opcode, payloadData: typeof m === 'string' ? m : JSON.stringify(m) } }] });
const fechar = id => ({ rede: ['Network.webSocketClosed', { requestId: id }] });
const passar = ms => ({ passar: ms });
const pagina = (extra = {}) => ({ sonda: { inGame: true, taken: false, alert: null, vote: false, nick: 'Ana', session: null, purchases: [], ...extra } });
const caca = (min, abates, extra = {}) => ({ session: { ms: min * MIN, xpTreinador: abates * 100, gold: abates * 7, abates, capturas: 3, shinies: 1, shiniesVistos: 2, ...extra } });
const estado = { nick: 'Ana', huntSlug: 'rota-1', noCentro: false, balls: { 1: 50 }, items: { 10: 400, 20: 9 }, automation: { potionIds: [10], autoPotion: true, reviveIds: [20], autoRevive: false } };
const bemVindo = { t: 'welcome', estado: { ...estado, servidorAgora: INICIO } };

const roteiros = {
  'caça com estoque': [criar('a'), quadro('a', bemVindo), pagina(caca(10, 50)), passar(20000), quadro('a', { t: 'estado', estado: { items: { 10: 390, 20: 9 }, balls: { 1: 40 }, automation: estado.automation } }), pagina(caca(10.33, 60)),
    ...[1, 2, 3, 4, 5, 6].flatMap(n => [passar(60000), quadro('a', { t: 'estado', estado: { items: { 10: 390 - n * 30, 20: 9 }, automation: estado.automation } }), pagina(caca(10 + n, 60 + n * 5))])],
  'login pede duas consultas e volta': [{ sonda: { inGame: false, taken: false, alert: null, vote: false, nick: null, session: null, purchases: [] } }, passar(20000), { sonda: { inGame: false } }, passar(20000), { sonda: { inGame: false } }, pagina()],
  'tomada e aviso do jogo valem na hora': [pagina({ taken: true }), passar(20000), pagina({ alert: 'Conta em análise' }), passar(20000), pagina()],
  'conexão caiu': [criar('a'), quadro('a', bemVindo), pagina(caca(5, 9)), fechar('a'), pagina(caca(5, 9)), passar(70000), pagina(caca(5, 9)), passar(20000), pagina(caca(5, 9)), criar('b'), quadro('b', bemVindo), pagina(caca(6, 12))],
  'servidor calado': [criar('a'), quadro('a', bemVindo), passar(10 * MIN), pagina(caca(5, 9)), passar(20000), pagina(caca(5, 9))],
  'conexão de outro site não conta': [criar('x', 'wss://outro.example/ws'), quadro('x', bemVindo), criar('a'), quadro('x', { t: 'estado', estado: { huntSlug: 'falso' } }), quadro('a', bemVindo), fechar('x'), quadro('a', bemVindo, 2), pagina()],
  'conexão já aberta é adotada pela primeira mensagem': [quadro('a', 'oi'), quadro('a', bemVindo), quadro('b', { t: 'estado', estado: { huntSlug: 'falso' } }), pagina()],
  'resposta sem criação': [{ rede: ['Network.webSocketHandshakeResponseReceived', { requestId: 'a' }] }, quadro('a', bemVindo), pagina()],
  'mensagem quebrada e consulta que falha': [criar('a'), quadro('a', '{quebrado'), { sonda: undefined }, quadro('a', bemVindo), { sonda: undefined }, pagina(), { sonda: undefined }],
  'compras e drop': [criar('a'), quadro('a', bemVindo), pagina({ purchases: [{ item: 'Poção', qty: 2, price: 1500, currency: 'gold' }, { item: 'x', qty: 1, price: 0, currency: '' }] }),
    quadro('a', { t: 'batalha', ev: [{ k: 'capturado', pokemon: { nome: 'Raro', level: 9, shiny: true, potencia: 5 } }] }), quadro('a', { t: 'drop.raro', nick: 'Ana', tipo: 'casa', raridade: 'Lendário' }), pagina()],
  'parada no Centro': [criar('a'), quadro('a', { t: 'welcome', estado: { ...estado, noCentro: true } }), ...Array.from({ length: 20 }, () => [passar(MIN), quadro('a', { t: 'estado', estado: { noCentro: true } }), pagina()]).flat()],
  'ritmo caiu': [criar('a'), quadro('a', bemVindo), ...Array.from({ length: 100 }, (_, n) => [passar(MIN), quadro('a', { t: 'estado', estado: { huntSlug: 'rota-1' } }), pagina(caca(n + 1, n < 80 ? n * 10 : 800 + (n - 80)))]).flat()]
};
(async () => {
  const saida = [];
  for (const [nome, passos] of Object.entries(roteiros)) {
    agora = INICIO;
    const m = abrir(), feitos = [];
    for (const p of passos) {
      if (p.passar) agora += p.passar; else if (p.rede) m.rede(...p.rede); else await m.sonda('sonda' in p && p.sonda);
      const falhou = 'sonda' in p && p.sonda === undefined;
      feitos.push({ ...p, ...(falhou ? { falhou } : {}), ver: JSON.parse(JSON.stringify(m.ver())) });
    }
    saida.push({ nome, passos: feitos });
  }
  fs.writeFileSync(path.join(__dirname, 'fixtures/leitura.json'), JSON.stringify({ inicio: INICIO, roteiros: saida }) + '\n');
  for (const r of saida) console.log(r.nome, r.passos.length, JSON.stringify(r.passos.at(-1).ver.recentes.map(x => x.type + ': ' + x.text)));
})();
