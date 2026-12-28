// Integração da abertura suspensa e da redefinição explícita das preferências (main.js, revisão A): fatias
// literais do código rodando no vm, com fs real em pastas descartáveis e falhas simuladas por substituição
// pontual de métodos. Prova: erro de consulta não vira primeira execução; a cópia nasce exclusiva e 0600
// (inclusive a partir de original legado 0644); a redefinição recusa o que não é arquivo regular (lstat),
// preserva os bytes numa cópia conferida sem mover o original, só então troca o destino de forma atômica; se a
// cópia ou a troca falhar, o original fica no lugar, os artefatos criados saem e as gravações seguem suspensas
// (uma nova guarda no mesmo diretório não reabre como primeira execução).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { startRead, createPreferencesGuard } = require('../src/preferences-guard');

const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');

const slice = (startMark, endMark) => {
  const start = main.indexOf(startMark);
  const end = main.indexOf(endMark, start);
  assert.ok(start > 0 && end > start, 'fatia encontrada no main.js: ' + startMark);
  return main.slice(start, end);
};

// Fatia da abertura: guarda, suspensão, cópia preservada e decisão da leitura (até a carga do arquivo).
const SLICE_ABERTURA = slice('const prefsFolder = path.dirname(configPath);', '// Na primeira execução');
// Fatia dos auxiliares de gravação usados pela redefinição: temporário exclusivo, texto das preferências.
const SLICE_TEMP = slice('// Temporário novo, exclusivo e restrito (0600) desde a criação; a criação com wx recusa caminho ocupado.', '// Pasta de Downloads');
// Auxiliar de cópia exclusiva usado tanto na abertura quanto na redefinição.
const SLICE_WRITE_EXCLUSIVE = slice('function writeExclusive(target, data) {', '// Pasta de Downloads');
// Fatia da redefinição: diálogo, conferência do objeto do lugar, troca em três passos e volta aos padrões.
const SLICE_RESET = slice('async function offerPreferencesReset', 'function createWindow');

const describeFake = error => (error && error.message) || String(error);
const localStamp = () => 'teste';

// fs real com substituições pontuais (uma falha simulada por teste; o resto continua de verdade).
const fsWith = (overrides = {}) => ({ ...fs, ...overrides });

const appLogFake = () => {
  const lines = [];
  return { lines, error: (...a) => lines.push(['error', a.join(' ')]), warn: (...a) => lines.push(['warn', a.join(' ')]), info: (...a) => lines.push(['info', a.join(' ')]) };
};

// Guarda de mentira para a fatia da redefinição (o estado suspenso começa verdadeiro: só aparece depois de
// uma leitura que falhou na abertura).
const guardOf = copyName => {
  let suspended = true;
  return { copyName: () => copyName, suspend() { suspended = true; }, resume() { suspended = false; }, canSave: () => !suspended };
};

const modeOf = p => (fs.statSync(p).mode & 0o777);

function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prefs-r2-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function openAbertura(dir, { broken, fsOverride } = {}) {
  const configPath = path.join(dir, 'preferences.json');
  if (broken !== undefined) fs.writeFileSync(configPath, broken);
  const context = { path, fs: fsWith(fsOverride), configPath, localStamp, createPreferencesGuard, startRead, describe: describeFake, appLog: appLogFake() };
  // const/let do topo da fatia não viram propriedades do contexto: o fim do script exporta o que interessa.
  vm.runInNewContext(SLICE_ABERTURA + '\n' + SLICE_WRITE_EXCLUSIVE + '\n;Object.assign(this, { prefsLoad, saved, savedRaw, prefsErro, prefsGuard });', context);
  return { dir, configPath, context };
}

function runAbertura(t, { before, ...options } = {}) {
  const dir = folder(t);
  if (before) before(dir);
  return openAbertura(dir, options);
}

// Contexto com as duas fatias (auxiliares + redefinição) no mesmo escopo.
function runReset(t, { response = 0, copyName = 'preferences.quebrado-teste.json', fsOverride } = {}) {
  const dir = folder(t);
  const configPath = path.join(dir, 'preferences.json');
  const context = {
    path, fs: fsWith(fsOverride), crypto, structuredClone, configPath, prefsFolder: dir,
    dialog: { showMessageBox: async () => ({ response }) }, win: {},
    prefsGuard: guardOf(copyName), appLog: appLogFake(), describe: describeFake,
    backup: { pin: value => value }, mobilePolicy: { preferences: value => value }, ...require('../src/automacao-retirada'), profiles: { active: () => 'equilibrado' },
    config: { estritoSites: true, marca: 'meia-carga', notify: { enabled: true } },
    factoryConfig: { estritoSites: false, marca: 'fabrica', notify: { enabled: false } }
  };
  vm.runInNewContext(SLICE_TEMP, context);
  vm.runInNewContext(SLICE_RESET, context);
  return { dir, configPath, context };
};

// Bytes de todos os arquivos da pasta, por nome: prova que nada anterior mudou (nem apagado nem trocado).
const snapshot = dir => Object.fromEntries(fs.readdirSync(dir).sort().map(name => [name, fs.readFileSync(path.join(dir, name)).toString('hex')]));

// Contexto da redefinição com a guarda REAL (createPreferencesGuard) e fs real na pasta temporária.
// guardExists permite simular a consulta de nome (p. ex. resposta falsa para um nome já ocupado).
function runResetReal(t, { response = 0, guardExists, fsOverride } = {}) {
  const dir = folder(t);
  const configPath = path.join(dir, 'preferences.json');
  const prefsGuard = createPreferencesGuard({ stamp: 'teste', exists: guardExists ? nome => guardExists(nome, dir) : nome => fs.existsSync(path.join(dir, nome)) });
  const context = {
    path, fs: fsWith(fsOverride), crypto, structuredClone, configPath, prefsFolder: dir,
    dialog: { showMessageBox: async () => ({ response }) }, win: {},
    prefsGuard, appLog: appLogFake(), describe: describeFake,
    backup: { pin: value => value }, mobilePolicy: { preferences: value => value }, ...require('../src/automacao-retirada'), profiles: { active: () => 'equilibrado' },
    config: { estritoSites: true, marca: 'meia-carga', notify: { enabled: true } },
    factoryConfig: { estritoSites: false, marca: 'fabrica', notify: { enabled: false } }
  };
  vm.runInNewContext(SLICE_TEMP, context);
  vm.runInNewContext(SLICE_RESET, context);
  return { dir, configPath, prefsGuard, context };
};

const filesIn = dir => fs.readdirSync(dir).sort();

test('abertura: JSON truncado suspende, preserva cópia 0600 e não altera o original', t => {
  const { dir, configPath, context } = runAbertura(t, { broken: '{' });
  assert.equal(context.prefsLoad.outcome, 'suspended');
  assert.equal(context.prefsLoad.reason, 'invalid');
  assert.equal(context.prefsGuard.canSave(), false, 'gravações automáticas suspensas');
  const copies = filesIn(dir).filter(name => name !== 'preferences.json');
  assert.equal(copies.length, 1, 'exatamente uma cópia de preservação');
  assert.equal(fs.readFileSync(path.join(dir, copies[0]), 'utf8'), '{', 'a cópia guarda o conteúdo original');
  if (process.platform !== 'win32') assert.equal(modeOf(path.join(dir, copies[0])), 0o600, 'cópia restrita desde a criação');
  assert.equal(fs.readFileSync(configPath, 'utf8'), '{', 'o original continua no lugar, intacto');
});

test('abertura: raiz que não é objeto (lista) também suspende e é preservada', t => {
  const { dir, context } = runAbertura(t, { broken: '[]' });
  assert.equal(context.prefsLoad.outcome, 'suspended');
  assert.equal(context.prefsLoad.reason, 'invalid');
  assert.equal(filesIn(dir).filter(name => name !== 'preferences.json').length, 1, 'conteúdo preservado na cópia');
});

test('abertura: erro de leitura (EIO) suspende sem copiar e sem virar primeira execução', t => {
  const eio = Object.assign(Error('falha de entrada'), { code: 'EIO' });
  const { dir, context } = runAbertura(t, { fsOverride: { readFileSync: p => { if (String(p).endsWith('preferences.json')) throw eio; return fs.readFileSync(p, 'utf8'); } } });
  assert.equal(context.prefsLoad.outcome, 'suspended');
  assert.equal(context.prefsLoad.reason, 'unreadable');
  assert.equal(context.prefsErro && context.prefsErro.code, 'EIO', 'o motivo fica guardado para o registro');
  assert.equal(context.prefsGuard.canSave(), false);
  assert.deepEqual(filesIn(dir), [], 'nada foi escrito: sem cópia, sem preferences.json novo');
});

test('abertura: ENOENT confirmado é primeira execução, sem criar arquivo nenhum', t => {
  const { dir, context } = runAbertura(t, {});
  assert.equal(context.prefsLoad.outcome, 'first-run');
  assert.equal(context.prefsGuard.canSave(), true);
  assert.deepEqual(filesIn(dir), [], 'a abertura não grava nada por conta própria');
});

test('abertura: falha na cópia de preservação não derruba a suspensão nem apaga o original', t => {
  const { configPath, context } = runAbertura(t, { broken: '{', fsOverride: { writeFileSync: (p, ...rest) => { if (typeof p === 'number' || String(p).includes('.quebrado')) throw Error('ENOSPC: sem espaço'); return fs.writeFileSync(p, ...rest); } } });
  assert.equal(context.prefsGuard.canSave(), false, 'a suspensão não depende da cópia');
  assert.equal(fs.readFileSync(configPath, 'utf8'), '{', 'original intacto');
  const copyLog = context.appLog.lines.find(([, text]) => text.includes('A cópia de preservação falhou'));
  assert.ok(copyLog, 'a falha da cópia fica registrada');
});

test('abertura: sem nome de cópia livre, copyName é validado antes do caminho e o motivo vai ao registro', t => {
  const nomes = ['preferences.quebrado-teste.json', ...Array.from({ length: 98 }, (_, i) => `preferences.quebrado-teste-${i + 2}.json`)];
  const { dir, configPath, context } = runAbertura(t, { broken: '{', before: dir => { for (const nome of nomes) fs.writeFileSync(path.join(dir, nome), 'ocupado'); } });
  assert.equal(context.prefsLoad.outcome, 'suspended');
  assert.equal(context.prefsGuard.canSave(), false, 'continua suspenso');
  const copyLog = context.appLog.lines.find(([, text]) => text.includes('A cópia de preservação falhou') && text.includes('nenhum nome de cópia livre'));
  assert.ok(copyLog, 'o motivo aparece no registro, sem erro de caminho nulo');
  assert.equal(fs.readFileSync(configPath, 'utf8'), '{', 'original intacto');
  assert.equal(filesIn(dir).length, nomes.length + 1, 'nenhum arquivo novo (nem cópia vazia) foi criado');
});

test('redefinição: sucesso troca o arquivo pelos padrões, cópia 0600 e limpa a meia carga da memória', async t => {
  const { dir, configPath, context } = runReset(t);
  fs.writeFileSync(configPath, '{ meia carga'); // arquivo quebrado no lugar
  await context.offerPreferencesReset();
  assert.equal(context.prefsGuard.canSave(), true, 'gravações liberadas depois da troca');
  assert.equal(fs.readFileSync(configPath, 'utf8'), context.preferenceText(context.factoryConfig), 'o arquivo novo tem os padrões');
  if (process.platform !== 'win32') assert.equal(modeOf(configPath), 0o600, 'arquivo novo restrito');
  if (process.platform !== 'win32') assert.equal(modeOf(path.join(dir, 'preferences.quebrado-teste.json')), 0o600, 'a cópia também é restrita (nasceu 0600)');
  assert.equal(fs.readFileSync(path.join(dir, 'preferences.quebrado-teste.json'), 'utf8'), '{ meia carga', 'o original anterior está na cópia');
  assert.deepEqual(context.config, context.factoryConfig, 'a memória volta aos padrões de fábrica (meia carga sai)');
  assert.deepEqual(filesIn(dir), ['preferences.json', 'preferences.quebrado-teste.json'], 'nenhum temporário sobrando');
});

test('redefinição: original legado 0644 vira cópia 0600 (a cópia não herda as permissões do original)', async t => {
  const { dir, configPath, context } = runReset(t);
  fs.writeFileSync(configPath, '{"legado":true}');
  if (process.platform !== 'win32') fs.chmodSync(configPath, 0o644); // arquivo legado com permissão mais ampla
  await context.offerPreferencesReset();
  assert.equal(context.prefsGuard.canSave(), true);
  const copy = path.join(dir, 'preferences.quebrado-teste.json');
  assert.equal(fs.readFileSync(copy, 'utf8'), '{"legado":true}', 'a cópia guarda o original');
  if (process.platform !== 'win32') {
    assert.equal(modeOf(copy), 0o600, 'a cópia é 0600 mesmo partindo de original 0644');
    assert.equal(modeOf(configPath), 0o600, 'o novo preferences.json é 0600');
  }
  assert.deepEqual(filesIn(dir), ['preferences.json', 'preferences.quebrado-teste.json']);
});

test('redefinição: pasta no lugar das preferências é recusada e nada muda', async t => {
  const { dir, configPath, context } = runReset(t);
  fs.mkdirSync(configPath); // objeto que não é arquivo regular
  await context.offerPreferencesReset();
  assert.equal(context.prefsGuard.canSave(), false, 'continua suspenso');
  assert.ok(fs.statSync(configPath).isDirectory(), 'a pasta continua no lugar');
  assert.deepEqual(filesIn(dir), ['preferences.json'], 'nenhuma cópia nem substituto criados');
  assert.ok(context.appLog.lines.some(([, text]) => text.includes('Redefinição recusada')));
});

test('redefinição: cancelamento no diálogo não muda nada', async t => {
  const { dir, configPath, context } = runReset(t, { response: 1 });
  fs.writeFileSync(configPath, '{ meia carga');
  await context.offerPreferencesReset();
  assert.equal(context.prefsGuard.canSave(), false);
  assert.equal(fs.readFileSync(configPath, 'utf8'), '{ meia carga', 'original intacto');
  assert.deepEqual(filesIn(dir), ['preferences.json']);
});

test('redefinição: sem nome de cópia livre, nada muda, o motivo é registrado e não sobra substituto', async t => {
  const { dir, configPath, context } = runReset(t, { copyName: null });
  fs.writeFileSync(configPath, '{ meia carga');
  await context.offerPreferencesReset();
  assert.equal(context.prefsGuard.canSave(), false);
  assert.equal(fs.readFileSync(configPath, 'utf8'), '{ meia carga', 'original intacto');
  assert.deepEqual(filesIn(dir), ['preferences.json'], 'sem placeholder e sem substituto esquecido');
  assert.ok(context.appLog.lines.some(([, text]) => text.includes('Redefinição recusada') && text.includes('nenhum nome de cópia livre')), 'o motivo vai ao registro');
});

test('redefinição: falha no rename final mantém o original no lugar, limpa cópia/temporário e nova guarda segue suspensa', async t => {
  const { dir, configPath, context } = runReset(t, { fsOverride: { renameSync: (from, to) => { if (to === configPath) throw Error('EIO: disco falhou'); return fs.renameSync(from, to); } } });
  fs.writeFileSync(configPath, '{ meia carga');
  await context.offerPreferencesReset();
  assert.equal(context.prefsGuard.canSave(), false, 'a guarda da sessão segue suspensa');
  assert.equal(fs.readFileSync(configPath, 'utf8'), '{ meia carga', 'o original NUNCA saiu do lugar');
  assert.deepEqual(filesIn(dir), ['preferences.json'], 'a cópia e o temporário criados saíram; nada acumulado');
  assert.ok(context.appLog.lines.some(([, text]) => text.includes('não pôde assumir o lugar') && text.includes('O original continua no lugar')), 'o registro diz que o original ficou');
  // NOVA guarda no mesmo diretório, como na abertura seguinte: não pode reabrir como primeira execução.
  const reopened = openAbertura(dir);
  assert.equal(reopened.context.prefsLoad.outcome, 'suspended', 'arquivo original inválido continua suspenso');
  assert.equal(reopened.context.prefsLoad.reason, 'invalid');
  assert.equal(reopened.context.prefsGuard.canSave(), false, 'um início seguinte NÃO vira primeira execução');
});

test('redefinição: falha ao preservar (gravar a cópia) não prossegue e não deixa cópia vazia', async t => {
  let copyFd = null;
  const fsOverride = {
    openSync: (p, ...rest) => { const fd = fs.openSync(p, ...rest); if (String(p).includes('.quebrado')) copyFd = fd; return fd; },
    writeFileSync: (p, ...rest) => { if (typeof p === 'number' && p === copyFd) throw Error('ENOSPC: sem espaço'); return fs.writeFileSync(p, ...rest); }
  };
  const { dir, configPath, context } = runReset(t, { fsOverride });
  fs.writeFileSync(configPath, '{ meia carga');
  await context.offerPreferencesReset();
  assert.equal(context.prefsGuard.canSave(), false, 'continua suspenso');
  assert.equal(fs.readFileSync(configPath, 'utf8'), '{ meia carga', 'o original fica no lugar');
  assert.deepEqual(filesIn(dir), ['preferences.json'], 'sem cópia vazia/parcial e sem temporário');
  assert.ok(context.appLog.lines.some(([, text]) => text.includes('Não foi possível preservar') && text.includes('Nada mudou')), 'o motivo vai ao registro');
});

test('redefinição: cópia que não confere é apagada e a redefinição não prossegue', async t => {
  const fsOverride = { readFileSync: (p, ...rest) => String(p).includes('.quebrado') ? Buffer.from('conteúdo errado') : fs.readFileSync(p, ...rest) };
  const { dir, configPath, context } = runReset(t, { fsOverride });
  fs.writeFileSync(configPath, '{ meia carga');
  await context.offerPreferencesReset();
  assert.equal(context.prefsGuard.canSave(), false);
  assert.equal(fs.readFileSync(configPath, 'utf8'), '{ meia carga', 'original intacto');
  assert.deepEqual(filesIn(dir), ['preferences.json'], 'a cópia que não conferiu foi apagada');
  assert.ok(context.appLog.lines.some(([, text]) => text.includes('Não foi possível preservar') && text.includes('não confere')));
});

test('redefinição: link simbólico no lugar das preferências é recusado (lstat, não segue link)', async t => {
  if (process.platform === 'win32') return t.skip('criação de link simbólico exige privilégio no Windows');
  const { dir, configPath, context } = runReset(t);
  const real = path.join(dir, 'real.json');
  fs.writeFileSync(real, '{"ok":true}');
  fs.symlinkSync(real, configPath);
  await context.offerPreferencesReset();
  assert.equal(context.prefsGuard.canSave(), false);
  assert.ok(fs.lstatSync(configPath).isSymbolicLink(), 'o link continua no lugar');
  assert.deepEqual(filesIn(dir), ['preferences.json', 'real.json'], 'nada foi copiado nem trocado');
  assert.ok(context.appLog.lines.some(([, text]) => text.includes('Redefinição recusada')));
});

test('save real: falha no rename ou na escrita limpa o temporário e mantém o destino', t => {
  const runSave = fsOverride => {
    const dir = folder(t), configPath = path.join(dir, 'preferences.json');
    fs.writeFileSync(configPath, '{"antes":true}');
    const context = { path, fs: fsWith(fsOverride), crypto, configPath, config: { alerts: true }, prefsGuard: { canSave: () => true }, prefsRefusalLogged: false,
      appLog: appLogFake(), describe: describeFake, backup: { pin: v => v }, mobilePolicy: { preferences: v => v }, ...require('../src/automacao-retirada'), profiles: { active: () => 'equilibrado' } };
    vm.runInNewContext(slice('function save() {', '// Pasta de Downloads'), context);
    return { dir, configPath, context };
  };
  for (const [name, fsOverride] of [['rename', { renameSync: () => { throw Error('EIO: disco falhou'); } }], ['escrita', { writeFileSync: (p, ...rest) => { if (typeof p === 'number') throw Error('ENOSPC: sem espaço'); return fs.writeFileSync(p, ...rest); } }]]) {
    const { dir, configPath, context } = runSave(fsOverride);
    assert.throws(() => context.save(), /EIO|ENOSPC/, name);
    assert.equal(fs.readFileSync(configPath, 'utf8'), '{"antes":true}', name + ': destino intacto');
    assert.deepEqual(filesIn(dir), ['preferences.json'], name + ': nenhum .tmp-* sobrando');
    assert.equal(context.prefsGuard.canSave(), true, name + ': a guarda não foi suspensa por falha de gravação');
  }
  const { dir, configPath, context } = runSave({});
  context.save();
  assert.deepEqual(JSON.parse(fs.readFileSync(configPath, 'utf8')), { alerts: true, performanceProfile: 'equilibrado', ...require('../src/automacao-retirada').DESLIGADO }, 'save bem-sucedido grava o conteúdo');
  if (process.platform !== 'win32') assert.equal(modeOf(configPath), 0o600, 'destino restrito');
  assert.deepEqual(filesIn(dir), ['preferences.json'], 'save bem-sucedido não deixa temporário');
});

test('abertura (guarda real): nome ocupado — EEXIST, erro antes de criar e falha depois de criar não perdem cópias anteriores', t => {
  const candidate = 'preferences.quebrado-teste.json';
  const prev = Buffer.from('cópia anterior preservada');
  const eio = () => Object.assign(Error('EIO simulado'), { code: 'EIO' });
  const set = (dir, broken = undefined) => {
    const configPath = path.join(dir, 'preferences.json');
    if (broken !== undefined) fs.writeFileSync(configPath, broken);
    return configPath;
  };

  // 1) Nome ocupado e consulta falsa: a abertura exclusiva devolve EEXIST e a cópia anterior fica.
  {
    const dir = folder(t);
    set(dir, '{');
    fs.writeFileSync(path.join(dir, candidate), prev);
    const before = snapshot(dir);
    const { context } = openAbertura(dir, { fsOverride: { existsSync: p => String(p).endsWith('quebrado-teste.json') ? false : fs.existsSync(p) } });
    assert.equal(context.prefsLoad.outcome, 'suspended');
    assert.equal(context.prefsGuard.canSave(), false);
    assert.deepEqual(snapshot(dir), before, 'EEXIST: todos os bytes anteriores iguais');
    assert.ok(context.appLog.lines.some(([, text]) => text.includes('A cópia de preservação falhou') && text.includes('EEXIST')), 'EEXIST fica registrado');
  }
  // 2) Erro antes de criar (EIO) com o nome ocupado: nada anterior é apagado.
  {
    const dir = folder(t);
    set(dir, '{');
    fs.writeFileSync(path.join(dir, candidate), prev);
    const before = snapshot(dir);
    const fail = p => typeof p === 'string' && p.endsWith(candidate);
    const { context } = openAbertura(dir, { fsOverride: {
      existsSync: p => String(p).endsWith('quebrado-teste.json') ? false : fs.existsSync(p),
      openSync: (p, ...rest) => { if (fail(p)) throw eio(); return fs.openSync(p, ...rest); },
      writeFileSync: (p, ...rest) => { if (fail(p)) throw eio(); return fs.writeFileSync(p, ...rest); }
    } });
    assert.equal(context.prefsLoad.outcome, 'suspended');
    assert.equal(context.prefsGuard.canSave(), false);
    assert.deepEqual(snapshot(dir), before, 'erro antes de criar: todos os bytes anteriores iguais');
    assert.ok(context.appLog.lines.some(([, text]) => text.includes('A cópia de preservação falhou') && text.includes('EIO')), 'EIO fica registrado');
  }
  // 3) Falha depois de criar a cópia nova (nome livre ao lado da ocupada): só a própria cópia sai.
  {
    const dir = folder(t);
    set(dir, '{');
    fs.writeFileSync(path.join(dir, candidate), prev);
    const before = snapshot(dir);
    const { context } = openAbertura(dir, { fsOverride: {
      writeFileSync: (p, ...rest) => {
        if (typeof p === 'number') throw Object.assign(Error('ENOSPC simulado'), { code: 'ENOSPC' });
        if (typeof p === 'string' && p.includes('.quebrado')) {
          // Caminho antigo (writeFileSync com nome): cria o parcial e falha, exercitando a limpeza do próprio arquivo.
          fs.writeFileSync(p, 'parcial');
          throw Object.assign(Error('ENOSPC simulado'), { code: 'ENOSPC' });
        }
        return fs.writeFileSync(p, ...rest);
      }
    } });
    assert.equal(context.prefsLoad.outcome, 'suspended');
    assert.equal(context.prefsGuard.canSave(), false);
    assert.deepEqual(snapshot(dir), before, 'falha depois de criar: só a cópia própria sai; anteriores intactas');
    assert.ok(context.appLog.lines.some(([, text]) => text.includes('A cópia de preservação falhou') && text.includes('ENOSPC')));
  }
});

test('redefinição (guarda real): nome ocupado/EEXIST, erro antes de criar e colisão na criação não apagam cópias anteriores', async t => {
  const copy1 = 'preferences.quebrado-teste.json';
  const copy2 = 'preferences.quebrado-teste-2.json';
  const prev = Buffer.from('cópia anterior da abertura');
  const foreign = Buffer.from('arquivo alheio criado na colisão');
  const eio = () => Object.assign(Error('EIO simulado'), { code: 'EIO' });
  // Guarda real com consulta falsa só para o nome já ocupado (como se a consulta não o visse).
  const stale = (nome, dir) => nome === copy1 ? false : fs.existsSync(path.join(dir, nome));
  const prepare = opts => {
    const r = runResetReal(t, opts);
    fs.writeFileSync(r.configPath, '{ meia carga');
    fs.writeFileSync(path.join(r.dir, copy1), prev);
    r.context.prefsGuard.suspend('invalid'); // como na abertura que falhou
    return r;
  };

  // 1) Nome ocupado + EEXIST real: a cópia anterior fica com os mesmos bytes.
  {
    const r = prepare({ guardExists: stale });
    const before = snapshot(r.dir);
    await r.context.offerPreferencesReset();
    assert.equal(r.context.prefsGuard.canSave(), false);
    assert.deepEqual(snapshot(r.dir), before, 'EEXIST: todos os bytes anteriores iguais');
    assert.ok(r.context.appLog.lines.some(([, text]) => text.includes('Não foi possível preservar') && text.includes('EEXIST')), 'EEXIST fica registrado');
  }
  // 2) Erro antes de criar (EIO na abertura) com o nome ocupado: nada anterior é apagado.
  {
    const r = prepare({ guardExists: stale, fsOverride: { openSync: (p, ...rest) => { if (String(p).endsWith(copy1)) throw eio(); return fs.openSync(p, ...rest); } } });
    const before = snapshot(r.dir);
    await r.context.offerPreferencesReset();
    assert.equal(r.context.prefsGuard.canSave(), false);
    assert.deepEqual(snapshot(r.dir), before, 'erro antes de criar: todos os bytes anteriores iguais');
  }
  // 3) Erro ao ler o original (antes de qualquer tentativa de cópia): a cópia anterior continua.
  {
    const r = prepare({ guardExists: stale, fsOverride: { readFileSync: (p, ...rest) => { if (String(p).endsWith('preferences.json') && !String(p).includes('.quebrado')) throw eio(); return fs.readFileSync(p, ...rest); } } });
    const before = snapshot(r.dir);
    await r.context.offerPreferencesReset();
    assert.equal(r.context.prefsGuard.canSave(), false);
    assert.deepEqual(snapshot(r.dir), before, 'leitura do original falhou: todos os bytes anteriores iguais');
    assert.ok(r.context.appLog.lines.some(([, text]) => text.includes('Não foi possível preservar') && text.includes('EIO')));
  }
  // 4) Colisão entre a consulta e a criação: outro processo cria o -2 depois da consulta; EEXIST; o alheio fica.
  {
    const r = runResetReal(t, { fsOverride: { openSync: (p, ...rest) => {
      if (typeof p === 'string' && p.endsWith(copy2) && rest[0] === 'wx' && !fs.existsSync(p)) fs.writeFileSync(p, foreign);
      return fs.openSync(p, ...rest);
    } } });
    fs.writeFileSync(r.configPath, '{ meia carga');
    fs.writeFileSync(path.join(r.dir, copy1), prev);
    r.context.prefsGuard.suspend('invalid');
    const before = snapshot(r.dir);
    await r.context.offerPreferencesReset();
    const expected = { ...before, [copy2]: foreign.toString('hex') };
    assert.equal(r.context.prefsGuard.canSave(), false);
    assert.deepEqual(snapshot(r.dir), expected, 'colisão: original, primeira cópia e o arquivo alheio intactos');
    assert.ok(r.context.appLog.lines.some(([, text]) => text.includes('Não foi possível preservar') && text.includes('EEXIST')), 'EEXIST registrado');
  }
  // 5) Falha depois de criar a cópia (gravar o descritor): só a própria cópia nova sai; anteriores intactas.
  {
    const r = runResetReal(t, { fsOverride: { writeFileSync: (p, ...rest) => {
      if (typeof p === 'number') throw Object.assign(Error('ENOSPC simulado'), { code: 'ENOSPC' });
      return fs.writeFileSync(p, ...rest);
    } } });
    fs.writeFileSync(r.configPath, '{ meia carga');
    r.context.prefsGuard.suspend('invalid');
    const before = snapshot(r.dir);
    await r.context.offerPreferencesReset();
    assert.equal(r.context.prefsGuard.canSave(), false);
    assert.deepEqual(snapshot(r.dir), before, 'falha ao gravar: cópia própria sai, nada anterior muda');
  }
});

test('writeExclusive fecha o descritor uma única vez (sucesso, erro de gravação e erro de fechamento)', t => {
  const dir = folder(t);
  const load = overrides => {
    const context = { path, fs: fsWith(overrides) };
    vm.runInNewContext(SLICE_WRITE_EXCLUSIVE, context);
    return context;
  };

  // 1) Sucesso: um único fechamento e conteúdo gravado.
  const closedOk = [];
  const okTarget = path.join(dir, 'ok.json');
  load({ closeSync: fd => { closedOk.push(fd); return fs.closeSync(fd); } }).writeExclusive(okTarget, 'conteúdo');
  assert.equal(closedOk.length, 1, 'sucesso: fecha uma vez');
  assert.equal(fs.readFileSync(okTarget, 'utf8'), 'conteúdo');

  // 2) Falha ao gravar: fecha uma vez e apaga só a cópia desta tentativa.
  const closedWrite = [];
  const writeTarget = path.join(dir, 'falha-escrita.json');
  assert.throws(() => load({
    writeFileSync: (p, ...rest) => { if (typeof p === 'number') throw Object.assign(Error('ENOSPC simulado'), { code: 'ENOSPC' }); return fs.writeFileSync(p, ...rest); },
    closeSync: fd => { closedWrite.push(fd); return fs.closeSync(fd); }
  }).writeExclusive(writeTarget, 'x'), /ENOSPC/);
  assert.equal(closedWrite.length, 1, 'falha ao gravar: fecha uma vez');
  assert.equal(fs.existsSync(writeTarget), false, 'a cópia parcial foi apagada');

  // 3) Erro no fechamento depois de liberar o descritor: não fecha de novo (nem atinge outro arquivo que reutilize o número).
  const closeTarget = path.join(dir, 'falha-fechar.json');
  const otherFile = path.join(dir, 'outro.json');
  fs.writeFileSync(otherFile, 'outro');
  let closeCalls = 0;
  let otherFd = null;
  const failingClose = load({
    closeSync: fd => {
      closeCalls++;
      if (closeCalls === 1) {
        fs.closeSync(fd);
        otherFd = fs.openSync(otherFile, 'r');
        throw Object.assign(Error('EIO no fechamento'), { code: 'EIO' });
      }
      return fs.closeSync(fd);
    }
  });
  assert.throws(() => failingClose.writeExclusive(closeTarget, 'x'), /EIO no fechamento/);
  assert.equal(closeCalls, 1, 'erro de fechamento: não tenta fechar o descritor duas vezes');
  assert.ok(fs.fstatSync(otherFd).isFile(), 'o outro arquivo aberto no intervalo continua aberto');
  fs.closeSync(otherFd);
  assert.equal(fs.existsSync(closeTarget), false, 'a cópia criada nesta tentativa foi apagada');
  assert.equal(fs.readFileSync(okTarget, 'utf8'), 'conteúdo', 'o arquivo anterior segue intacto');
});

test('writeAtomic grava de uma vez, restrito, e limpa o temporário quando a gravação falha', t => {
  const dir = folder(t);
  const target = path.join(dir, 'alvo.json');
  const context = { path, fs: fsWith(), crypto, backup: { pin: v => v }, mobilePolicy: { preferences: v => v }, ...require('../src/automacao-retirada'), profiles: { active: () => 'equilibrado' } };
  vm.runInNewContext(SLICE_TEMP, context);
  context.writeAtomic(target, '{"ok":true}');
  assert.equal(fs.readFileSync(target, 'utf8'), '{"ok":true}');
  if (process.platform !== 'win32') assert.equal(modeOf(target), 0o600);
  const broken = { ...fs, writeFileSync: (p, ...rest) => { if (typeof p === 'number') throw Error('ENOSPC'); return fs.writeFileSync(p, ...rest); } };
  const context2 = { path, fs: broken, crypto, backup: { pin: v => v }, mobilePolicy: { preferences: v => v }, ...require('../src/automacao-retirada'), profiles: { active: () => 'equilibrado' } };
  vm.runInNewContext(SLICE_TEMP, context2);
  assert.throws(() => context2.writeAtomic(target, '{"outra":1}'), /ENOSPC/);
  assert.equal(fs.readFileSync(target, 'utf8'), '{"ok":true}', 'o destino continua com o conteúdo anterior');
  assert.deepEqual(filesIn(dir), ['alvo.json'], 'nenhum temporário esquecido');
});
