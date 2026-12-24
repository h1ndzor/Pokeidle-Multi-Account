// Gera tests/fixtures/period_summary.json rodando o JS original com disco, relógio e envio
// sintéticos. Lê os arquivos congelados period-stats-legado.json (formato anterior ao
// histórico, gravado pelo código de c6b49ff) e period-stats-1.3.json (gravado pelo da 1.3).
process.env.TZ = 'UTC';
const fs = require('node:fs');
const path = require('node:path');
const p = require('../../../../src/period-summary');
const { isQuiet } = require('../../../../src/quiet-hours');
const { sorteio, gravar } = require('./gerar-comum.cjs');

const r = sorteio(1313);
const ZONAS = ['UTC', 'America/New_York', 'America/Sao_Paulo', 'America/Havana', 'Asia/Kathmandu', 'Australia/Lord_Howe', 'America/Santiago'];
const INICIOS = { UTC: [[2026, 11, 20]], 'America/New_York': [[2026, 2, 6], [2026, 9, 30]], 'America/Sao_Paulo': [[2018, 10, 2], [2018, 1, 16]],
  'America/Havana': [[2026, 2, 6], [2026, 9, 30]], 'Asia/Kathmandu': [[2026, 11, 20]], 'Australia/Lord_Howe': [[2026, 3, 3], [2026, 9, 3]] };

// Viradas de deslocamento de cada fuso, para o teste reproduzir a hora local sem biblioteca.
const fusos = {};
for (const zona of ZONAS) {
  process.env.TZ = zona;
  const tabela = [];
  for (let t = Date.UTC(2017, 0, 1); t < Date.UTC(2028, 0, 1); t += 900000) {
    const desl = -new Date(t).getTimezoneOffset() * 60000;
    if (!tabela.length || tabela.at(-1)[1] !== desl) tabela.push([t, desl]);
  }
  fusos[zona] = tabela;
}

// Meia-noite local e hora civil em torno de cada virada (hora inexistente ou repetida).
const meiasNoites = [];
for (const zona of ZONAS) {
  process.env.TZ = zona;
  for (const [t] of fusos[zona]) {
    const v = new Date(t);
    for (let delta = -1; delta <= 1; delta++) {
      const meia = new Date(v.getFullYear(), v.getMonth(), v.getDate() + delta);
      const antes = new Date(+meia - 1);
      meiasNoites.push([zona, [v.getFullYear(), v.getMonth() + 1, v.getDate() + delta], +meia, p.day(antes), antes.getHours()]);
    }
  }
}
process.env.TZ = 'UTC';

function discoFalso(inicial) {
  const d = { arquivos: new Map(Object.entries(inicial)), falha: null, modo: null };
  const erro = (code, etapa) => Object.assign(new Error('disco:' + etapa + ':' + code), { code });
  const passo = etapa => { if (d.falha?.etapa === etapa) throw erro(d.falha.code, etapa); };
  const ler = nome => { if (!d.arquivos.has(nome)) throw erro('ENOENT', 'ausente'); return d.arquivos.get(nome); };
  d.fs = {
    statSync(nome) { passo('stat'); return { size: Buffer.byteLength(ler(nome)) }; },
    readFileSync(nome) { passo('read'); return ler(nome); },
    writeFileSync(nome, texto, o) { passo('write'); d.modo = o.mode; d.arquivos.set(nome, texto); },
    renameSync(de, para) { passo('rename'); d.arquivos.set(para, ler(de)); d.arquivos.delete(de); }
  };
  return d;
}
const falha = (chance = 0.12, etapas = ['write', 'rename']) =>
  r.chance(chance) ? { etapa: r.um(etapas), code: r.um(['EACCES', 'ENOSPC', 'ENOENT']) } : null;
const nomeErro = e => e instanceof TypeError ? 'dia fora da retenção' : e.message;

const linhaBoa = () => [[10, 0, 1, 0, 1000], [null, null, 0, 0, 0], [0, 5, 0, 1, 2000], [7, 7, 7, 7, 7]];
const legado = fs.readFileSync(path.join(__dirname, 'fixtures', 'period-stats-legado.json'), 'utf8');
const de13 = fs.readFileSync(path.join(__dirname, 'fixtures', 'period-stats-1.3.json'), 'utf8');
const hostis = ['', '{', 'null', '{"version":3,"days":{},"daily":null,"weekly":null}', '\ufeff' + de13, de13 + ' '.repeat(270000),
  '{"version":2,"days":{"2026-12-12":"=cmd"},"daily":null,"weekly":null}', '{"estranho":0}'];

// Roteiro de um arquivo ao longo de dias: leituras, raros, descargas, reservas e reaberturas.
function roteiro(n) {
  const zona = ZONAS[n % 6];
  process.env.TZ = zona;
  const [a, m, d] = r.um(INICIOS[zona]);
  let t = +new Date(a, m, d, 22, 0);
  const inicial = r.um([null, null, null, legado, de13]);
  const disco = discoFalso(inicial === null ? {} : { stats: inicial });
  let store = p.open('stats', disco.fs);
  const sessoes = [0, 1, 2, 3].map(i => ({ ms: 0, gold: 100 * i, xpTreinador: 1000 * i, nick: 'n' + i, fonte: i + 1 }));
  const passos = [];
  for (let i = 0; i < 110; i++) {
    const meia = +new Date(new Date(t).getFullYear(), new Date(t).getMonth(), new Date(t).getDate() + 1);
    t = r.um([t + 1000, t + 20000, t + 20000, t + 20000, t + 30000, t + 45000, t + 45001, t + 3600000, meia - r.um([1, 10000, 25000]),
      meia + r.um([0, 5000]), t + 86400000, t - 20000, t]);
    let bloqueado = false;
    disco.falha = null;
    try { store.snapshot(); } catch { bloqueado = true; }
    const op = bloqueado && r.chance(0.6) ? 'reabrir' : r.um(['sample', 'sample', 'sample', 'sample', 'sample', 'sample', 'sample', 'record', 'flush', 'due', 'due', 'claim',
      'message', 'snapshot', 'reabrir']);
    const passo = { op, t };
    disco.falha = op === 'reabrir' ? falha(0.15, ['stat', 'read']) : falha(0.25);
    passo.falha = disco.falha;
    try {
      if (op === 'sample') {
        const id = r.um([0, 0, 0, 1, 1, 2, 3, 4, -1]);
        const s = sessoes[id] ?? sessoes[0];
        s.ms += r.um([20000, 20000, 0, -5000, 1000000]);
        s.gold += r.um([0, 5, 100, -3]); s.xpTreinador += r.um([0, 50, 1000]);
        if (r.chance(0.03)) s.nick = r.um([null, 'outro', { x: 1 }, undefined]);
        if (r.chance(0.02)) s.fonte++;
        passo.id = id; passo.ativo = r.chance(0.8); passo.fonte = s.fonte;
        passo.resultado = r.um([
          ...Array(10).fill({ inGame: true, nick: s.nick, session: { ms: s.ms, gold: s.gold, xpTreinador: s.xpTreinador } }),
          null, { inGame: false }, { inGame: 1, nick: s.nick }, { inGame: true, nick: s.nick, session: null },
          { inGame: true, nick: s.nick, session: { ms: s.ms, gold: '5', xpTreinador: 1.5 } },
          { inGame: true, nick: s.nick, session: { ms: null, gold: s.gold, xpTreinador: p.MAX } }
        ]);
        passo.resultado = passo.resultado === null ? null : JSON.parse(JSON.stringify(passo.resultado));
        store.sample(id, passo.resultado, passo.ativo, t, s.fonte);
      } else if (op === 'record') {
        passo.id = r.um([0, 1, 2, 3, 4, -1]); passo.tipo = r.um([0, 2, 2, 1, 3]);
        store.record(passo.id, passo.tipo, t);
      } else if (op === 'flush') store.flush();
      else if (op === 'due') {
        passo.tipo = r.um(['daily', 'weekly']); passo.hora = r.um([0, 8, 22, 23]);
        passo.saida = store.due(passo.tipo, new Date(t), passo.hora);
        passo.periodo = p.period(new Date(t), passo.tipo === 'weekly', passo.hora);
      } else if (op === 'claim') {
        passo.tipo = r.um(['daily', 'weekly']);
        passo.chaves = store.due(passo.tipo, new Date(t + r.um([0, 86400000, 8 * 86400000])), 0) ??
          r.um([[], p.period(new Date(t), passo.tipo === 'weekly', 0), [p.day(new Date(t))]]);
        passo.saida = store.claim(passo.tipo, passo.chaves);
      } else if (op === 'message') {
        passo.chaves = r.um([[p.day(new Date(t))], p.period(new Date(t + 86400000), true, 0), p.period(new Date(t), false, 0)]);
        passo.privado = r.chance(0.3); passo.contas = r.um([1, 2, 4, 4, 0, -1, 2.7, 9, null]);
        passo.saida = store.message(passo.chaves, passo.privado, passo.contas ?? undefined);
      } else if (op === 'snapshot') passo.saida = store.snapshot();
      else {
        if (r.chance(bloqueado ? 0.6 : 0.08)) { passo.trocar = r.um(bloqueado ? [legado, de13, de13, null] : [...hostis, legado, de13, null]); passo.trocar === null ? disco.arquivos.delete('stats') : disco.arquivos.set('stats', passo.trocar); }
        store = p.open('stats', disco.fs);
      }
    } catch (e) { passo.erro = nomeErro(e); }
    passo.arquivo = disco.arquivos.get('stats') ?? null;
    passo.tmp = disco.arquivos.get('stats.tmp') ?? null;
    passos.push(passo);
  }
  // Arquivos grandes repetidos só entram quando mudam.
  let anterior = inicial;
  for (const passo of passos) {
    if (passo.arquivo === anterior) delete passo.arquivo; else anterior = passo.arquivo;
  }
  process.env.TZ = 'UTC';
  return { zona, inicial, passos };
}

// 90 dias guardados: o 91º descarta o mais velho e uma leitura antiga demais lança.
function retencao() {
  const disco = discoFalso({});
  const store = p.open('stats', disco.fs);
  const passos = [];
  for (const dia of [...Array.from({ length: 95 }, (_, i) => i), 0, 3, 5, 100]) {
    const passo = { op: 'record', id: 0, tipo: 2, t: Date.UTC(2026, 0, 1 + dia, 12) };
    try { store.record(0, 2, passo.t); } catch (e) { passo.erro = nomeErro(e); }
    passos.push(passo);
  }
  store.flush();
  return { zona: 'UTC', passos, final: disco.arquivos.get('stats') };
}

// --- despacho: pausa, silêncio, falha de gravação e de envio, chamada dupla ---
async function despacho(n) {
  process.env.TZ = 'UTC';
  const dias = { version: 2, days: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [p.day(new Date(2026, 11, 1 + i)), linhaBoa()]).filter(() => r.chance(0.7))),
    daily: r.um([null, null, '2026-12-05']), weekly: r.um([null, null, '2026-11-28']) };
  const inicial = n === 0 ? '{"estranho":0}' : JSON.stringify(dias);
  const disco = discoFalso({ stats: inicial });
  const store = p.open('stats', disco.fs);
  let atual, enviados, envio;
  const run = p.dispatcher({ store, clock: () => new Date(atual.t), paused: () => atual.pausas[Math.min(atual.consultas++, atual.pausas.length - 1)],
    config: () => ({ periodSummary: atual.resumo, quietHours: atual.silencio, privateAlerts: atual.privado, accountCount: atual.contas }),
    send: async texto => { enviados.push(texto); if (envio === enviados.length) throw new Error('envio'); } });
  const passos = [];
  let t = Date.UTC(2026, 11, 8, 6);
  for (let i = 0; i < 12; i++) {
    t += r.um([3600000, 8 * 3600000, 86400000, 2 * 86400000]);
    const passo = {
      t, teste: r.chance(0.15), pausas: r.um([[false], [false], [false], [true], [false, true, false], [false, false, true]]),
      resumo: { daily: r.chance(0.85), weekly: r.chance(0.85), hour: r.um([0, 7, 22]) },
      silencio: r.um([{ enabled: false }, { enabled: false }, { enabled: true, start: '22:00', end: '07:00' }]),
      privado: r.chance(0.3), contas: r.um([1, 2, 4]), falha: falha(0.2), envio: r.um([null, null, null, 1]), dupla: r.chance(0.2)
    };
    passo.quieto = isQuiet(passo.silencio, new Date(t));
    atual = { ...passo, consultas: 0 }; enviados = []; envio = passo.envio; disco.falha = passo.falha;
    try {
      const primeira = run(passo.teste);
      if (passo.dupla) await Promise.all([primeira, run(passo.teste)]); else await primeira;
    } catch (e) { passo.erro = nomeErro(e); }
    passo.enviados = enviados;
    passo.arquivo = disco.arquivos.get('stats');
    passos.push(passo);
  }
  return { inicial, passos };
}

// --- arquivos das versões antigas ---
const antigos = [legado, de13].map(texto => {
  const disco = discoFalso({ stats: texto });
  const store = p.open('stats', disco.fs);
  const chaves = p.period(new Date(Date.UTC(2026, 11, 7, 23)), true, 22);
  const lido = { snapshot: store.snapshot(), mensagem: store.message(chaves, false, 4), chaves };
  store.flush();
  const aberto = disco.arquivos.get('stats');
  store.record(3, 2, Date.UTC(2026, 11, 11, 12));
  lido.reservou = store.claim('daily', ['2026-12-10']);
  return { ...lido, aberto, depois: disco.arquivos.get('stats') };
});

const prefs = [null, {}, [], 'abc', p.defaults, { ...p.defaults, secret: 'x' }, { daily: true, weekly: false, hour: 0 },
  { daily: true, weekly: false, hour: 24 }, { daily: true, weekly: false, hour: -1 }, { daily: true, weekly: false, hour: 1.5 },
  { daily: 1, weekly: false, hour: 1 }, { daily: true, weekly: null, hour: 1 }, { daily: true, weekly: false, hora: 1 },
  { daily: true, weekly: false, hour: '1' }, { daily: false, weekly: true, hour: 23 }];

(async () => {
  const despachos = [];
  for (let n = 0; n < 20; n++) despachos.push(await despacho(n));
  gravar('period_summary', {
    fusos, meiasNoites, padrao: p.defaults,
    prefs: prefs.map(v => [v, p.validPref(v)]),
    roteiros: Array.from({ length: 14 }, (_, n) => roteiro(n)),
    retencao: retencao(),
    despachos, antigos
  });
})();
