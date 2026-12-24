// Gera tests/fixtures/app_log.json rodando o JS original com um disco de mentira.
process.env.TZ = 'America/Sao_Paulo';
const path = require('node:path');
const { sorteio, gravar } = require('./gerar-comum.cjs');
const { createAppLog, createBurstGuard, describe, gone, localStamp } = require('../../../../src/app-log');

const r = sorteio(415);
const DIR = path.join(path.sep, 'dados', 'logs');
const NOMES = ['app.log', 'app.1.log', 'app.2.log', 'app.3.log', 'app.4.log', 'app.5.log'];
const METODOS = ['stat', 'ler', 'acrescentar', 'pasta', 'renomear', 'remover', 'esvaziar'];

function discoFalso(inicial, falhas) {
  const arquivos = new Map(Object.entries(inicial).map(([k, v]) => [path.join(DIR, k), v]));
  const falhou = (metodo, nome) => falhas.has(metodo + ':*') || falhas.has(metodo + ':' + path.basename(nome));
  const erro = code => Object.assign(new Error(code), { code });
  const exige = (metodo, nome) => { if (falhou(metodo, nome)) throw erro('EACCES'); };
  const ler = nome => { if (!arquivos.has(nome)) throw erro('ENOENT'); return arquivos.get(nome); };
  return {
    arquivos,
    mkdirSync: nome => exige('pasta', nome),
    appendFileSync: (nome, texto) => { exige('acrescentar', nome); arquivos.set(nome, (arquivos.get(nome) ?? '') + texto); },
    readFileSync: nome => { exige('ler', nome); return ler(nome); },
    statSync: nome => { exige('stat', nome); return { size: Buffer.byteLength(ler(nome)) }; },
    renameSync: (de, para) => { exige('renomear', de); const t = ler(de); arquivos.delete(de); arquivos.set(para, t); },
    rmSync: (nome, { force } = {}) => { exige('remover', nome); if (!arquivos.delete(nome) && !force) throw erro('ENOENT'); },
    truncateSync: nome => { exige('esvaziar', nome); ler(nome); arquivos.set(nome, ''); }
  };
}
const retrato = disco => Object.fromEntries([...disco.arquivos].map(([k, v]) => [path.basename(k), v]).sort());

const MENSAGENS = ['linha', 'caiu: token=abc123', 'https://pokeidle.io/?t=1', 'a\nb\r\nc', 'é 👑', 'x'.repeat(80), '', 'C:\\Users\\Alguem\\x',
  null, 7, true, [1, 'a'], { message: '  falhou  ' }, { stack: 'Error: x\n  at y', message: 'x' }, { stack: ' ', message: '' }, { code: 'E1' }, { stack: 3 }];
const ORIGENS = ['app', 'conta-1', 'com espaço!', '', null, 3, 'a'.repeat(30), 'ÁÉ', 'x_y-Z'];
const INICIAIS = ['', 'velha 1\nvelha 2\n', 'sem fim de linha', 'a\r\nb\r\n\n   \nc\n', 'é'.repeat(2100) + '\n', 'u\n'.repeat(12)];

const roteiros = [];
for (let n = 0; n < 90; n++) {
  const inicial = {};
  for (const nome of NOMES.slice(0, 4)) if (r.chance(0.3)) inicial[nome] = r.um(INICIAIS);
  const falhas = new Set();
  const sortearFalha = () => falhas.add(r.um(METODOS) + ':' + (r.chance(0.6) ? '*' : r.um(NOMES.slice(0, 3))));
  if (r.chance(0.25)) sortearFalha();
  const opcoes = {};
  if (r.chance(0.7)) opcoes.maxBytes = r.um([1, 60, 120, 300, 0, -1, 1.5]);
  if (r.chance(0.6)) opcoes.maxFiles = r.um([1, 2, 3, 0, 2.5]);
  if (r.chance(0.5)) opcoes.maxBuffer = r.um([1, 3, 8, 0]);
  const falhasIniciais = [...falhas];
  const disco = discoFalso(inicial, falhas);
  let carimbo = null;
  const log = createAppLog({ dir: DIR, fs: disco, now: () => 0, stamp: () => { if (carimbo === null) throw Error('sem relógio'); return carimbo; }, ...opcoes });
  const passos = [{ op: 'abrir', linhas: log.read(), arquivos: retrato(disco) }];
  for (let i = r.inteiro(3, 14); i > 0; i--) {
    const sorte = r.proximo();
    let passo;
    if (sorte < 0.6) {
      carimbo = r.chance(0.08) ? null : '2026-12-24T10:0' + r.inteiro(0, 9) + ':00.000Z';
      passo = { op: r.um(['info', 'warn', 'error']), origem: r.um(ORIGENS), mensagem: r.um(MENSAGENS), carimbo };
      log[passo.op](passo.origem, passo.mensagem);
    } else if (sorte < 0.72) {
      passo = { op: 'ler', n: r.um([null, 0, 1, 2, -1, 1.5, 100, 'omitido']) };
      passo.saida = passo.n === 'omitido' ? log.read() : log.read(passo.n);
    } else if (sorte < 0.8) {
      passo = { op: 'limpar' }; passo.ok = log.clear();
    } else if (sorte < 0.92) {
      sortearFalha(); passo = { op: 'falhas', falhas: [...falhas] };
    } else { falhas.clear(); passo = { op: 'falhas', falhas: [] }; }
    passo.linhas = log.read(); passo.arquivos = retrato(disco);
    passos.push(passo);
  }
  roteiros.push({ inicial, opcoes, falhas: falhasIniciais, passos });
}

const DETALHES = [null, {}, { reason: 'crashed', exitCode: 5 }, { type: 'GPU', reason: 'killed by /x y', exitCode: -1 }, { type: '', reason: null, exitCode: 0 },
  { type: 0 }, { type: true, reason: ['a', null, 2], exitCode: 1.5 }, { type: {}, reason: {}, exitCode: 1e21 }, { reason: 'é'.repeat(50) + 'a'.repeat(50) }, 'x', 3];
const erros = [...MENSAGENS, 'texto', 0, false, [], {}, { message: 5 }, [null]].map(e => ({ e, s: describe(e) }));
const motivos = DETALHES.map(d => ({ d, s: gone(d) }));
const carimbos = [0, 1, -1, 1796000000000, 1.9, -1.9, 253402300800000, 8.64e15, 8.64e15 + 1, -8.64e15 - 1, null]
  .map(ms => { const d = new Date(ms ?? NaN); return { ms, min: Number.isNaN(d.getTime()) ? 0 : -d.getTimezoneOffset(), s: localStamp(ms ?? NaN) }; })
  .filter(c => Number.isInteger(c.min));
// Fusos por deslocamento fixo, sem depender da base de fusos do computador.
const isos = [0, -1, 1.5, -1.5, 1796000000000, 253402300799999, 253402300800000, -62167219200000, -62167219200001, 8.64e15, -8.64e15, 8.64e15 + 1, null]
  .map(ms => { let s; try { s = new Date(ms ?? NaN).toISOString(); } catch { s = null; } return { ms, s }; });

const rajadas = [];
for (let n = 0; n < 60; n++) {
  const opcoes = {};
  if (r.chance(0.5)) opcoes.limit = r.um([1, 2, 3, 0, 2.5]);
  if (r.chance(0.5)) opcoes.windowMs = r.um([1, 100, 1000, 0, -5]);
  let t = 0;
  const guarda = createBurstGuard({ now: () => t, ...opcoes });
  const falhas = [];
  for (let i = 0; i < 20; i++) { t += r.um([0, 1, 10, 50, 100, 999, 1000, 20000, 60000, -500]); falhas.push([t, guarda()]); }
  rajadas.push({ opcoes, falhas });
}
gravar(path.join(__dirname, 'fixtures'), 'app_log', { roteiros, erros, motivos, carimbos, isos, rajadas });
