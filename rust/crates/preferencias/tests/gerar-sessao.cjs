// Gera tests/fixtures/sessao.json: roteiros do backup-session com disco de mentira e falhas.
process.env.TZ = 'America/Sao_Paulo';
const path = require('node:path');
const { sorteio, gravar } = require('../../registro/tests/gerar-comum.cjs');
const criar = require('./gerar-preferencias.cjs');
const { podarPreferencias } = require('./gerar-export-podar.cjs');
const backup = require('../../../../src/backup');
const exportOf = backup.exportOf; // arquivo "bom" de entrada, como o app atual exporta
// A sessão usa a exportação do Rust: fechada nos objetos aninhados (diferença deliberada do app atual).
backup.exportOf = (salvo, options) => {
  const out = exportOf(salvo, options);
  out.preferencias = podarPreferencias(out.preferencias);
  return out;
};
const { createBackupSession: criarSessaoOriginal, backupFileName } = require('../../../../src/backup-session');
// Divergência deliberada do app atual (revisão de 27/12): no Rust, prévia sem nada restaurável não deixa
// pendência — `apply` recusa com a falta de prévia e nada é gravado (nem cópia, nem preferências). A sessão
// de mentira aqui segue o Rust, para os roteiros conferirem iguais.
const SEM_PREVIA = 'Faça a prévia do backup de novo antes de aplicar: ela vale por 2 minutos e serve uma vez só.';
function createBackupSession(opcoes) {
  const s = criarSessaoOriginal(opcoes);
  let pendenciaVazia = false;
  const previaDeVerdade = s.previewFrom.bind(s), aplicarDeVerdade = s.apply.bind(s);
  s.previewFrom = origem => { const p = previaDeVerdade(origem); pendenciaVazia = Boolean(p && p.ok && p.quantas === 0); return p; };
  s.apply = memoria => {
    if (pendenciaVazia) {
      pendenciaVazia = false;
      opcoes.log.error('Backup não aplicado: não há prévia válida (não feita, vencida ou já usada).');
      throw new Error(SEM_PREVIA);
    }
    return aplicarDeVerdade(memoria);
  };
  return s;
}

// Conferência pesada: CASOS=3000 SEMENTE=7 SAIDA=/tmp/x node gerar-sessao.cjs
const r = sorteio(Number(process.env.SEMENTE || 99));
const g = criar(r);
const METODOS = ['existe', 'tamanho', 'ler', 'criar', 'escrever', 'fechar', 'renomear', 'remover'];
const ARQUIVO = '/dados/preferences.json', ANTES = '/dados/preferences.antes-do-backup.json';
const ORIGENS = ['/x/backup.json', '/x/outro.json', ARQUIVO, ANTES, '/dados/PREFERENCES.JSON', '/x/' + 'n'.repeat(130) + '.json'];
// Nos retratos e nas falhas, o temporário aparece como `<destino>.tmp`.
const limpo = nome => String(nome).replace(/\.\d+\.[0-9a-f]{12}\.tmp$/, '.tmp');

function discoFalso(arquivos, falhas) {
  const abertos = new Map();
  let proximo = 3;
  const erro = code => Object.assign(new Error(code + ': ' + 'caminho/secreto'), code === 'SEM' ? {} : { code });
  const exige = (metodo, nome) => { const code = falhas.get(metodo + ':*') ?? falhas.get(metodo + ':' + limpo(nome)); if (code) throw erro(code); };
  const pegar = nome => { if (!arquivos.has(nome)) throw erro('ENOENT'); return arquivos.get(nome); };
  return {
    existsSync: nome => { try { exige('existe', nome); } catch { return false; } return arquivos.has(nome); },
    statSync: nome => { exige('tamanho', nome); return { size: Buffer.byteLength(pegar(nome)) }; },
    readFileSync: (nome, enc) => { exige('ler', nome); const t = pegar(nome); return enc ? t : Buffer.from(t); },
    openSync: (nome, flag, mode) => {
      exige('criar', nome);
      if (flag !== 'wx' || mode !== 0o600) throw Error('abertura sem exclusão/0600');
      if (arquivos.has(nome)) throw erro('EEXIST');
      arquivos.set(nome, ''); abertos.set(proximo, nome); return proximo++;
    },
    writeFileSync: (fd, data) => { const nome = abertos.get(fd); exige('escrever', nome); arquivos.set(nome, String(data)); },
    closeSync: fd => { exige('fechar', abertos.get(fd)); },
    renameSync: (de, para) => { exige('renomear', para); const t = pegar(de); arquivos.delete(de); arquivos.set(para, t); },
    rmSync: nome => { exige('remover', nome); arquivos.delete(nome); }
  };
}
// Conteúdo longo entra como tamanho + FNV-1a: a comparação continua exata e a fixture fica pequena.
const resumo = t => {
  if (t.length <= 160) return t;
  let h = 2166136261;
  for (const byte of Buffer.from(t)) h = Math.imul(h ^ byte, 16777619) >>> 0;
  return '#' + Buffer.byteLength(t) + ':' + h;
};
const retrato = arquivos => Object.fromEntries([...arquivos].map(([k, v]) => [limpo(k), resumo(v)]).sort());
// Entradas de um caractere repetido entram como { rep, n }.
const curto = t => t.length > 1000 && t === t[0].repeat(t.length) ? { rep: t[0], n: t.length } : t;
const texto = preferencias => JSON.stringify({ app: 'pokeidle-multi', formato: 1, preferencias });
const bom = () => JSON.stringify(exportOf(g.completas(), { now: 0 }), null, 2);
const limpas = () => texto(r.chance(0.8) ? g.validas(r.inteiro(1, 12)) : g.prefs(r.inteiro(1, 6), 0));
const origem = () => r.um([bom, limpas, limpas, limpas, () => texto({ names: ['A', null, 'C', 'D'], kick: { priority: ['aa'] } }),
  () => texto({ alerts: false, shortcuts: undefined }), () => texto(g.prefs(3, 0.5)), () => 'lixo', () => '', ...(r.chance(0.3) ? [() => 'x'.repeat(262145), () => ' '.repeat(262144)] : [])])();
const atuais = () => r.um([
  () => JSON.stringify(g.prefs(r.inteiro(0, 6)), null, 2), () => JSON.stringify(g.completas()),
  () => JSON.stringify({ ...g.prefs(3, 0), mobileAccess: { origin: 'https://ficticio.exemplo.test' }, names: ['N1', 'N2', 'N3', 'N4'] }),
  () => JSON.stringify({ mobileAccess: null }), () => '{quebrado', () => '[1]', () => 'null', () => '"abc"', () => '{}'])();

const roteiros = [];
for (let n = 0; n < Number(process.env.CASOS || 150); n++) {
  const arquivos = new Map();
  if (r.chance(0.85)) arquivos.set(ARQUIVO, atuais());
  arquivos.set('/x/backup.json', r.chance(0.8) ? (r.chance(0.6) ? limpas() : bom()) : origem());
  const inicial = Object.fromEntries([...arquivos].map(([k, v]) => [k, curto(v)]));
  let anterior = '', aplicadoAntes = 'null';
  const falhas = new Map(), logs = [];
  let tempo = 1796000000000;
  const ttl = r.um([120000, 120000, 1000]);
  const sessao = createBackupSession({ file: ARQUIVO, fs: discoFalso(arquivos, falhas), now: () => tempo, version: '1.4.0', ttl, token: () => 'ficticio',
    log: { info: m => logs.push(['info', m]), error: m => logs.push(['error', m]) } });
  const passos = [];
  let memoria = null;
  const sortearMemoria = () => r.um([null, 'x', g.prefs(r.inteiro(0, 6), 0.1), g.completas(), g.validas(20), g.validas(10)]);
  const roteiroGuiado = r.chance(0.7) ? ['previa', 'aplicar', 'fixar'] : [];
  for (let i = r.inteiro(3, 14); i > 0; i--) {
    const op = roteiroGuiado.shift() ?? r.um(['previa', 'previa', 'aplicar', 'aplicar', 'fixar', 'fixar', 'exportar', 'tempo', 'falha', 'sarar', 'gravar']);
    let passo = { op };
    const resultado = f => { try { passo.ok = f() ?? null; } catch (e) { passo.erro = e.message; } };
    if (op === 'previa') { passo.origem = r.chance(0.8) ? '/x/backup.json' : r.um(ORIGENS); resultado(() => sessao.previewFrom(passo.origem)); }
    else if (op === 'aplicar') { memoria = sortearMemoria(); passo.memoria = memoria; resultado(() => sessao.apply(memoria)); }
    else if (op === 'fixar') {
      let m = memoria && typeof memoria === 'object' && r.chance(0.6) ? { ...memoria } : sortearMemoria();
      if (m && typeof m === 'object' && r.chance(0.6)) Object.assign(m, r.chance(0.5) ? g.validas(3) : g.prefs(r.inteiro(1, 3), 0.1));
      m = JSON.parse(JSON.stringify(m));
      passo.memoria = m; passo.saida = JSON.stringify(sessao.pin(m));
    }
    else if (op === 'exportar') { passo.destino = r.um(ORIGENS); resultado(() => sessao.exportTo(passo.destino)); }
    else if (op === 'tempo') { passo.ms = r.um([0, 999, 1000, 1001, 119999, 120000, 500000]); tempo += passo.ms; }
    else if (op === 'falha') {
      passo.chave = r.um(METODOS) + ':' + r.um(['*', '*', ARQUIVO, ANTES, ARQUIVO + '.tmp', ANTES + '.tmp', '/x/backup.json']);
      passo.codigo = r.um(['EACCES', 'ENOSPC', 'SEM', 'codigo minusculo']); falhas.set(passo.chave, passo.codigo);
    }
    else if (op === 'sarar') falhas.clear();
    else { passo.caminho = r.um([ARQUIVO, '/x/backup.json', '/x/outro.json']); passo.conteudo = passo.caminho === ARQUIVO ? atuais() : origem(); arquivos.set(passo.caminho, passo.conteudo); }
    // Só o que mudou desde o passo anterior.
    const agora = JSON.stringify(retrato(arquivos)), aplicado = JSON.stringify(sessao.applied);
    if (agora !== anterior) passo.arquivos = retrato(arquivos);
    if (aplicado !== aplicadoAntes) passo.aplicado = aplicado;
    anterior = agora; aplicadoAntes = aplicado;
    if (logs.length) passo.logs = logs.splice(0);
    if (passo.conteudo !== undefined) passo.conteudo = curto(passo.conteudo);
    passos.push(passo);
  }
  roteiros.push({ inicial, ttl, antes: sessao.before, passos });
}
const nomes = [0, 1796000000000, 1796007599999, -1, 8.64e15 + 1, null].map(ms => {
  const d = new Date(ms ?? NaN);
  return { ms, min: Number.isNaN(d.getTime()) ? 0 : -d.getTimezoneOffset(), s: backupFileName(ms ?? NaN) };
});
gravar(process.env.SAIDA || path.join(__dirname, 'fixtures'), 'sessao', { roteiros, nomes });
