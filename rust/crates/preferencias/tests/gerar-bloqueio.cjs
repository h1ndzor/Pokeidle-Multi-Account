// Gera tests/fixtures/bloqueio.json: roteiros do password-lock com disco, relógio, sorteio e scrypt de mentira.
// Senhas inventadas; nenhum arquivo real é lido.
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const { sorteio, gravar } = require('../../registro/tests/gerar-comum.cjs');
const { passwordLock } = require('../../../../src/password-lock');

// Conferência pesada: CASOS=20000 SEMENTE=7 SAIDA=/tmp/x node gerar-bloqueio.cjs
const r = sorteio(Number(process.env.SEMENTE || 2412));
const ARQ = '/falso/password-lock.json';
// A mesma derivação de brinquedo está em tests/bloqueio.rs.
function derivar(senha, sal) {
  const out = Buffer.alloc(32);
  for (let i = 0; i < 32; i++) {
    let h = 2166136261;
    for (const byte of Buffer.from(sal + '|' + senha + '|' + i)) h = Math.imul(h ^ byte, 16777619) >>> 0;
    out[i] = h & 255;
  }
  return out;
}
const originais = { read: fs.readFileSync, write: fs.writeFileSync, rename: fs.renameSync, unlink: fs.unlinkSync, scrypt: crypto.scryptSync, uuid: crypto.randomUUID, bytes: crypto.randomBytes };
let arquivos, falhas, sorteados;
const erro = code => Object.assign(new Error(code), { code });
const exige = m => { if (falhas.has(m)) throw erro(falhas.get(m)); };
const pegar = n => { if (!arquivos.has(n)) throw erro('ENOENT'); return arquivos.get(n); };
function trocar() {
  fs.readFileSync = nome => { exige('ler'); return pegar(nome); };
  fs.writeFileSync = (nome, dados, o) => { exige('gravar'); if (o.flag !== 'wx' || o.mode !== 0o600) throw Error('sem exclusão/0600'); arquivos.set(nome, String(dados)); };
  fs.renameSync = (de, para) => { exige('renomear'); const t = pegar(de); arquivos.delete(de); arquivos.set(para, t); };
  fs.unlinkSync = nome => { exige('apagar'); pegar(nome); arquivos.delete(nome); };
  crypto.scryptSync = (senha, sal, n, o) => { if (n !== 32 || o.N !== 32768 || o.r !== 8 || o.p !== 1 || o.maxmem !== 64 * 1024 * 1024) throw Error('parâmetros do scrypt mudaram'); return derivar(senha, sal.toString('hex')); };
  crypto.randomUUID = () => 'uuid-' + (++sorteados);
  crypto.randomBytes = n => Buffer.alloc(n, ++sorteados);
}
function destrocar() {
  Object.assign(fs, { readFileSync: originais.read, writeFileSync: originais.write, renameSync: originais.rename, unlinkSync: originais.unlink });
  Object.assign(crypto, { scryptSync: originais.scrypt, randomUUID: originais.uuid, randomBytes: originais.bytes });
}
const SENHAS = ['abcdef', 'ficticia-1', 'ñañaña', '👑👑👑👑👑👑', '👑👑👑', 'abcde', '', 'x'.repeat(256), 'x'.repeat(257)];
const SAL = '0'.repeat(31) + 'a';
const bom = extra => ({ salt: SAL, hash: derivar('abcdef', SAL).toString('hex'), params: { N: 32768, r: 8, p: 1 }, minutes: 5, ...extra });
const REGISTROS = [bom(), bom({ failures: 0, lastFailure: 0 }), bom({ failures: 3, lastFailure: 1796000000000 }), bom({ failures: 7, lastFailure: 1795999999999, minutes: 0 }),
  bom({ failures: 8, lastFailure: 0 }), bom({ failures: 0, lastFailure: 1 }), bom({ failures: 1 }), bom({ lastFailure: 0 }), bom({ failures: -1, lastFailure: 0 }), bom({ failures: 1.5, lastFailure: 0 }),
  bom({ failures: 1, lastFailure: Number.MAX_SAFE_INTEGER - 60000 }), bom({ failures: 1, lastFailure: Number.MAX_SAFE_INTEGER - 59999 }), bom({ minutes: 7 }), bom({ minutes: '5' }),
  bom({ mais: 1 }), bom({ params: { N: 16384, r: 8, p: 1 } }), bom({ params: { N: 32768, r: 8 } }), bom({ params: { N: 32768, r: 8, p: 1, x: 1 } }), bom({ params: [32768, 8, 1] }), bom({ params: 'abc' }),
  bom({ salt: SAL.toUpperCase() }), bom({ hash: 'ab' }), { salt: SAL }, {}, [], null, 7];
const CONTEUDOS = [undefined, undefined, ...REGISTROS.map(x => JSON.stringify(x)), '', '{', '\ufeff' + JSON.stringify(bom())];

const roteiros = [];
for (let n = 0; n < Number(process.env.CASOS || 160); n++) {
  arquivos = new Map(); falhas = new Map(); sorteados = 0;
  const conteudo = n < CONTEUDOS.length ? CONTEUDOS[n] : r.chance(0.35) ? undefined : JSON.stringify(REGISTROS[r.um([0, 0, 1, 1, 2, 3, 10])]);
  if (conteudo !== undefined) arquivos.set(ARQ, conteudo);
  if (r.chance(0.06)) falhas.set('ler', r.um(['EACCES', 'ENOENT']));
  const falhaInicial = falhas.get('ler') ?? null;
  let tempo = 1796000000000;
  const logs = [], passos = [];
  trocar();
  try {
    const trava = passwordLock(ARQ, { now: () => tempo, log: m => logs.push(m) });
    const anota = passo => {
      passo.travado = trava.locked; passo.estado = trava.state(); passo.arquivos = Object.fromEntries([...arquivos].sort()); passo.logs = logs.splice(0);
      passos.push(passo);
    };
    anota({ op: 'abrir' });
    let atual = 'abcdef';
    const guiado = r.chance(0.7) ? ['tempo', 'destravar'] : [];
    for (let i = r.inteiro(3, 14); i > 0; i--) {
      const op = guiado.shift() ?? r.um(['destravar', 'destravar', 'atualizar', 'atualizar', 'atualizar', 'travar', 'ocioso', 'tempo', 'falha', 'sarar']);
      const passo = { op };
      const tenta = f => { try { passo.ok = f() ?? null; } catch (e) { if (e.code) passo.disco = e.code; else passo.erro = e.message; } };
      if (op === 'destravar') { passo.valor = r.chance(0.75) ? atual : r.um([...SENHAS, null, 7]); tenta(() => trava.unlock(passo.valor)); }
      else if (op === 'atualizar') {
        const acao = r.um(['save', 'save', 'save', 'remove', 'outra', null]);
        const senha = r.um([...SENHAS, atual, 'ficticia-2', 'ficticia-2', 'ficticia-3', '', null, 6]);
        passo.pedido = { current: r.chance(0.7) ? atual : r.um([...SENHAS, null]), password: senha, confirmation: r.chance(0.85) ? senha : r.um(SENHAS), minutes: r.um([0, 5, 15, 30, 60, 5, 5, 7, '5', null]) };
        for (const k of Object.keys(passo.pedido)) if (r.chance(0.04)) delete passo.pedido[k];
        passo.acao = acao;
        tenta(() => trava.update(acao, passo.pedido));
        if (!passo.erro && !passo.disco && acao === 'save' && passo.pedido.password) atual = passo.pedido.password;
      }
      else if (op === 'travar') tenta(() => trava.lock());
      else if (op === 'ocioso') { passo.s = r.um([0, 299, 300, 900, 3600, 1e9]); tenta(() => trava.idle(passo.s)); }
      else if (op === 'tempo') { passo.ms = r.um([60000, 60000, 999, 1000, 2000, 4000, 8000, 31999, 32000, 60000, -5000]); tempo += passo.ms; }
      else if (op === 'falha') { passo.metodo = r.um(['gravar', 'renomear', 'apagar']); falhas.set(passo.metodo, 'ENOSPC'); }
      else falhas.clear();
      anota(passo);
    }
  } finally { destrocar(); }
  roteiros.push({ ...(conteudo === undefined ? {} : { inicial: conteudo }), falhaInicial, passos });
}
gravar(process.env.SAIDA || path.join(__dirname, 'fixtures'), 'bloqueio', { roteiros });
