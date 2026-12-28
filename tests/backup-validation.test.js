// Validação do conteúdo de um backup importado: mesmos tipos, limites e chaves do carregamento do app.
// Todos os dados são fictícios; nenhum arquivo real do computador é lido.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { exportOf, parseBackup, validatePreferences, MAX_BYTES } = require('../src/backup');
const { RETIRED } = require('../src/automacao-retirada');
const { createBackupSession } = require('../src/backup-session');
const { defaults: SHORTCUT_DEFAULTS } = require('../src/shortcuts');

const DIR = '/home/pessoa/Fictício';
const FILE = path.join(DIR, 'preferences.json');
const BEFORE = path.join(DIR, 'preferences.antes-do-backup.json');
const TARGET = path.join(DIR, 'backup-ficticio.json');
const NOW = Date.parse('2026-12-22T12:00:00Z');
const NO_PREVIEW = 'Faça a prévia do backup de novo antes de aplicar: ela vale por 2 minutos e serve uma vez só.';
const BIG = 'O arquivo é grande demais para ser um backup (o máximo é 256 KB).';
const MARK = 'VALOR-FICTICIO-NAO-PODE-APARECER-XYZ';

// Preferências fictícias no formato do app, com todas as chaves que podem ir para o backup.
const preferences = () => ({
  appearance: { palette: 'gelo', density: 'comfortable', text: 'standard', motion: 'system' },
  rail: { collapsed: false }, focusColumn: { collapsed: true }, performanceProfile: 'Equilibrado',
  viewMode: 'grid', accountCount: 4, alerts: true,
  notify: { quedas: true, lenta: false, shiny: true, p5: true, drop: true, sniper: false, reminders: true, lives: false, liveEnded: false, estoque: false, kick: true, objetivos: true },
  names: ['Conta Fictícia 1', 'Conta Fictícia 2', 'Conta Fictícia 3', 'Conta Fictícia 4'],
  colors: ['#6ee7b7', '#60a5fa', '#fbbf24', '#c084fc'], zoom: [1, 1.25, 1, 1], muted: [false, false, false, false],
  browsers: ['default', 'edge', 'chrome', 'firefox'], lightMode: false, lightPinned: [false, false, false, false],
  economy: false, memory: { enabled: true, limitMb: 500, hours: 0 }, trayMode: false, startWithWindows: false,
  objectives: { tasks: [{ id: 'tarefa-ficticia-1', text: 'Objetivo fictício', period: 'diaria', doneAt: 0 }] },
  order: [0, 1, 2, 3], autoHunt: [false, false, false, false],
  torreAuto: { enabled: [false, false, false, false], alvo: [10, 10, 10, 10], done: ['', '', '', ''], hour: [18, 18, 18, 18], remind: [true, true, true, true], remindHour: [19, 19, 19, 19] },
  torreSwap: { enabled: [false, false, false, false] }, passeAuto: [false, false, false, false], passeRemind: [true, true, true, true],
  url: 'https://pokeidle.io', schedules: Array.from({ length: 4 }, () => ({ enabled: false, ranges: [] })),
  kick: { priorityEnabled: false, priority: ['canal-alfa'] },
  periodSummary: { daily: false, weekly: false, hour: 22 }, alertRules: [], updateChannel: 'stable',
  shortcuts: { ...SHORTCUT_DEFAULTS }, autoRecover: false, enabled: [true, true, true, true], zoomFull: [1, 1, 1, 1], keepAwake: false,
  accountAlerts: { windows: [true, true, true, true], remote: [true, true, true, true] },
  quietHours: { enabled: false, start: '23:00', end: '07:00' }, privateAlerts: false, miniReport: false,
  // Fora da lista permitida: nunca devem aparecer no arquivo exportado.
  remote: { channel: 'discord', secret: 'enc:QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo=' }, votedAt: [1, 0, 0, 0],
  window: { bounds: { x: 1, y: 2, width: 1200, height: 800 } }
});

const backupText = (preferencias, extra = {}) => JSON.stringify({ app: 'pokeidle-multi', formato: 1, versao: '1.3.0-beta.1', criadoEm: '2026-12-22T12:00:00.000Z', preferencias, ...extra }, null, 2);

// Disco em memória: arquivos por caminho, chamadas registradas e nada real é tocado.
function fakeDisk(files = {}) {
  const store = new Map(Object.entries(files)), calls = [];
  let nextFd = 1;
  const fdFiles = new Map();
  return {
    store, calls,
    existsSync: target => { calls.push('exists'); return store.has(target); },
    statSync: target => { calls.push('stat'); if (!store.has(target)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); return { size: Buffer.byteLength(store.get(target)) }; },
    readFileSync: target => { calls.push('read'); return store.get(target); },
    openSync: (target, flags, mode) => {
      calls.push('write');
      if (flags === 'wx' && store.has(target)) throw Object.assign(new Error('EEXIST ' + target), { code: 'EEXIST' });
      const fd = nextFd++;
      fdFiles.set(fd, target);
      store.set(target, '');
      return fd;
    },
    closeSync: fd => { fdFiles.delete(fd); },
    writeFileSync: (target, data) => {
      calls.push('write');
      if (typeof target === 'number') {
        const file = fdFiles.get(target);
        store.set(file, store.get(file) + String(data));
        return;
      }
      store.set(target, String(data));
    },
    copyFileSync: (from, to) => { calls.push('copy'); store.set(to, store.get(from)); },
    renameSync: (from, to) => { calls.push('rename'); store.set(to, store.get(from)); store.delete(from); },
    rmSync: target => { calls.push('rm'); store.delete(target); }
  };
}

function setup(files = {}) {
  const disk = fakeDisk(files), lines = [];
  const session = createBackupSession({ file: FILE, fs: disk, version: '1.3.0-beta.1', now: () => NOW,
    log: { info: text => lines.push('info: ' + text), error: text => lines.push('erro: ' + text) } });
  return { session, disk, lines };
}

// Um backup recusado não grava nem apaga nada e deixa a aplicação sem prévia.
function refused(text, message) {
  const { session, disk } = setup({ [FILE]: JSON.stringify({ names: ['Fictícia 1', 'Fictícia 2', 'Fictícia 3', 'Fictícia 4'], alerts: true }), [TARGET]: text });
  const before = disk.store.get(FILE);
  const out = session.previewFrom(TARGET);
  assert.equal(out.ok, false, 'o backup deve ser recusado');
  assert.equal(out.quantas, 0); assert.equal(out.descartadas, 0);
  assert.match(out.erro, message || /^Backup recusado: /);
  assert.ok(out.erro.length > 12, 'mensagem em português');
  assert.ok(!out.erro.includes(MARK), 'a mensagem não repete valores do arquivo');
  assert.deepEqual([...disk.store.keys()].sort(), [FILE, TARGET].sort(), 'nada é gravado');
  assert.equal(disk.store.get(FILE), before, 'as preferências ficam como estavam');
  assert.ok(!disk.calls.includes('write') && !disk.calls.includes('copy') && !disk.calls.includes('rename'), 'sem escrita');
  assert.throws(() => session.apply(), error => error.message === NO_PREVIEW);
  return out.erro;
}

test('backup válido (exportado do app) passa na validação, preserva o antes-do-backup e aplica igual', () => {
  const exported = exportOf(preferences(), { version: '1.3.0-beta.1', now: NOW });
  const text = JSON.stringify(exported, null, 2);
  assert.ok(!text.includes('enc:QUJD') && !text.includes('votedAt') && !text.includes('"window"'));
  const strict = parseBackup(text, { strict: true });
  assert.deepEqual([strict.ok, strict.erro, strict.descartadas], [true, '', 0]);
  for (const key of RETIRED) assert.equal(Object.hasOwn(exported.preferencias, key), false, key + ' não sai no backup');
  assert.equal(validatePreferences(exported.preferencias), '');
  const current = JSON.stringify({ names: ['Antiga 1', 'Antiga 2', 'Antiga 3', 'Antiga 4'], alerts: true, remote: { secret: 'enc:LOCAL' } });
  const { session, disk } = setup({ [FILE]: current, [TARGET]: text });
  const preview = session.previewFrom(TARGET);
  assert.equal(preview.ok, true);
  assert.equal(preview.quantas, Object.keys(exported.preferencias).length);
  disk.calls.length = 0;
  assert.deepEqual(session.apply({}), { ok: true, reiniciar: true });
  assert.equal(disk.store.get(BEFORE), current, 'a cópia antes do backup continua sendo feita');
  const written = JSON.parse(disk.store.get(FILE));
  assert.deepEqual([written.names, written.economy, written.url, written.remote.secret], [preferences().names, false, 'https://pokeidle.io', 'enc:LOCAL']);
  assert.equal(written.votedAt, undefined);
});

test('valores com cara de segredo dentro de um campo válido continuam sendo descartados e contados, sem recusar o backup', () => {
  const back = parseBackup(backupText({ names: ['meu.token=ficticio123', 'Conta 2', 'Conta 3', 'Conta 4'] }), { strict: true });
  assert.deepEqual([back.ok, back.descartadas, back.preferencias.names], [true, 1, [null, 'Conta 2', 'Conta 3', 'Conta 4']]);
});

test('tipos errados são recusados com mensagem em português e sem gravar nada', () => {
  const cases = [
    { names: 'não é uma lista' }, { names: ['A', 'B', 'C', 7] }, { alerts: 'sim' },
    { notify: { quedas: 'sim' } }, { notify: { sniper: true, quedas: 1 } },
    { zoom: [1, '2', 1, 1] }, { order: [0, 1, 2, '3'] }, { colors: ['#000000', 7, '#000000', '#000000'] },
    { torreAuto: { remind: [true, true, true, 'sim'] } }, { kick: { priorityEnabled: 'sim' } },
    { objectives: { tasks: 'não' } }, { quietHours: { enabled: 'sim', start: '23:00', end: '07:00' } },
    { url: 7 }, { appearance: 'gelo' }, { appearance: { palette: 1 } }, { accountAlerts: { windows: 'sim' } }
  ];
  for (const bad of cases) {
    const out = refused(backupText({ names: ['Fictícia 1', 'Fictícia 2', 'Fictícia 3', 'Fictícia 4'], ...bad }));
    assert.match(out, /tipo inválido|formato inválido/, JSON.stringify(bad));
  }
});

test('valores fora de faixa ou de tamanho são recusados sem gravar nada', () => {
  const longName = 'n'.repeat(25);
  const cases = [
    { accountCount: 7 }, { zoom: [1, 9, 1, 1] }, { zoomFull: [1, 0.1, 1, 1] },
    { order: [0, 0, 1, 2] }, { torreAuto: { remindHour: [18, 18, 25, 18] } },
    { torreAuto: { done: ['31/12/2026', '', '', ''] } }, { names: [longName, 'B', 'C', 'D'] }, { names: ['', 'B', 'C', 'D'] },
    { colors: ['#12345g', '#000000', '#000000', '#000000'] }, { url: 'https://outro-site.example/' },
    { quietHours: { enabled: true, start: '25:00', end: '07:00' } }, { quietHours: { enabled: true, start: '07:00', end: '07:00' } },
    { kick: { priorityEnabled: true, priority: ['Canal Inválido'] } }, { performanceProfile: 'Perfil-inexistente' },
    { updateChannel: 'latest' }, { periodSummary: { daily: 'sim', weekly: false, hour: 22 } },
    { alertRules: [{ enabled: true, type: 'xpH', account: 0, limit: 10, minutes: 5, extra: 1 }] },
    { shortcuts: { ...SHORTCUT_DEFAULTS, extra: 'x' } },
    { objectives: { tasks: [{ id: 'id-com-espaco inválido', text: 'Oi', period: 'diaria', doneAt: 0 }] } }
  ];
  for (const bad of cases) {
    const out = refused(backupText({ names: ['Fictícia 1', 'Fictícia 2', 'Fictícia 3', 'Fictícia 4'], ...bad }));
    assert.match(out, /fora do limite|formato inválido|chave desconhecida/, JSON.stringify(bad));
  }
});

test('chaves desconhecidas em qualquer nível são recusadas, sem ecoar nomes ou valores do arquivo', () => {
  const cases = [
    backupText({ names: ['Fictícia 1', 'Fictícia 2', 'Fictícia 3', 'Fictícia 4'], futureOption: MARK }),
    backupText({ notify: { quedas: true, inventada: MARK } }),
    backupText({ kick: { token: MARK } }),
    backupText({ remote: { secret: MARK } }),
    backupText({ objectives: { tasks: [{ id: 'tarefa-1', text: 'Objetivo fictício', period: 'diaria', doneAt: 0, extra: MARK }] } }),
    backupText({ torreDia: { remind: [false, false, false, false], extra: MARK } }),
    backupText({ appearance: { palette: 'gelo', extra: MARK } })
  ];
  for (const text of cases) {
    const erro = refused(text, /configuração que esta versão do app não conhece|chave desconhecida/);
    assert.ok(!erro.includes(MARK), 'sem repetir o valor');
    assert.ok(!erro.includes('token') && !erro.includes('segredo') && !erro.includes('inventada'), 'sem repetir a chave do arquivo');
  }
});

test('backup grande demais e JSON malformado são recusados sem tocar no disco e sem ecoar o conteúdo', () => {
  const huge = backupText({ names: ['x'.repeat(300 * 1024), 'B', 'C', 'D'] });
  assert.ok(Buffer.byteLength(huge) > MAX_BYTES);
  assert.equal(refused(huge, /grande demais/), BIG);
  const broken = '{"app":"pokeidle-multi","formato":1,"preferencias":{"names":["' + MARK + '"';
  const erro = refused(broken, /corrompido|não é um backup/);
  assert.ok(!erro.includes(MARK));
  assert.match(erro, /em português|corrompido/);
});

test('null legado em nome de conta e tarefa é aceito; null em qualquer outra posição continua recusado', () => {
  const back = parseBackup(backupText({ names: [null, 'B', 'C', 'D'],
    objectives: { tasks: [null, { id: 'tarefa-1', text: 'Objetivo fictício', period: 'diaria', doneAt: 0 }] } }), { strict: true });
  assert.equal(back.ok, true, back.erro);
  assert.deepEqual(back.preferencias.names, [null, 'B', 'C', 'D']);
  assert.deepEqual(back.preferencias.objectives.tasks, [null, { id: 'tarefa-1', text: 'Objetivo fictício', period: 'diaria', doneAt: 0 }]);
  const cases = [
    { names: [{}, 'B', 'C', 'D'] }, { colors: [null, '#000000', '#000000', '#000000'] },
    { zoom: [null, 1, 1, 1] }, { zoomFull: [null, 1, 1, 1] }, { muted: [null, false, false, false] },
    { lightPinned: [null, false, false, false] }, { enabled: [null, true, true, true] },
    { browsers: [null, 'default', 'default', 'default'] }, { order: [null, 1, 2, 3] },
    { passeRemind: [null, true, true, true] }, { accountAlerts: { windows: [null, true, true, true] } },
    { torreAuto: { done: [null, '', '', ''] } },
    { torreAuto: { remind: [null, true, true, true] } }, { torreAuto: { remindHour: [null, 16, 16, 16] } },
    { kick: { priority: [null] } }, { alertRules: [null] },
    { objectives: { tasks: [42] } }, { objectives: { tasks: [{ id: 'tarefa-1', text: null, period: 'diaria', doneAt: 0 }] } }
  ];
  for (const bad of cases) {
    const out = refused(backupText({ names: ['A', 'B', 'C', 'D'], ...bad }));
    assert.match(out, /tipo inválido|formato inválido|fora do limite/, JSON.stringify(bad));
  }
});

test('campo desconhecido no envelope recusa o arquivo inteiro; os metadados históricos seguem aceitos', () => {
  const text = backupText({ alerts: false }, { futureField: MARK, futureNested: { a: 1 } });
  const erro = refused(text, /campo que esta versão do app não conhece/);
  assert.ok(!erro.includes(MARK) && !erro.includes('futureField'), 'sem ecoar nome ou valor do campo');
  assert.equal(parseBackup(text).ok, false, 'também recusa sem o modo estrito');
  // Envelope só com os campos históricos passa (versao e criadoEm são metadados aceitos).
  assert.equal(parseBackup(backupText({ alerts: false }), { strict: true }).ok, true);
  // Em preferencias a regra continua como antes: desconhecida recusa no modo estrito.
  assert.match(refused(backupText({ alerts: false, futureOption: MARK })), /configuração que esta versão do app não conhece/);
});

test('automação retirada num backup antigo: ligada, desligada ou quebrada, é contada e descartada sem recusar o resto', () => {
  const on = [true, true, true, true];
  const antigo = { alerts: false, autoHunt: on, passeAuto: on, torreSwap: { enabled: on }, autoRecover: true, memory: { enabled: true, limitMb: 400, hours: 0.5 },
    schedules: 'qualquer coisa', huntV2: [{ pref: { modo: 'trocar' } }], hunt: { enabled: on }, sniper: { enabled: on, autoUpdate: true }, torreEscolha: on, huntAttempts: [], mobileActionsEnabled: true,
    torreAuto: { enabled: on, alvo: [100, 100, 100, 100], hour: [18, 18, 18, 18], remind: [false, true, true, true] }, notify: { sniper: true, quedas: true } };
  const back = parseBackup(backupText(antigo), { strict: true });
  assert.equal(back.ok, true, back.erro);
  assert.equal(back.descartadas, RETIRED.length, 'a prévia mostra quantas foram ignoradas');
  assert.deepEqual(back.preferencias, { alerts: false, torreDia: { remind: [false, true, true, true] }, notify: { quedas: true } });
  const { session, disk } = setup({ [FILE]: JSON.stringify({ ...antigo, alerts: true }), [TARGET]: backupText(antigo) });
  assert.equal(session.previewFrom(TARGET).ok, true);
  session.apply({});
  const written = disk.store.get(FILE);
  const { DESLIGADO } = require('../src/automacao-retirada');
  for (const key of [...RETIRED.filter(key => !(key in DESLIGADO)), 'alvo', 'trocar']) assert.ok(!written.includes('"' + key + '"'), key + ' não fica nem no arquivo');
  for (const [key, value] of Object.entries(DESLIGADO)) assert.deepEqual(JSON.parse(written)[key], value, key + ' fica gravada como desligada');
  assert.match(parseBackup(backupText({ memory: JSON.parse('{"__proto__":{"x":1}}') })).erro, /chave proibida/, 'conteúdo hostil dentro da chave retirada continua recusado');
});
