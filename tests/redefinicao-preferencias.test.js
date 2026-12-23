// Integração da abertura suspensa e da redefinição explícita das preferências (main.js, revisão A): fatias
// literais do código rodando no vm, com fs real em pastas descartáveis e falhas simuladas por substituição
// pontual de métodos. Prova: erro de consulta não vira primeira execução; a cópia nasce exclusiva e 0600; a
// redefinição recusa o que não é arquivo regular, prepara o substituto antes da troca e, falhando no fim,
// mantém o original preservado na cópia e as gravações suspensas.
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

function runAbertura(t, { broken, fsOverride } = {}) {
  const dir = folder(t);
  const configPath = path.join(dir, 'preferences.json');
  if (broken !== undefined) fs.writeFileSync(configPath, broken);
  const context = { path, fs: fsWith(fsOverride), configPath, localStamp, createPreferencesGuard, startRead, describe: describeFake, appLog: appLogFake() };
  // const/let do topo da fatia não viram propriedades do contexto: o fim do script exporta o que interessa.
  vm.runInNewContext(SLICE_ABERTURA + '\n;Object.assign(this, { prefsLoad, saved, savedRaw, prefsErro, prefsGuard });', context);
  return { dir, configPath, context };
}

// Contexto com as duas fatias (auxiliares + redefinição) no mesmo escopo.
function runReset(t, { response = 0, copyName = 'preferences.quebrado-teste.json', fsOverride } = {}) {
  const dir = folder(t);
  const configPath = path.join(dir, 'preferences.json');
  const context = {
    path, fs: fsWith(fsOverride), crypto, structuredClone, configPath, prefsFolder: dir,
    dialog: { showMessageBox: async () => ({ response }) }, win: {},
    prefsGuard: guardOf(copyName), appLog: appLogFake(), describe: describeFake,
    backup: { pin: value => value }, mobilePolicy: { preferences: value => value }, profiles: { active: () => 'equilibrado' },
    config: { estritoSites: true, marca: 'meia-carga', notify: { enabled: true } },
    factoryConfig: { estritoSites: false, marca: 'fabrica', notify: { enabled: false } }
  };
  vm.runInNewContext(SLICE_TEMP, context);
  vm.runInNewContext(SLICE_RESET, context);
  return { dir, configPath, context };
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
  const { configPath, context } = runAbertura(t, { broken: '{', fsOverride: { writeFileSync: (p, ...rest) => { if (String(p).includes('.quebrado')) throw Error('ENOSPC: sem espaço'); return fs.writeFileSync(p, ...rest); } } });
  assert.equal(context.prefsGuard.canSave(), false, 'a suspensão não depende da cópia');
  assert.equal(fs.readFileSync(configPath, 'utf8'), '{', 'original intacto');
  const copyLog = context.appLog.lines.find(([, text]) => text.includes('A cópia de preservação falhou'));
  assert.ok(copyLog, 'a falha da cópia fica registrada');
});

test('redefinição: sucesso troca o arquivo pelos padrões e limpa a meia carga da memória', async t => {
  const { dir, configPath, context } = runReset(t);
  fs.writeFileSync(configPath, '{ meia carga'); // arquivo quebrado no lugar
  await context.offerPreferencesReset();
  assert.equal(context.prefsGuard.canSave(), true, 'gravações liberadas depois da troca');
  assert.equal(fs.readFileSync(configPath, 'utf8'), context.preferenceText(context.factoryConfig), 'o arquivo novo tem os padrões');
  if (process.platform !== 'win32') assert.equal(modeOf(configPath), 0o600, 'arquivo novo restrito');
  assert.equal(fs.readFileSync(path.join(dir, 'preferences.quebrado-teste.json'), 'utf8'), '{ meia carga', 'o original anterior está na cópia');
  assert.deepEqual(context.config, context.factoryConfig, 'a memória volta aos padrões de fábrica (meia carga sai)');
  assert.deepEqual(filesIn(dir), ['preferences.json', 'preferences.quebrado-teste.json'], 'nenhum temporário sobrando');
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

test('redefinição: sem nome de cópia livre, nada muda e não sobra substituto', async t => {
  const { dir, configPath, context } = runReset(t, { copyName: null });
  fs.writeFileSync(configPath, '{ meia carga');
  await context.offerPreferencesReset();
  assert.equal(context.prefsGuard.canSave(), false);
  assert.equal(fs.readFileSync(configPath, 'utf8'), '{ meia carga', 'original intacto');
  assert.deepEqual(filesIn(dir), ['preferences.json'], 'sem placeholder e sem substituto esquecido');
});

test('redefinição: rename do original falha, o original fica no lugar e nada é deixado para trás', async t => {
  const { dir, configPath, context } = runReset(t, { fsOverride: { renameSync: () => { throw Error('EBUSY: ocupado'); } } });
  fs.writeFileSync(configPath, '{ meia carga');
  await context.offerPreferencesReset();
  assert.equal(context.prefsGuard.canSave(), false);
  assert.equal(fs.readFileSync(configPath, 'utf8'), '{ meia carga', 'o original nem saiu do lugar');
  assert.deepEqual(filesIn(dir), ['preferences.json'], 'placeholder da cópia e substituto removidos');
});

test('redefinição: falha na troca final mantém o original na cópia e as gravações suspensas', async t => {
  const { dir, configPath, context } = runReset(t, { fsOverride: { renameSync: (from, to) => { if (to === configPath) throw Error('EIO: disco falhou'); return fs.renameSync(from, to); } } });
  fs.writeFileSync(configPath, '{ meia carga');
  await context.offerPreferencesReset();
  assert.equal(context.prefsGuard.canSave(), false, 'um início seguinte NÃO vira primeira execução: segue suspenso');
  assert.ok(!fs.existsSync(configPath), 'o lugar das preferências ficou vazio (a troca falhou de verdade)');
  assert.equal(fs.readFileSync(path.join(dir, 'preferences.quebrado-teste.json'), 'utf8'), '{ meia carga', 'o original está preservado na cópia');
  assert.ok(context.appLog.lines.some(([, text]) => text.includes('não pôde assumir o lugar') && text.includes('preferences.quebrado-teste.json')), 'o registro diz onde o original está');
});

test('writeAtomic grava de uma vez, restrito, e limpa o temporário quando a gravação falha', t => {
  const dir = folder(t);
  const target = path.join(dir, 'alvo.json');
  const context = { path, fs: fsWith(), crypto, backup: { pin: v => v }, mobilePolicy: { preferences: v => v }, profiles: { active: () => 'equilibrado' } };
  vm.runInNewContext(SLICE_TEMP, context);
  context.writeAtomic(target, '{"ok":true}');
  assert.equal(fs.readFileSync(target, 'utf8'), '{"ok":true}');
  if (process.platform !== 'win32') assert.equal(modeOf(target), 0o600);
  const broken = { ...fs, writeFileSync: (p, ...rest) => { if (String(p).includes('.tmp-')) throw Error('ENOSPC'); return fs.writeFileSync(p, ...rest); } };
  const context2 = { path, fs: broken, crypto, backup: { pin: v => v }, mobilePolicy: { preferences: v => v }, profiles: { active: () => 'equilibrado' } };
  vm.runInNewContext(SLICE_TEMP, context2);
  assert.throws(() => context2.writeAtomic(target, '{"outra":1}'), /ENOSPC/);
  assert.equal(fs.readFileSync(target, 'utf8'), '{"ok":true}', 'o destino continua com o conteúdo anterior');
  assert.deepEqual(filesIn(dir), ['alvo.json'], 'nenhum temporário esquecido');
});
