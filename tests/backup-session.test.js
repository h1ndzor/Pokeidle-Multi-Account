// Backup das configurações no processo principal, sem Electron: disco falso, relógio, token e registro controlados.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createBackupSession, backupFileName } = require('../src/backup-session');
const { parseBackup } = require('../src/backup');
const { allowed, BACKUP_COMMANDS } = require('../src/command-guard');

const DIR = '/home/pessoa/Documentos';
const FILE = path.join(DIR, 'preferences.json');
const BEFORE = path.join(DIR, 'preferences.antes-do-backup.json');
const NAME = 'pokeidle-multi-backup-2026-12-11.json';
const TARGET = path.join(DIR, NAME);
const CIPHER = 'enc:QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo=';
const NOW = Date.parse('2026-12-11T12:00:00Z');
const NO_PREVIEW = 'Faça a prévia do backup de novo antes de aplicar: ela vale por 2 minutos e serve uma vez só.';
const BIG = 'O arquivo é grande demais para ser um backup (o máximo é 256 KB).';
const UNREADABLE = 'O arquivo do backup não pôde ser lido.';
const UNREADABLE_PREFERENCES = 'As preferências atuais do app não puderam ser lidas do disco. Nada foi alterado.';
const UNWRITABLE = 'Não foi possível gravar o arquivo do backup (código EACCES). Escolha outra pasta.';
const NOT_APPLIED = 'O backup não pôde ser aplicado (código EACCES). As preferências ficaram como estavam.';
// O que o arquivo de backup traz: duas chaves da lista, com os tipos e valores que o app aceita.
const IMPORTED = { names: ['Novo 1', 'Novo 2', 'Novo 3', 'Novo 4'], economy: true };

// Preferências atuais no disco, com um pouco de tudo: o que o backup pode mudar e o que ele nunca toca.
const current = () => JSON.stringify({ names: ['Principal', 'Farm', 'Conta 3', 'Conta 4'], url: 'https://pokeidle.io', alerts: true, economy: false,
  votedAt: [1, 0, 0, 0], remote: { channel: 'telegram', secret: CIPHER } }, null, 2);
const onDisk = () => JSON.parse(current());
// Texto de um arquivo de backup; extra troca os campos do envelope.
const backupText = (preferencias, extra = {}) => JSON.stringify({ app: 'pokeidle-multi', formato: 1, versao: '1.0.0-beta.4', criadoEm: '2026-12-10T12:00:00.000Z', preferencias, ...extra }, null, 2);

// Disco em memória: arquivos por caminho, a ordem das chamadas (operação e nome do arquivo) e falhas programadas.
function fakeDisk(files = {}) {
  const store = new Map(Object.entries(files)), calls = [], deny = new Set(), modes = new Map(), writes = [], handles = new Map();
  let nextFd = 1;
  const nameOf = target => (typeof target === 'number' ? handles.get(target) : target);
  const check = (op, target) => {
    const base = path.basename(String(target));
    const alvo = base.replace(/\.\d+\.[0-9a-f]{12}\.tmp$/, '');
    calls.push(op + ' ' + base);
    if (deny.has(op) || deny.has(op + ' ' + base) || deny.has(op + ' ' + alvo)) throw Object.assign(new Error(op + ': Permission denied ' + target), { code: 'EACCES' });
  };
  return {
    store, calls, deny, modes, writes,
    mkdirSync: () => {},
    existsSync: target => { check('exists', target); return store.has(target); },
    statSync: target => { check('stat', target); if (!store.has(target)) throw Object.assign(new Error('ENOENT ' + target), { code: 'ENOENT' }); return { size: Buffer.byteLength(store.get(target)) }; },
    // Fiel ao fs real: arquivo ausente lança ENOENT (a leitura direta da abertura decide por esse código).
    readFileSync: target => { check('read', target); if (!store.has(target)) throw Object.assign(new Error('ENOENT ' + target), { code: 'ENOENT' }); return store.get(target); },
    openSync: (target, flags, mode) => {
      // writeAtomic usa .tmp-<hex> (registra 'open'); restricted-write usa .<pid>.<hex>.tmp (registra 'write').
      const exclusive = /\.tmp-[0-9a-f]+$/.test(path.basename(String(target)));
      check(exclusive ? 'open' : 'write', target);
      if (flags === 'wx' && store.has(target)) throw Object.assign(new Error('EEXIST ' + target), { code: 'EEXIST' });
      const fd = nextFd++;
      handles.set(fd, target);
      store.set(target, ''); modes.set(target, mode ?? null);
      writes.push({ target, flag: flags, mode });
      return fd;
    },
    closeSync: fd => { handles.delete(fd); },
    writeFileSync: (target, data, options = {}) => {
      if (typeof target === 'number') {
        const file = nameOf(target);
        // Escrita pelo descritor aberto (o save e o writeAtomic gravam pelo fd, não reabrem pelo nome).
        if (/\.tmp-[0-9a-f]+$/.test(path.basename(String(file)))) check('write', file);
        store.set(file, store.get(file) + String(data));
        return;
      }
      check('write', target);
      if (options.flag === 'wx' && store.has(target)) throw Object.assign(new Error('EEXIST ' + target), { code: 'EEXIST' });
      store.set(target, String(data)); modes.set(target, options.mode ?? null);
      writes.push({ target, flag: options.flag, mode: options.mode });
    },
    copyFileSync: (from, to) => { check('copy', to); store.set(to, store.get(from)); },
    chmodSync: (target, mode) => { modes.set(target, mode); },
    renameSync: (from, to) => { check('rename', to); store.set(to, store.get(from)); store.delete(from); },
    rmSync: target => { check('rm', target); store.delete(target); }
  };
}

// Nome do temporário novo é único (pid + sufixo aleatório); para comparar chamadas, mostra o nome antigo.
const semSufixo = calls => calls.map(call => call.replace(/\.\d+\.[0-9a-f]{12}\.tmp$/, '.tmp'));

// Sessão sobre o disco falso, com relógio e token controlados e o registro capturado em linhas.
function setup(files = { [FILE]: current() }) {
  const disk = fakeDisk(files), lines = [], clock = { time: NOW };
  let tokens = 0;
  const session = createBackupSession({ file: FILE, fs: disk, version: '1.0.0-beta.4', now: () => clock.time, token: () => 'token-' + ++tokens,
    log: { info: text => lines.push('info: ' + text), error: text => lines.push('erro: ' + text) } });
  return { session, disk, lines, clock };
}
// A função lança um erro com exatamente esta mensagem (é o que a tela recebe).
const says = (fn, message) => assert.throws(fn, error => error instanceof Error && error.message === message);

test('backupFileName sugere pokeidle-multi-backup com a data de hoje do computador; relógio quebrado não derruba o diálogo', () => {
  assert.equal(backupFileName(new Date(2026, 11, 11, 0, 5).getTime()), NAME);
  assert.equal(backupFileName(new Date(2026, 0, 3, 23, 59).getTime()), 'pokeidle-multi-backup-2026-01-03.json');
  assert.equal(backupFileName(NaN), 'pokeidle-multi-backup.json');
  assert.match(backupFileName(), /^pokeidle-multi-backup-\d{4}-\d{2}-\d{2}\.json$/);
});

test('exportTo grava as preferências do DISCO num arquivo à parte, com escrita atômica, sem mexer nas preferências do app', () => {
  const { session, disk, lines } = setup();
  assert.deepEqual(session.exportTo(TARGET), { descartadas: 0 });
  const back = parseBackup(disk.store.get(TARGET)), envelope = JSON.parse(disk.store.get(TARGET));
  assert.deepEqual([back.ok, envelope.app, envelope.formato, envelope.versao, envelope.criadoEm, back.descartadas, back.preferencias],
    [true, 'pokeidle-multi', 1, '1.0.0-beta.4', '2026-12-11T12:00:00.000Z', 0,
    { names: ['Principal', 'Farm', 'Conta 3', 'Conta 4'], url: 'https://pokeidle.io', alerts: true, economy: false }]);
  assert.ok(!disk.store.get(TARGET).includes(CIPHER) && !disk.store.get(TARGET).includes('votedAt'), 'segredo e data de voto não saem');
  assert.deepEqual(semSufixo(disk.calls), ['exists preferences.json', 'read preferences.json', 'write ' + NAME + '.tmp', 'rename ' + NAME], 'temporário ao lado e troca no fim');
  assert.deepEqual([...disk.store.keys()].sort(), [FILE, TARGET].sort(), 'não sobra temporário nem outro arquivo');
  assert.equal(disk.store.get(FILE), current(), 'as preferências do app ficam como estavam');
  assert.deepEqual(lines, ['info: Backup exportado para ' + NAME + ': 4 preferências.']);
});

test('exportTo avisa no registro os valores que ficaram fora; o nome suspeito não aparece na linha', () => {
  const { session, lines } = setup({ [FILE]: JSON.stringify({ names: ['Conta 1', 'meu.token=abc123', 'Conta 3', 'Conta 4'], alerts: false }) });
  assert.deepEqual(session.exportTo(TARGET), { descartadas: 1 });
  assert.deepEqual(lines, ['info: Backup exportado para ' + NAME + ': 2 preferências. Descartados por parecerem senha ou token: 1.']);
});

test('exportTo sem preferences.json exporta preferências vazias e não cria o arquivo do app', () => {
  const { session, disk } = setup({});
  assert.deepEqual([session.exportTo(TARGET), parseBackup(disk.store.get(TARGET)).preferencias], [{ descartadas: 0 }, {}]);
  assert.ok(!disk.store.has(FILE));
});

test('exportTo com preferences.json ilegível ou travado é erro, e nada é gravado', () => {
  const broken = setup({ [FILE]: '{quebrado' });
  says(() => broken.session.exportTo(TARGET), UNREADABLE_PREFERENCES);
  const locked = setup();
  locked.disk.deny.add('read');
  says(() => locked.session.exportTo(TARGET), 'As preferências atuais do app não puderam ser lidas do disco (código EACCES). Nada foi alterado.');
  for (const { disk, lines } of [broken, locked]) {
    assert.deepEqual([...disk.store.keys()], [FILE], 'nada é gravado');
    assert.match(lines[0], /^erro: Falha ao exportar o backup \(pokeidle-multi-backup-2026-12-11\.json\): As preferências atuais do app não puderam ser lidas do disco/);
    assert.ok(!lines[0].includes(DIR) && !lines[0].includes('quebrado'), 'sem caminho e sem conteúdo');
  }
});

test('exportTo que falha ao gravar deixa o destino como estava, limpa o temporário e não repete o caminho', () => {
  for (const denied of ['write', 'rename']) {
    const { session, disk, lines } = setup({ [FILE]: current(), [TARGET]: 'backup antigo' });
    disk.deny.add(denied);
    says(() => session.exportTo(TARGET), UNWRITABLE);
    assert.equal(disk.store.get(TARGET), 'backup antigo', denied);
    assert.deepEqual([...disk.store.keys()].sort(), [FILE, TARGET].sort(), 'o temporário novo some');
    assert.deepEqual(lines, ['erro: Falha ao exportar o backup (' + NAME + '): ' + UNWRITABLE]);
    assert.ok(!lines[0].includes(DIR) && !lines[0].includes('Permission denied'), 'o registro leva só o código do erro');
  }
});

test('exportTo recusa por cima das preferências do app e da cópia de segurança delas, seja como for a maiúscula', () => {
  for (const target of [FILE, BEFORE, FILE.toUpperCase(), BEFORE.toLowerCase()]) {
    const { session, disk, lines } = setup({ [FILE]: current(), [BEFORE]: 'cópia antiga' });
    says(() => session.exportTo(target), 'Escolha outro nome: este arquivo é o das preferências do app.');
    assert.deepEqual(disk.calls, [], 'nem toca o disco');
    assert.equal(disk.store.get(FILE), current()); assert.equal(disk.store.get(BEFORE), 'cópia antiga');
    assert.equal(lines.length, 1); assert.match(lines[0], /^info: Exportação recusada: .* é arquivo do próprio app$/);
  }
});

test('previewFrom confere o tamanho antes de ler tudo: arquivo grande nem é lido', () => {
  const { session, disk, lines } = setup({ [TARGET]: backupText({ names: ['x'.repeat(300 * 1024), '', '', ''] }) });
  assert.deepEqual(session.previewFrom(TARGET), { ok: false, quantas: 0, descartadas: 0, erro: BIG });
  assert.deepEqual(disk.calls, ['stat ' + NAME]);
  assert.deepEqual(lines, ['erro: Backup recusado (' + NAME + '): ' + BIG]);
});

test('previewFrom devolve só contagens e mensagem; o que passou fica na memória, nunca no disco nem na resposta', () => {
  const other = path.join(DIR, 'outro.json');
  const { session, disk, lines } = setup({ [TARGET]: backupText(IMPORTED), [other]: JSON.stringify({ nome: 'segredo-que-nao-pode-aparecer' }) });
  const snapshot = [...disk.store.entries()];
  const out = session.previewFrom(TARGET);
  assert.deepEqual(out, { ok: true, quantas: 2, descartadas: 0, erro: '' });
  assert.ok(!JSON.stringify(out).includes('Novo 1') && !JSON.stringify(out).includes('a1b2c3d4'));
  assert.deepEqual([...disk.store.entries()], snapshot, 'nada é gravado');
  assert.deepEqual(disk.calls, ['stat ' + NAME, 'read ' + NAME]);
  assert.deepEqual(session.previewFrom(other), { ok: false, quantas: 0, descartadas: 0, erro: 'Este arquivo não é um backup do PokeIdle Multi.' });
  assert.deepEqual(session.previewFrom(path.join(DIR, 'nao-existe.json')), { ok: false, quantas: 0, descartadas: 0, erro: UNREADABLE });
  assert.deepEqual(lines, ['info: Prévia do backup ' + NAME + ': 2 preferências.',
    'erro: Backup recusado (outro.json): Este arquivo não é um backup do PokeIdle Multi.', 'erro: Backup recusado (nao-existe.json): ' + UNREADABLE]);
  // A prévia recusada deixa nenhuma: aplicar depois dela não usa o arquivo válido de antes.
  says(() => session.apply(), NO_PREVIEW);
});

test('apply exige prévia: sem prévia, vencida (2 minutos) ou já usada, ele recusa sem tocar o disco', () => {
  const none = setup();
  says(() => none.session.apply(), NO_PREVIEW);
  assert.deepEqual([none.disk.calls, none.lines], [[], ['erro: Backup não aplicado: não há prévia válida (não feita, vencida ou já usada).']]);
  for (const wait of [2 * 60 * 1000, 2 * 60 * 1000 + 1, 60 * 60 * 1000]) {
    const { session, disk, clock } = setup({ [TARGET]: backupText(IMPORTED) });
    session.previewFrom(TARGET); disk.calls.length = 0;
    clock.time += wait;
    says(() => session.apply(), NO_PREVIEW);
    assert.deepEqual(disk.calls, [], 'vencida: o disco nem é tocado');
  }
  const almost = setup({ [TARGET]: backupText(IMPORTED) });
  almost.session.previewFrom(TARGET); almost.clock.time += 2 * 60 * 1000 - 1;
  assert.deepEqual(almost.session.apply(), { ok: true, reiniciar: true }, 'um milésimo antes do prazo ainda vale');
  const twice = setup({ [TARGET]: backupText(IMPORTED) });
  twice.session.previewFrom(TARGET);
  assert.deepEqual(twice.session.apply(), { ok: true, reiniciar: true });
  const applied = twice.disk.store.get(FILE);
  twice.disk.calls.length = 0;
  says(() => twice.session.apply(), NO_PREVIEW);
  assert.deepEqual([twice.disk.calls, twice.disk.store.get(FILE)], [[], applied], 'a prévia serve uma vez só');
});

test('apply guarda a cópia de segurança por cima da anterior e só então grava o backup por cima das preferências, em escrita atômica', () => {
  const { session, disk, lines } = setup({ [FILE]: current(), [TARGET]: backupText(IMPORTED), [BEFORE]: 'cópia antiga' });
  const memory = { names: ['Principal', 'Farm', 'Conta 3', 'Conta 4'], economy: false, alerts: true, url: 'https://pokeidle.io' };
  session.previewFrom(TARGET); disk.calls.length = 0; lines.length = 0;
  assert.deepEqual(session.apply(memory), { ok: true, reiniciar: true });
  assert.equal(disk.store.get(BEFORE), current(), 'a cópia de segurança é o preferences.json de antes, por cima da antiga');
  assert.deepEqual(JSON.parse(disk.store.get(FILE)), { ...onDisk(), names: IMPORTED.names, economy: true }, 'chaves do backup por cima; segredo e votos como estavam');
  assert.deepEqual(semSufixo(disk.calls), ['exists preferences.json', 'read preferences.json', 'exists preferences.json', 'read preferences.json',
    'write preferences.antes-do-backup.json.tmp', 'rename preferences.antes-do-backup.json', 'write preferences.json.tmp', 'rename preferences.json'],
  'cópia primeiro, preferências depois, cada uma pelo temporário novo');
  assert.deepEqual([...disk.store.keys()].sort(), [FILE, BEFORE, TARGET].sort(), 'nenhum temporário fica');
  assert.deepEqual([session.applied, memory.names, memory.economy], [{ names: IMPORTED.names, economy: true }, ['Principal', 'Farm', 'Conta 3', 'Conta 4'], false], 'a memória do app não muda');
  assert.deepEqual(lines, ['info: Backup aplicado: 2 preferências por cima das atuais; cópia de segurança em preferences.antes-do-backup.json. Vale quando o app reiniciar.']);
});

test('apply sem preferences.json no disco grava só o que veio do backup e não tem cópia de segurança a fazer', () => {
  const { session, disk } = setup({ [TARGET]: backupText(IMPORTED) });
  session.previewFrom(TARGET); disk.calls.length = 0;
  assert.deepEqual(session.apply(), { ok: true, reiniciar: true });
  assert.deepEqual(JSON.parse(disk.store.get(FILE)), { names: IMPORTED.names, economy: true });
  assert.equal(disk.calls.includes('copy'), false);
  assert.deepEqual(semSufixo(disk.calls), ['exists preferences.json', 'exists preferences.json', 'write preferences.json.tmp', 'rename preferences.json']);
  assert.equal(disk.store.has(BEFORE), false);
});

test('apply que falha deixa as preferências como estavam, limpa os temporários e não gasta a prévia; o registro leva o código do erro', () => {
  const read = ['exists preferences.json', 'read preferences.json', 'exists preferences.json'];
  const cases = [
    // Falta na cópia de segurança: nada mais acontece e a cópia antiga fica.
    ['rename', 'guardar a cópia de segurança', 'cópia antiga', [...read, 'read preferences.json', 'write preferences.antes-do-backup.json.tmp', 'rename preferences.antes-do-backup.json', 'rm preferences.antes-do-backup.json.tmp']],
    // Falha ao gravar as preferências: a cópia de segurança já foi feita e fica; as preferências não mudam.
    ['write preferences.json', 'gravar as preferências', current(), [...read, 'read preferences.json', 'write preferences.antes-do-backup.json.tmp', 'rename preferences.antes-do-backup.json', 'write preferences.json.tmp']]
  ];
  for (const [denied, stage, copy, calls] of cases) {
    const { session, disk, lines } = setup({ [FILE]: current(), [TARGET]: backupText(IMPORTED), [BEFORE]: 'cópia antiga' });
    session.previewFrom(TARGET); disk.calls.length = 0; lines.length = 0;
    disk.deny.add(denied);
    says(() => session.apply(), NOT_APPLIED);
    assert.equal(disk.store.get(FILE), current(), denied);
    assert.equal(disk.store.get(BEFORE), copy);
    assert.deepEqual(semSufixo(disk.calls), calls);
    assert.deepEqual(lines, ['erro: Falha ao aplicar o backup, ao ' + stage + ': ' + NOT_APPLIED]);
    assert.ok(!lines[0].includes(DIR) && !lines[0].includes('Permission denied'));
    assert.equal(session.applied, null, 'sem backup aplicado');
    disk.deny.clear();
    assert.deepEqual(session.apply(), { ok: true, reiniciar: true }, 'a prévia continua valendo para tentar de novo');
    assert.deepEqual(JSON.parse(disk.store.get(FILE)), { ...onDisk(), names: IMPORTED.names, economy: true });
    assert.equal(disk.store.get(BEFORE), current());
  }
  const unreadable = setup({ [FILE]: '{quebrado', [TARGET]: backupText(IMPORTED) });
  unreadable.session.previewFrom(TARGET); unreadable.disk.calls.length = 0;
  says(() => unreadable.session.apply(), UNREADABLE_PREFERENCES);
  assert.equal(unreadable.disk.store.get(FILE), '{quebrado');
  assert.deepEqual(unreadable.disk.calls, ['exists preferences.json', 'read preferences.json'], 'não faz cópia nem grava');
});

test('dois backups aplicados sem reiniciar se somam: o segundo não desfaz o que o primeiro trouxe e ele não tem', () => {
  const second = path.join(DIR, 'b.json');
  const { session, disk } = setup({ [FILE]: current(), [TARGET]: backupText(IMPORTED), [second]: backupText({ alerts: false }) });
  session.previewFrom(TARGET); session.apply();
  session.previewFrom(second); session.apply();
  assert.deepEqual(JSON.parse(disk.store.get(FILE)), { ...onDisk(), names: IMPORTED.names, economy: true, alerts: false });
  assert.deepEqual(session.applied, { names: IMPORTED.names, economy: true, alerts: false });
  assert.equal(disk.store.get(BEFORE), JSON.stringify({ ...onDisk(), names: IMPORTED.names, economy: true }, null, 2), 'a cópia de segurança é de antes do último backup');
});

test('pin: depois de aplicar, gravar mantém o backup por cima da memória, menos o que nela mudou depois de aplicar', () => {
  const memory = { names: ['Principal', 'Farm', 'Conta 3', 'Conta 4'], economy: false, alerts: true, votedAt: [1, 0, 0, 0], remote: { secret: CIPHER }, torreAuto: { done: ['2026-12-10', '', '', ''] } };
  const { session } = setup({ [TARGET]: backupText({ names: IMPORTED.names, economy: true, torreAuto: { done: ['', '', '', ''] } }) });
  for (const value of [memory, null, undefined, 'lixo', 7]) assert.equal(session.pin(value), value, 'sem backup aplicado, devolve a própria memória');
  session.previewFrom(TARGET);
  assert.deepEqual(session.apply(memory), { ok: true, reiniciar: true });
  assert.deepEqual(session.pin(memory), { ...memory, names: IMPORTED.names, economy: true, torreAuto: { done: ['', '', '', ''] } }, 'chaves do backup por cima; o resto da memória como está');
  memory.alerts = false; memory.votedAt[0] = 99; memory.torreAuto.done[0] = '2026-12-11';
  assert.deepEqual(session.pin(memory), { ...memory, names: IMPORTED.names, economy: true }, 'o que mudou depois de aplicar fica com o valor novo');
  assert.deepEqual([memory.names, memory.economy], [['Principal', 'Farm', 'Conta 3', 'Conta 4'], false], 'pin não altera a memória');
  for (const value of [null, undefined, 'lixo', 7]) assert.equal(session.pin(value), value);
});

// O salvar comum do src/main.js rodando de verdade sobre o disco falso, com a sessão de backup real: é o que acontece a
// cada voto, posição da janela ou opção mudada depois de aplicar um backup, até o app reiniciar.
function saveWithMain(disk, config, backup) {
  const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
  const start = main.indexOf('function save() {');
  assert.ok(start > 0);
  const context = { profiles: require('../src/performance-profiles'), mobilePolicy: require('../src/mobile-policy'), crypto: require('node:crypto'), describe: require('../src/app-log').describe, fs: disk, path, configPath: FILE, config, backup,
    prefsGuard: { canSave: () => true }, prefsRefusalLogged: false,
    appLog: { error: (origin, text) => assert.fail('o salvar comum falhou: ' + text) } };
  vm.runInNewContext(main.slice(start, main.indexOf('// Pasta de Downloads', start)), context);
  context.save();
}

const TAREFA_LOCAL = { id: 'tarefa-local', text: 'Diária do dia', period: 'diaria', doneAt: 0 };
const TAREFA_BACKUP = { id: 'tarefa-2', text: 'Pegar o Passe', period: 'semanal', doneAt: 0 };

test('depois de importar nome filtrado, salvar comum por mudança alheia e recarregar mantém o nome local: Principal,B,C,D e só a tarefa do backup', () => {
  const memory = { ...onDisk(), objectives: { tasks: [TAREFA_LOCAL] } };
  const { session, disk } = setup({ [FILE]: current(), [TARGET]: backupText({ names: [null, 'B', 'C', 'D'], objectives: { tasks: [null, TAREFA_BACKUP] } }) });
  session.previewFrom(TARGET);
  session.apply(memory);
  // Um salvar comum sem relação com nomes (o voto registrado), pelo salvar real do src/main.js:
  memory.votedAt = [9, 0, 0, 0];
  saveWithMain(disk, memory, session);
  const saved = JSON.parse(disk.store.get(FILE));
  assert.deepEqual(saved.names, ['Principal', 'B', 'C', 'D'], 'o nome local que a importação preservou não pode voltar a ser null no arquivo');
  assert.deepEqual(saved.objectives.tasks, [TAREFA_BACKUP], 'só a tarefa do backup está no arquivo');
  assert.equal(saved.remote.secret, CIPHER, 'o que não é backup continua como estava');
  // O app reinicia e carrega as preferências do disco com o carregamento real:
  const loaded = loadMain(disk);
  assert.deepEqual(loaded.names, ['Principal', 'B', 'C', 'D'], 'nenhum nome pode virar o padrão ao recarregar');
  assert.deepEqual(loaded.objectives.tasks, [TAREFA_BACKUP]);
});

test('duas importações seguidas com salvar comum entre elas e mudança explícita de nomes: o disco guarda o que cada escrita resolveu e a pessoa vence o backup', () => {
  const second = path.join(DIR, 'b.json');
  const memory = { ...onDisk(), objectives: { tasks: [TAREFA_LOCAL] } };
  const { session, disk } = setup({ [FILE]: current(), [TARGET]: backupText({ names: [null, 'B', 'C', 'D'], objectives: { tasks: [null, TAREFA_BACKUP] } }),
    [second]: backupText({ names: [null, 'X', 'Y', null] }) });
  session.previewFrom(TARGET);
  session.apply(memory);
  memory.votedAt = [9, 0, 0, 0];
  saveWithMain(disk, memory, session);
  assert.deepEqual(JSON.parse(disk.store.get(FILE)).names, ['Principal', 'B', 'C', 'D'], 'a primeira importação sobrevive ao salvar comum');
  // Segunda importação sem reiniciar e, de novo, um salvar comum por mudança alheia (a opção de alertas):
  memory.alerts = false;
  session.previewFrom(second);
  session.apply(memory);
  saveWithMain(disk, memory, session);
  const saved = JSON.parse(disk.store.get(FILE));
  assert.deepEqual(saved.names, ['Principal', 'X', 'Y', 'D'], 'as posições null da segunda importação ficam com o nome que o disco já tinha');
  assert.equal(loadMain(disk).names.join(','), 'Principal,X,Y,D');
  // A pessoa renomeia de propósito depois de aplicar: o salvar comum grava os nomes novos, não os do backup.
  memory.names = ['Renomeada 1', 'X', 'Y', 'Renomeada 4'];
  saveWithMain(disk, memory, session);
  assert.deepEqual(JSON.parse(disk.store.get(FILE)).names, ['Renomeada 1', 'X', 'Y', 'Renomeada 4'], 'a mudança explícita não é desfeita pelo backup');
  assert.deepEqual(loadMain(disk).names, ['Renomeada 1', 'X', 'Y', 'Renomeada 4']);
});

test('nome escolhido entre duas importações: o segundo backup sem nomes não o desfaz no salvar seguinte nem no reinício', () => {
  const second = path.join(DIR, 'b.json');
  const memory = { ...onDisk(), objectives: { tasks: [TAREFA_LOCAL] } };
  const { session, disk } = setup({ [FILE]: current(), [TARGET]: backupText({ names: [null, 'B', 'C', 'D'], objectives: { tasks: [null, TAREFA_BACKUP] } }),
    [second]: backupText({ alerts: false }) });
  session.previewFrom(TARGET);
  session.apply(memory);
  memory.votedAt = [9, 0, 0, 0];
  saveWithMain(disk, memory, session);
  assert.deepEqual(JSON.parse(disk.store.get(FILE)).names, ['Principal', 'B', 'C', 'D'], 'a primeira importação sobrevive ao salvar comum');
  // A pessoa renomeia uma conta — o próprio app grava na hora (src/main.js, comando identity) — e depois importa um
  // segundo backup que não traz names (como pode vir de versões antigas):
  memory.names[0] = 'Renomeada';
  saveWithMain(disk, memory, session);
  assert.deepEqual(loadMain(disk).names, ['Renomeada', 'Farm', 'Conta 3', 'Conta 4'], 'a escolha da pessoa chegou ao disco');
  // Sem reiniciar: segunda importação sem nomes; o estado do pin tem de ser o que a escrita resolveu, não os nomes do
  // primeiro backup. Um salvar comum por mudança alheia (o voto) não pode repor os nomes antigos por cima da escolha:
  memory.votedAt = [11, 0, 0, 0];
  session.previewFrom(second);
  session.apply(memory);
  assert.deepEqual(session.applied.names, ['Renomeada', 'Farm', 'Conta 3', 'Conta 4'], 'o pin defende o que ficou no disco');
  saveWithMain(disk, memory, session);
  const saved = JSON.parse(disk.store.get(FILE));
  assert.deepEqual(saved.names, ['Renomeada', 'Farm', 'Conta 3', 'Conta 4'], 'o backup sem nomes não devolve os nomes do primeiro');
  assert.equal(saved.alerts, false, 'o que o segundo backup trouxe está no arquivo');
  assert.deepEqual(loadMain(disk).names, ['Renomeada', 'Farm', 'Conta 3', 'Conta 4'], 'a escolha sobrevive ao reinício');
});

// Amostra do fluxo normal de salvar (achado baixo da revisão): as fixtures legadas são saídas possíveis dos exportadores
// antigos (com null e autoHunt); esta amostra é o que o próprio app produz hoje ao exportar depois de um salvar comum —
// sem autoHunt (o salvar grava undefined) e com o notify completo do carregamento (liveEnded e estoque em false).
const NORMAL_LOCAL = { names: ['Principal', 'Farm', 'Conta 3', 'Conta 4'], votedAt: [1, 0, 0, 0],
  remote: { channel: 'telegram', secret: CIPHER, chat: '-1001234567890' },
  window: { bounds: { x: 10, y: 20, width: 1280, height: 800 } },
  seenVersion: '1.3.0-beta.1', setupDone: true,
  objectives: { tasks: [TAREFA_LOCAL] } };

function normalFlowBackup(disk) {
  const config = loadMain(disk);
  const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
  const start = main.indexOf('function save() {');
  const context = { profiles: require('../src/performance-profiles'), mobilePolicy: require('../src/mobile-policy'), crypto: require('node:crypto'), describe: require('../src/app-log').describe, fs: disk, path, configPath: FILE, config,
    prefsGuard: { canSave: () => true }, prefsRefusalLogged: false,
    backup: { pin: memory => memory }, appLog: { error: (origin, text) => assert.fail('o salvar comum falhou: ' + text) } };
  vm.runInNewContext(main.slice(start, main.indexOf('// Pasta de Downloads', start)), context);
  context.save();
  const { exportOf } = require('../src/backup');
  return JSON.stringify(exportOf(JSON.parse(disk.store.get(FILE)), { version: '1.3.0-beta.1', now: NOW }), null, 2) + '\n';
}

test('amostra do fluxo normal de salvar: a fixture congelada é exatamente o backup que o próprio app produz hoje e passa na prévia', () => {
  const text = fs.readFileSync(path.join(__dirname, 'fixtures', 'backup', 'normal-v1.3.0-beta.1.json'), 'utf8');
  assert.equal(normalFlowBackup(fakeDisk({ [FILE]: JSON.stringify(NORMAL_LOCAL, null, 2) })), text, 'a amostra congelada é a saída atual do fluxo normal');
  const back = parseBackup(text, { strict: true });
  assert.equal(back.ok, true, back.erro);
  const prefs = JSON.parse(text).preferencias;
  assert.equal(Object.hasOwn(prefs, 'autoHunt'), false, 'o salvar comum grava autoHunt como undefined: a chave não vai para o backup');
  assert.deepEqual([prefs.notify.liveEnded, prefs.notify.estoque], [false, false], 'notify completo do carregamento, diferente da fixture legada');
  assert.deepEqual(prefs.names, ['Principal', 'Farm', 'Conta 3', 'Conta 4'], 'fluxo normal não gera null de nome');
  assert.deepEqual(prefs.objectives.tasks, [TAREFA_LOCAL], 'as tarefas locais normais vão inteiras');
  // E o ciclo completo com a amostra: importar, salvar comum por mudança alheia e recarregar mantém o que veio.
  const memory = { ...onDisk() };
  const { session, disk } = setup({ [FILE]: current(), [TARGET]: text });
  session.previewFrom(TARGET);
  session.apply(memory);
  memory.votedAt = [3, 0, 0, 0];
  saveWithMain(disk, memory, session);
  const saved = JSON.parse(disk.store.get(FILE));
  assert.deepEqual([saved.names, saved.notify], [prefs.names, prefs.notify], 'o salvar comum mantém o que a importação trouxe');
  const loaded = loadMain(disk);
  assert.deepEqual([loaded.names, loaded.notify], [prefs.names, prefs.notify], 'nada vira padrão ao recarregar');
});

test('no processo principal, salvar passa pelo que a sessão do backup decidir: depois de aplicar, o backup fica por cima da memória', () => {
  const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
  const start = main.indexOf('function save() {'), end = main.indexOf('// Pasta de Downloads', start);
  assert.ok(start > 0 && end > start);
  const file = '/dados/pokeidle/preferences.json', disk = fakeDisk();
  const config = { names: ['Na memória', 'B', 'C', 'D'], economy: false, remote: { secret: CIPHER }, window: null };
  const context = { profiles: require('../src/performance-profiles'), fs: disk, path, configPath: file, config, crypto: require('node:crypto'), appLog: { error: () => assert.fail('sem falha para registrar') }, backup: { pin: memory => memory },
    // Guarda liberada: neste teste a leitura da abertura foi boa; a recusa é da abertura com arquivo ruim.
    prefsGuard: { canSave: () => true }, prefsRefusalLogged: false, describe: () => 'x' };
  vm.runInNewContext(main.slice(start, end), context);
  const saved = () => JSON.parse(disk.store.get(file));
  context.save();
  assert.deepEqual(saved(), config, 'sem backup aplicado, grava a memória como sempre');
  const imported = { names: IMPORTED.names, economy: true };
  context.backup.pin = memory => ({ ...memory, ...imported });
  config.window = { bounds: { x: 1 } }; // Mudou na memória depois de aplicar.
  context.save();
  assert.deepEqual(saved(), { ...config, ...imported });
  assert.deepEqual([config.names, config.economy], [['Na memória', 'B', 'C', 'D'], false], 'a memória do app não muda');
  const semHex = call => call.replace(/\.tmp-[0-9a-f]+/, '.tmp-<exclusivo>');
  assert.deepEqual(disk.calls.map(semHex), ['open preferences.json.tmp-<exclusivo>', 'write preferences.json.tmp-<exclusivo>', 'rename preferences.json', 'open preferences.json.tmp-<exclusivo>', 'write preferences.json.tmp-<exclusivo>', 'rename preferences.json'], 'temporário novo e exclusivo a cada gravação, troca no fim');
  assert.notEqual(disk.calls[0], disk.calls[3], 'o nome do temporário não se repete (wx recusa caminho ocupado)');
});

test('no processo principal, os comandos do backup chegam só pela interface principal, sem valor e depois da conferência de origem', () => {
  const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
  const start = main.indexOf('if (BACKUP_COMMANDS.includes(command)) {');
  assert.ok(start > 0);
  assert.ok(main.indexOf("throw new Error('Origem inválida')") < start, 'a origem é conferida antes');
  const block = main.slice(start, main.indexOf('\n      }\n', start));
  assert.match(block, /if \(!allowed\('ui', command, value\)\) throw new Error\('Comando inválido'\);\s+if \(command === 'backup-export'\)/, 'valida antes de executar');
  assert.equal((block.match(/\bvalue\b/g) || []).length, 1, 'o valor do comando só serve para a conferência: nunca vira caminho nem conteúdo');
  assert.match(block, /dialog\.showSaveDialog\(win, \{[^\n]*defaultPath: path\.join\(downloadsFolder\(\), backupFileName\(\)\),\s+filters: \[\{ name: '[^']+', extensions: \['json'\] \}\] \}\)/);
  assert.match(block, /return 'cancelado'; \}\s+backup\.exportTo\(choice\.filePath\);\s+return choice\.filePath;/);
  assert.match(block, /dialog\.showOpenDialog\(win, \{[^\n]*properties: \['openFile'\],\s+filters: \[\{ name: '[^']+', extensions: \['json'\] \}\] \}\)/);
  assert.match(block, /erro: 'cancelado' \}; \}\s+return backup\.previewFrom\(choice\.filePaths\[0\]\);/);
  assert.match(block, /if \(command === 'backup-apply'\) \{\s+mobile\.stop\(\);\s+publish\(\);\s+return backup\.apply\(config\);\s+\}\s+await restartForBackup\(\);\s+return null;/);
  assert.match(main, /await Promise\.allSettled\(flushes\);\s+app\.relaunch\(\);\s+app\.exit\(0\);/, 'reinicia sem passar pelo fechamento comum');
  assert.ok(main.includes("createBackupSession({ file: configPath, fs, version: app.getVersion(), log: { info: text => appLog.info('backup', text), error: text => appLog.error('backup', text) } })"),
    'o registro do backup é o do app');
});

test('no processo principal, os comandos do backup: com valor nem abrem diálogo; cancelar não toca em nada; aplicar e reiniciar não recebem caminho', async () => {
  const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
  const start = main.indexOf('if (BACKUP_COMMANDS.includes(command)) {');
  const end = main.indexOf('\n      }\n', start) + '\n      }'.length; // Inclui a chave que fecha o bloco.
  const block = main.slice(start, end);
  const calls = [], lines = [], config = { names: ['Na memória', 'B', 'C', 'D'] };
  const answers = { save: { canceled: false, filePath: '/pessoa/Downloads/x.json' }, open: { canceled: false, filePaths: ['/pessoa/Downloads/y.json'] } };
  // O trecho do processo principal roda de verdade, com os diálogos e a sessão substituídos.
  const context = {
    mobile: { stop: () => calls.push(['stop']) }, publish() {},
    BACKUP_COMMANDS, allowed, ensureActive: () => {}, path, config, win: {}, downloadsFolder: () => '/pessoa/Downloads', backupFileName: () => NAME,
    restartForBackup: async () => { calls.push(['restart']); },
    dialog: {
      showSaveDialog: async (...args) => { calls.push(['dialog-save', ...args.slice(1)]); return answers.save; },
      showOpenDialog: async (...args) => { calls.push(['dialog-open', ...args.slice(1)]); return answers.open; }
    },
    appLog: { info: (origin, text) => lines.push([origin, text]) },
    backup: {
      exportTo: target => { calls.push(['export', target]); },
      previewFrom: source => { calls.push(['preview', source]); return { ok: true, quantas: 3, descartadas: 0, erro: '' }; },
      apply: memory => { calls.push(['apply', memory]); return { ok: true, reiniciar: true }; }
    }
  };
  vm.runInNewContext('async function run(command, value) {\n' + block + '\n}', context);
  // Com valor (um caminho, por exemplo), nenhum dos quatro chega a abrir diálogo ou a tocar no backup.
  for (const name of BACKUP_COMMANDS) await assert.rejects(context.run(name, '/etc/passwd'), /Comando inválido$/);
  assert.deepEqual(calls, []);
  assert.equal(await context.run('state'), undefined, 'outro comando segue o caminho de sempre');
  assert.deepEqual([await context.run('backup-export'), JSON.stringify(await context.run('backup-preview'))], ['/pessoa/Downloads/x.json', '{"ok":true,"quantas":3,"descartadas":0,"erro":""}']);
  const filter = [{ name: 'Backup do PokeIdle Multi', extensions: ['json'] }];
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [ // Por JSON: as opções do diálogo nascem dentro do trecho executado.
    ['dialog-save', { title: 'Salvar backup das configurações', defaultPath: path.join('/pessoa/Downloads', NAME), filters: filter }], ['export', '/pessoa/Downloads/x.json'],
    ['dialog-open', { title: 'Abrir backup das configurações', properties: ['openFile'], filters: filter }], ['preview', '/pessoa/Downloads/y.json']
  ]);
  calls.length = 0;
  assert.deepEqual([await context.run('backup-apply'), await context.run('backup-restart')], [{ ok: true, reiniciar: true }, null]);
  assert.deepEqual(calls, [['stop'], ['apply', config], ['restart']], 'aplicar recebe a memória do app para a conta do que mudou depois; reiniciar não recebe nada');
  // Cancelar nos diálogos não exporta nem confere nenhum arquivo.
  calls.length = 0;
  answers.save = { canceled: true, filePath: undefined }; answers.open = { canceled: true, filePaths: [] };
  assert.deepEqual([await context.run('backup-export'), JSON.stringify(await context.run('backup-preview'))], ['cancelado', '{"ok":false,"quantas":0,"descartadas":0,"erro":"cancelado"}']);
  assert.ok(calls.every(call => call[0] === 'dialog-save' || call[0] === 'dialog-open'), 'nenhuma exportação nem prévia');
  assert.deepEqual(lines.slice(-2), [['backup', 'Exportação cancelada'], ['backup', 'Prévia cancelada']]);
});

test('"Reiniciar agora" do backup manda os cookies das contas para o disco antes de relançar; pedido repetido não relança duas vezes', async () => {
  const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
  const start = main.indexOf('async function restartForBackup() {');
  assert.ok(start > 0);
  const calls = [], lines = [];
  const account = (who, mode) => ({
    view: { webContents: mode === 'destroyed' ? { get session() { throw new Error('Object has been destroyed'); } }
      : { session: { cookies: { flushStore: () => { calls.push('flush ' + who); return mode === 'fails' ? Promise.reject(new Error('disco')) : Promise.resolve(); } } } } }
  });
  const context = {
    mobile: { stop: () => calls.push('stop') },
    accounts: [{ view: null }, account(1), account(2, 'destroyed'), account(3, 'fails')], restartingForBackup: false,
    appLog: { info: (origin, text) => lines.push([origin, text]) },
    app: { relaunch: () => calls.push('relaunch'), exit: code => calls.push('exit ' + code) }
  };
  vm.runInNewContext(main.slice(start, main.indexOf('\n}\n', start) + 3), context);
  await Promise.all([context.restartForBackup(), context.restartForBackup()]);
  assert.deepEqual(calls, ['stop', 'flush 1', 'flush 3', 'relaunch', 'exit 0'], 'conta fechada e conta cuja gravação falha não impedem o reinício');
  assert.deepEqual(lines, [['backup', 'Reinício para valer o backup aplicado']]);
});

// O carregamento das preferências do src/main.js (valores padrão e leitura do preferences.json), rodado como está sobre o disco
// falso: é o que acontece quando o app reinicia. Devolve a configuração carregada.
function loadMain(disk, extra = {}) {
  const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
  const start = main.indexOf('let config = {'), tail = 'if (config.accountCount === 3) config.enabled[3] = false;';
  const end = main.indexOf(tail, start);
  assert.ok(start > 0 && end > start, 'o carregamento das preferências está onde se espera');
  // A cópia exclusiva da suspensão é declarada mais abaixo no main.js (hoisted no processo principal);
  // o recorte só traz o topo, então a função real entra aqui para o carregamento rodar como está.
  const copyStart = main.indexOf('function writeExclusive(target, data) {');
  const copyEnd = main.indexOf('\n}\n', copyStart) + 3;
  assert.ok(copyStart > start && copyEnd > copyStart, 'writeExclusive está onde se espera');
  const layout = require('../src/ui-layout'), torre = require('../src/torre-auto');
  // O JSON e o validador usam o mesmo Object.prototype, como no processo principal.
  const context = { JSON, structuredClone, mobilePolicy: require('../src/mobile-policy'), huntV2:require('../src/hunt-v2'), autoHunt: require('../src/auto-hunt'), setup: require('../src/setup'), shortcuts: require('../src/shortcuts'), channels: require('../src/update-channel'), alertRules: require('../src/alert-rules'), periods: require('../src/period-summary'), validPriority: require('../src/kick-priority').validPriority, schedule: require('../src/schedule'), profiles: require('../src/performance-profiles'), fs: disk, configPath: FILE, URL, appearanceOf: require('../src/appearance').appearanceOf, normalizeRail: layout.normalizeRail,
    // Guarda das preferências de verdade (preferences-guard.js) e o registro substituto: o carregamento roda como está.
    createPreferencesGuard: require('../src/preferences-guard').createPreferencesGuard, startRead: require('../src/preferences-guard').startRead,
    localStamp: require('../src/app-log').localStamp, describe: require('../src/app-log').describe, appLog: { error() {}, info() {}, warn() {} }, path,
    hiddenEconomy: require('../src/hidden-economy'),
    choicePrefs: require("../src/torre-escolha-pref").choicePrefs,
    seenVersionOf: require('../src/release-notes').seenVersionOf, // A versão já vista das novidades (release-notes.js).
    QUIET_DEFAULTS: require('../src/quiet-hours').DEFAULTS, // A janela do "Não incomodar" e o modo privacidade (quiet-hours.js).
    quietOf: require('../src/quiet-hours').quietOf, privacyOf: require('../src/quiet-hours').privacyOf,
    normalizeViewMode: layout.normalizeViewMode, normalizeConfig: require('../src/twitch-farm').normalizeConfig, normalizeLight: require('../src/light-mode').normalizeLight,
    normalizePinned: require('../src/light-mode').normalizePinned, sanitizeTasks: require('../src/objectives').sanitizeTasks, browserIds: require('../src/browser-links').browserIds,
    TORRE_TARGETS: torre.TARGETS, validHour: torre.validHour, ENTRY_HOUR: torre.ENTRY_HOUR, TORRE_REMIND_HOUR: torre.REMIND_HOUR,
    REMOTE_DEFAULT_TYPES: require('../src/remote-alerts').DEFAULT_TYPES, REMOTE_CHANNELS: require('../src/remote-alerts').CHANNELS, ...extra };
  vm.runInNewContext(main.slice(copyStart, copyEnd) + '\n' + main.slice(start, end + tail.length) + '\nglobalThis.loaded = config;', context); // \`let\` no topo do script não vira propriedade do contexto.
  return JSON.parse(JSON.stringify(context.loaded));
}

test('abertura: erro tardio no carregamento não aplica meia carga e suspende com o original preservado', () => {
  const prefs = { ...onDisk(), alerts: false, economy: true, names: ['Nova 1', 'Nova 2', 'Nova 3', 'Nova 4'] };
  const disk = fakeDisk({ [FILE]: JSON.stringify(prefs) });
  const lines = [];
  const profiles = { ...require('../src/performance-profiles'), active: () => { throw Error('falha tardia'); } };
  const loaded = loadMain(disk, { profiles, appLog: { error: (...a) => lines.push(a.join(' ')), info() {}, warn() {} } });
  assert.equal(loaded.alerts, true, 'campo lido antes do erro não fica meio carregado: volta ao padrão');
  assert.deepEqual(loaded.names, ['Conta 1', 'Conta 2', 'Conta 3', 'Conta 4']);
  assert.equal(loaded.economy, false);
  assert.ok(lines.some(line => line.includes('Uma chave das preferências não pôde ser aplicada') && line.includes('falha tardia')));
  assert.equal(disk.store.get(FILE), JSON.stringify(prefs), 'o original continua no lugar, intacto');
  assert.ok([...disk.store.keys()].some(name => name.includes('.quebrado-')), 'o original foi preservado na cópia');
});

test('carregamento real: opções de clique salvas como ligadas voltam desligadas', () => {
  const disk = fakeDisk({ [FILE]: JSON.stringify({
    kick: { enabled: true, dailyReward: true },
    twitch: { acceptedRisk: true, enabled: true, autoClaim: true, channel: 'abc' }
  }) });
  const loaded = loadMain(disk);
  assert.equal(loaded.kick.dailyReward, false, 'Daily Reward da Kick sempre desligado');
  assert.equal(loaded.twitch.autoClaim, false, 'baú da Twitch sempre desligado');
  assert.equal(loaded.kick.enabled, true);
  assert.equal(loaded.twitch.enabled, true);
});

test('ponta a ponta: o que o backup exporta e aplica passa pelo carregamento real das preferências (src/main.js) quando o app reinicia', () => {
  // Duas máquinas: a que exporta (A) e a que recebe o backup (B). Cada uma com os próprios segredos e dados.
  const A = { appearance: { palette: 'brasa', density: 'compact' }, rail: { collapsed: true }, names: ['Principal', 'Farm', 'Conta 3', 'Conta 4'], url: 'https://beta.pokeidle.io/',
    alerts: false, autoRecover: true, economy: true, keepAwake: true, enabled: [true, false, true, true], accountCount: 3, zoom: [1, 1.25, 1, 1], zoomFull: [1.5, 1, 1, 1],
    accountAlerts: { windows: [true, true, false, true], remote: [false, true, true, true] }, order: [2, 0, 1, 3],
    remote: { channel: 'discord', secret: CIPHER, chat: 'chat-da-maquina-A' }, kick: { enabled: true, token: 'a'.repeat(32) }, votedAt: [5, 0, 0, 0], window: { bounds: { x: 1 } } };
  const B = { appearance: { palette: 'gelo' }, names: ['Da máquina B', 'B2', 'B3', 'B4'], url: 'https://pokeidle.io', alerts: true, autoRecover: false, economy: false, keepAwake: false,
    enabled: [true, true, true, true], accountCount: 4, zoomFull: [1, 1, 1, 1], accountAlerts: { windows: [false, false, false, false], remote: [true, true, true, true] }, order: [0, 1, 2, 3],
    remote: { channel: 'telegram', secret: 'enc:' + 'Y'.repeat(24), chat: 'chat-da-maquina-B' }, kick: { enabled: false, token: 'b'.repeat(32) }, votedAt: [9, 0, 0, 0], window: null };
  const origin = setup({ [FILE]: JSON.stringify(A) });
  origin.session.exportTo(TARGET);
  const text = origin.disk.store.get(TARGET);
  assert.ok(!text.includes(CIPHER) && !text.includes('chat-da-maquina-A') && !text.includes('a'.repeat(32)), 'nada de A que é segredo ou da máquina vai no arquivo');
  // 1. Backup intacto: B reinicia com as opções de A e continua com os próprios segredos e dados.
  const { session, disk } = setup({ [FILE]: JSON.stringify(B), [TARGET]: text });
  assert.deepEqual(session.previewFrom(TARGET), { ok: true, quantas: 14, descartadas: 0, erro: '' }, '14 chaves da lista; segredos, votos e janela de A nem entram no arquivo');
  const memory = structuredClone(B);
  assert.deepEqual(session.apply(memory), { ok: true, reiniciar: true });
  assert.deepEqual(memory, B, 'nada é aplicado na memória: só o arquivo muda');
  const loaded = loadMain(disk);
  assert.deepEqual([loaded.appearance.palette, loaded.appearance.density, loaded.rail.collapsed, loaded.url, loaded.alerts, loaded.autoRecover, loaded.economy, loaded.keepAwake],
    ['brasa', 'compact', true, 'https://beta.pokeidle.io/', false, true, true, true]);
  assert.deepEqual([loaded.names, loaded.accountCount, loaded.enabled, loaded.zoom, loaded.zoomFull, loaded.accountAlerts, loaded.order],
    [A.names, 3, [true, false, true, false], A.zoom, A.zoomFull, A.accountAlerts, A.order], 'com 3 contas, a quarta fica desligada como o carregamento sempre fez');
  assert.deepEqual([loaded.remote.channel, loaded.remote.secret, loaded.remote.chat, loaded.kick.token, loaded.kick.enabled, loaded.votedAt, loaded.window],
    ['telegram', B.remote.secret, 'chat-da-maquina-B', B.kick.token, false, B.votedAt, null], 'segredos e dados de B continuam sendo de B');
  assert.ok(!JSON.stringify(loaded).includes(CIPHER) && !JSON.stringify(loaded).includes('a'.repeat(32)));
  // 2. Backup adulterado para apontar as contas para outro site: a prévia recusa o backup inteiro e B segue no jogo.
  const evil = setup({ [FILE]: JSON.stringify(B), [TARGET]: text.replace('https://beta.pokeidle.io/', 'https://pokeidle.io.evil.com/') });
  const refused = evil.session.previewFrom(TARGET);
  assert.deepEqual(refused, { ok: false, quantas: 0, descartadas: 0, erro: 'Backup recusado: a configuração "Endereço do jogo" está com um valor fora do limite permitido.' });
  assert.ok(!refused.erro.includes('evil.com'), 'a mensagem não repete o valor do arquivo');
  says(() => evil.session.apply(), NO_PREVIEW);
  assert.equal(evil.disk.store.get(FILE), JSON.stringify(B), 'as preferências de B ficam como estavam');
  assert.equal(loadMain(evil.disk).url, 'https://pokeidle.io');
});

test('Carregamento não aplica presets ao migrar e rejeita identificadores inválidos ou incompatíveis', () => {
  for (const [prefs, expected] of [[{},'Equilibrado'],[{performanceProfile:'Noite'},null],[{performanceProfile:'constructor'},null],[{economy:true},null]]) {
    const c=loadMain(setup({[FILE]:JSON.stringify(prefs)}).disk);
    assert.equal(c.performanceProfile,expected);
    assert.equal(c.economy,prefs.economy===true); assert.equal(c.keepAwake,false);
  }
});

test('o carregamento real das preferências (src/main.js) guarda a versão já vista só no formato de versão, e o backup com chave desconhecida é recusado', () => {
  const loaded = seenVersion => loadMain(fakeDisk({ [FILE]: JSON.stringify({ ...onDisk(), seenVersion }) })).seenVersion;
  assert.equal(loaded('1.0.0-beta.4'), '1.0.0-beta.4');
  for (const value of ['lixo', '1.0', 7, null, ['1.0.0-beta.4'], 'x'.repeat(49)]) assert.equal(loaded(value), '', String(value));
  assert.equal(loadMain(fakeDisk()).seenVersion, '', 'sem arquivo (primeira execução), fica sem versão vista');
  // Um backup que trouxesse a chave desconhecida é recusado inteiro: a versão já vista deste computador continua no arquivo.
  const { session, disk } = setup({ [FILE]: JSON.stringify({ ...onDisk(), seenVersion: '1.0.0-beta.4' }), [TARGET]: backupText({ names: IMPORTED.names, seenVersion: '9.9.9' }) });
  const refused = session.previewFrom(TARGET);
  assert.deepEqual(refused, { ok: false, quantas: 0, descartadas: 0, erro: 'Backup recusado: o arquivo traz uma configuração que esta versão do app não conhece.' });
  assert.ok(!refused.erro.includes('9.9.9'), 'a mensagem não repete o valor do arquivo');
  says(() => session.apply(onDisk()), NO_PREVIEW);
  assert.equal(disk.store.get(FILE), JSON.stringify({ ...onDisk(), seenVersion: '1.0.0-beta.4' }));
  assert.equal(loadMain(disk).seenVersion, '1.0.0-beta.4');
});

test('hiddenEconomy só liga com true no arquivo local e não muda o modo econômico existente', () => {
  for (const value of [undefined, false, true, 1, 'true', { enabled: true }]) {
    const loaded = loadMain(fakeDisk({ [FILE]: JSON.stringify({ hiddenEconomy: value, economy: false }) }));
    assert.equal(loaded.hiddenEconomy, value === true);
    assert.equal(loaded.economy, false);
  }
});

test('miniReport carrega só booleano verdadeiro e faz a volta pelo backup sem levar a posição', () => {
  for (const [value, expected] of [[true, true], [false, false], ['true', false], [1, false], [null, false], [{}, false], [undefined, false]]) {
    assert.equal(loadMain(fakeDisk({ [FILE]: JSON.stringify({ ...onDisk(), miniReport: value }) })).miniReport, expected, String(value));
  }
  const origin = setup({ [FILE]: JSON.stringify({ ...onDisk(), miniReport: true, reportBounds: { mini: true, x: 20, y: 30, width: 686, height: 28 } }) });
  origin.session.exportTo(TARGET);
  const back = parseBackup(origin.disk.store.get(TARGET));
  assert.equal(back.preferencias.miniReport, true);
  assert.equal(Object.hasOwn(back.preferencias, 'reportBounds'), false);
  const target = setup({ [FILE]: current(), [TARGET]: origin.disk.store.get(TARGET) });
  target.session.previewFrom(TARGET); target.session.apply();
  const loaded = loadMain(target.disk);
  assert.equal(loaded.miniReport, true);
  assert.equal(loaded.reportBounds, null);
});

const QUIET_OFF = { enabled: false, start: '23:00', end: '07:00' }, QUIET_ON = { enabled: true, start: '22:00', end: '06:00' };

test('o carregamento real das preferências (src/main.js) confere a janela do "Não incomodar": inválida ou vazia volta desligada, e o resto continua valendo', () => {
  assert.deepEqual(loadMain(fakeDisk()).quietHours, QUIET_OFF, 'primeira execução: desligada, com a noite padrão');
  const on = loadMain(fakeDisk({ [FILE]: JSON.stringify({ ...onDisk(), quietHours: QUIET_ON, privateAlerts: true }) }));
  assert.deepEqual([on.quietHours, on.privateAlerts, on.names, on.url], [QUIET_ON, true, ['Principal', 'Farm', 'Conta 3', 'Conta 4'], 'https://pokeidle.io']);
  const loaded = quietHours => loadMain(fakeDisk({ [FILE]: JSON.stringify({ ...onDisk(), quietHours, privateAlerts: 'sim' }) }));
  assert.deepEqual([loaded({ start: '21:30', end: '05:00' }).quietHours, loaded({ ...QUIET_ON, enabled: 1 }).quietHours],
    [{ enabled: false, start: '21:30', end: '05:00' }, { enabled: false, start: '22:00', end: '06:00' }], 'sem a marca de ligado, ou com outra coisa no lugar dela, fica desligada e guarda os horários');
  for (const quietHours of [undefined, null, '23:00', 7, [], ['23:00', '07:00'], { enabled: true }, { enabled: true, start: '24:00', end: '06:00' }, { enabled: true, start: '22:00', end: '6:00' },
    { enabled: true, start: '22:00', end: '22:00' }, { enabled: true, start: '22:00', end: '22:00:00' }]) {
    const result = loaded(quietHours);
    assert.deepEqual([result.quietHours, result.privateAlerts, result.alerts, result.economy, result.accountAlerts], [QUIET_OFF, false, true, false, { windows: [true, true, true, true], remote: [true, true, true, true] }],
      'a janela inválida volta desligada sem levar junto as outras preferências: ' + JSON.stringify(quietHours));
  }
});

test('a janela do "Não incomodar" e o modo privacidade vão no backup, voltam pelo carregamento real (src/main.js) e um backup adulterado não liga nada', () => {
  const origin = setup({ [FILE]: JSON.stringify({ ...onDisk(), quietHours: QUIET_ON, privateAlerts: true }) });
  origin.session.exportTo(TARGET);
  const text = origin.disk.store.get(TARGET);
  assert.deepEqual(parseBackup(text).preferencias, { names: ['Principal', 'Farm', 'Conta 3', 'Conta 4'], url: 'https://pokeidle.io', alerts: true, economy: false, quietHours: QUIET_ON, privateAlerts: true });
  const { session, disk } = setup({ [FILE]: current(), [TARGET]: text });
  assert.deepEqual(session.previewFrom(TARGET), { ok: true, quantas: 6, descartadas: 0, erro: '' });
  session.apply();
  const loaded = loadMain(disk);
  assert.deepEqual([loaded.quietHours, loaded.privateAlerts, loaded.remote.channel, loaded.remote.secret, loaded.remote.chat], [QUIET_ON, true, 'telegram', CIPHER, ''],
    'as duas opções vêm do backup; o canal e o segredo do celular continuam sendo os deste computador');
  for (const [bad, shown] of [['22:00', '99:00'], ['06:00', '06:00'], ['22:00', '2200']]) {
    const evil = setup({ [FILE]: current(), [TARGET]: text.replace('"start": "22:00"', '"start": "' + bad + '"').replace('"end": "06:00"', '"end": "' + shown + '"') });
    const refused = evil.session.previewFrom(TARGET);
    assert.equal(refused.ok, false, 'o arquivo adulterado é recusado na prévia: ' + bad + '–' + shown);
    assert.match(refused.erro, /Não incomodar/);
    assert.ok(!refused.erro.includes(bad) && !refused.erro.includes(shown), 'a mensagem não repete o valor do arquivo');
    says(() => evil.session.apply(), NO_PREVIEW);
    assert.equal(evil.disk.store.get(FILE), current(), 'nada é gravado');
    assert.deepEqual(loadMain(evil.disk).quietHours, QUIET_OFF, bad + '–' + shown);
  }
});

test('o salvar após importar mantém a prioridade por campo sem reverter alterações nem perder o token local', () => {
  const memory = {kick:{priorityEnabled:false,priority:[],enabled:true,token:'token-local'}};
  const incoming = {kick:{priorityEnabled:true,priority:['alfa','beta']}};
  const {session,disk} = setup({[FILE]:JSON.stringify(memory),[TARGET]:backupText(incoming)});
  session.previewFrom(TARGET); session.apply(memory);
  const expected = {...memory.kick,...incoming.kick};
  assert.deepEqual(JSON.parse(disk.store.get(FILE)).kick, expected);
  memory.kick.token = 'token-rotacionado';
  memory.kick.priority = ['gama'];
  assert.deepEqual(session.pin(memory).kick,{...expected,token:memory.kick.token,priority:['gama']});
});

test('main: carrega atalhos válidos e fica sem global com dados inválidos ou ausentes', () => {
  const { defaults } = require('../src/shortcuts');
  const load = shortcuts => loadMain(fakeDisk({ [FILE]: JSON.stringify({ shortcuts }) })).shortcuts;
  const pref = { ...defaults, enabled: true, global: 'Ctrl+Alt+Y' };
  assert.deepEqual(load(pref), pref);
  for (const invalid of [undefined, null, { ...pref, grid: pref.global }, { ...pref, enabled: 1 }])
    assert.deepEqual(load(invalid), defaults);
});

test('main: assistente só inicia automaticamente sem arquivo ou com marca false', () => {
  assert.equal(loadMain(fakeDisk({})).setupDone, false);
  for (const setupDone of [undefined, true, false, 'false', 0]) {
    const config = loadMain(fakeDisk({[FILE]:JSON.stringify({setupDone})}));
    assert.equal(config.setupDone, setupDone !== false);
  }
});

test('auto-hunt desligado por padrão e em listas inválidas; backup nunca ativa execução', () => {
  const off = Array(4).fill(false), autoHunt = [true, false, true, false];
  assert.deepEqual(loadMain(fakeDisk({})).autoHunt, off);
  for (const invalid of [undefined, null, true, [true], [...autoHunt, false], {enabled:autoHunt},
    [true, 'false', true, true], [1, false, false, true], [true, false, null, false], [true, {slug:'rota'}, true, false]]) {
    const prefs = { names: IMPORTED.names, autoHunt:invalid };
    const a = setup({[FILE]:JSON.stringify(prefs)});
    assert.deepEqual(loadMain(a.disk).autoHunt,off);
    a.session.exportTo(TARGET);
    for (const text of [a.disk.store.get(TARGET), backupText(prefs)])
      assert.deepEqual(parseBackup(text).preferencias, {names:IMPORTED.names});
  }
  const a = setup({[FILE]:JSON.stringify({autoHunt, lastHunt:'rota', autoHuntMemory:{xp:123}})});
  a.session.exportTo(TARGET);
  const text = a.disk.store.get(TARGET);
  assert.deepEqual(parseBackup(text).preferencias,{autoHunt:off});
  assert.deepEqual(parseBackup(backupText({autoHunt})).preferencias,{autoHunt:off});
  assert.deepEqual(loadMain(a.disk).autoHunt,off);
  const b = setup({[FILE]:current(), [TARGET]:text});
  b.session.previewFrom(TARGET);
  b.session.apply();
  assert.deepEqual(loadMain(b.disk).autoHunt,off);
});

test('hunt v2 é local; reinício restaura preferências e intervalo, mas não autorização',()=>{
  const huntV2=require('../src/hunt-v2').carregar();
  Object.assign(huntV2[0].pref,{modo:'trocar',sugerirHunt:true,carencia:1234});
  huntV2[0].intervalo.aceitas=[NOW];
  const a=setup({[FILE]:JSON.stringify({huntV2,names:IMPORTED.names})});
  const loaded=loadMain(a.disk);
  assert.equal(loaded.huntV2[0].pref.modo,'sugerir');
  assert.equal(loaded.huntV2[0].pref.carencia,1234);
  assert.deepEqual(loaded.huntV2[0].intervalo.aceitas,[NOW]);
  a.session.exportTo(TARGET);
  assert.ok(!a.disk.store.get(TARGET).includes('huntV2'));
  assert.deepEqual(parseBackup(backupText({huntV2,names:IMPORTED.names})).preferencias,{names:IMPORTED.names});
});

test('modo estrito só aceita true local e não via backup', () => {
  for (const estritoSites of [undefined, 'true', 1, false, true]) {
    assert.equal(loadMain(fakeDisk({[FILE]:JSON.stringify({estritoSites})})).estritoSites, estritoSites === true);
  }
  const { exportOf, mergeInto } = require('../src/backup');
  assert.deepEqual(exportOf({ estritoSites: true }).preferencias, {});
  assert.equal(mergeInto({ estritoSites: true }, { estritoSites: false }).estritoSites, true);
});

test('Celular: origem só nas preferências locais; nem exportação, nem restauração, nem cópia de segurança', () => {
  const origin = 'https://meu-pc.privado.ts.net';
  const mobileAccess = { origin, enabled: true };
  const { session, disk } = setup({ [FILE]: JSON.stringify({ ...onDisk(), mobileAccess }) });
  assert.deepEqual(loadMain(disk).mobileAccess, { origin, enabled: false });
  session.exportTo(TARGET);
  assert.doesNotMatch(disk.store.get(TARGET), /mobileAccess|privado/);
  disk.store.set(TARGET, backupText({ ...IMPORTED, mobileAccess: { origin: 'https://pc.outro.ts.net', enabled: true } }));
  const refused = session.previewFrom(TARGET);
  assert.deepEqual(refused, { ok: false, quantas: 0, descartadas: 0, erro: 'Backup recusado: o arquivo traz uma configuração que esta versão do app não conhece.' });
  assert.ok(!refused.erro.includes('outro.ts.net') && !refused.erro.includes('privado'), 'a mensagem não repete valores do arquivo');
  says(() => session.apply({}), NO_PREVIEW);
  assert.equal(disk.store.has(BEFORE), false, 'a cópia de segurança não é criada para um backup recusado');
  assert.equal(disk.store.get(FILE), JSON.stringify({ ...onDisk(), mobileAccess }));
  assert.deepEqual(loadMain(disk).mobileAccess, { origin, enabled: false });
});


test('preferências e cópia pré-backup ficam com modo restrito no disco (quando a plataforma suporta)', { skip: process.platform === 'win32' }, t => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'pokeidle-prefs-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const prefs = path.join(dir, 'preferences.json'), before = path.join(dir, 'preferences.antes-do-backup.json'), target = path.join(dir, 'backup.json');
  fs.writeFileSync(prefs, current());
  fs.chmodSync(prefs, 0o644); // Simula um arquivo antigo gravado sem restrição.
  fs.writeFileSync(target, backupText(IMPORTED));
  const session = createBackupSession({ file: prefs, fs, version: '1.0.0-beta.4' });
  session.previewFrom(target);
  session.apply();
  assert.equal(fs.statSync(prefs).mode & 0o777, 0o600, 'preferences.json restrito');
  assert.equal(fs.statSync(before).mode & 0o777, 0o600, 'cópia pré-backup restrita');
});

test('no processo principal, save() grava preferences.json com modo restrito (quando a plataforma suporta)', { skip: process.platform === 'win32' }, t => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'pokeidle-save-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
  const start = main.indexOf('function save() {');
  const file = path.join(dir, 'preferences.json');
  const config = { names: ['A', 'B', 'C', 'D'], remote: { secret: CIPHER }, window: null };
  const context = { profiles: require('../src/performance-profiles'), mobilePolicy: require('../src/mobile-policy'), crypto: require('node:crypto'), describe: require('../src/app-log').describe, fs, path, configPath: file, config,
    prefsGuard: { canSave: () => true }, prefsRefusalLogged: false,
    appLog: { error: () => assert.fail('sem falha para registrar') }, backup: { pin: memory => memory } };
  vm.runInNewContext(main.slice(start, main.indexOf('// Pasta de Downloads', start)), context);
  context.save();
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
});

test('temporário antigo 0644 não é reaproveitado: exportar e aplicar usam temporário novo e restrito, com e sem mobileAccess', { skip: process.platform === 'win32' }, t => {
  for (const comMobile of [false, true]) {
    const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'pokeidle-tmps-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const prefs = path.join(dir, 'preferences.json'), before = path.join(dir, 'preferences.antes-do-backup.json'), target = path.join(dir, 'backup.json');
    const saved = comMobile ? { ...onDisk(), mobileAccess: { origin: 'https://pc.exemplo.ts.net', enabled: true } } : onDisk();
    fs.writeFileSync(prefs, JSON.stringify(saved, null, 2)); fs.chmodSync(prefs, 0o644);
    fs.writeFileSync(prefs + '.tmp', 'temporário antigo', { mode: 0o644 }); fs.chmodSync(prefs + '.tmp', 0o644);
    fs.writeFileSync(before + '.tmp', 'cópia antiga', { mode: 0o644 }); fs.chmodSync(before + '.tmp', 0o644);
    fs.writeFileSync(target + '.tmp', 'exportação antiga', { mode: 0o644 }); fs.chmodSync(target + '.tmp', 0o644);
    const session = createBackupSession({ file: prefs, fs, version: '1.0.0-beta.4' });
    session.exportTo(target);
    assert.equal(fs.statSync(target).mode & 0o777, 0o600, 'exportação restrita (mobileAccess=' + comMobile + ')');
    fs.writeFileSync(target, backupText(IMPORTED));
    session.previewFrom(target);
    session.apply({});
    assert.equal(fs.statSync(prefs).mode & 0o777, 0o600, 'preferências restritas (mobileAccess=' + comMobile + ')');
    assert.equal(fs.statSync(before).mode & 0o777, 0o600, 'cópia restrita (mobileAccess=' + comMobile + ')');
    for (const old of [prefs + '.tmp', before + '.tmp', target + '.tmp']) {
      assert.equal(fs.readFileSync(old, 'utf8').includes('antig'), true, 'o temporário antigo não é tocado: ' + path.basename(old));
    }
  }
});

test('save() normal não reaproveita .tmp antigo 0644 e grava preferences.json restaurável com 0600', { skip: process.platform === 'win32' }, t => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'pokeidle-save-antigo-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
  const start = main.indexOf('function save() {');
  const file = path.join(dir, 'preferences.json');
  fs.writeFileSync(file, JSON.stringify({ names: ['Antiga', 'B', 'C', 'D'] }), { mode: 0o644 }); fs.chmodSync(file, 0o644);
  fs.writeFileSync(file + '.tmp', 'antigo', { mode: 0o644 }); fs.chmodSync(file + '.tmp', 0o644);
  const config = { names: ['A', 'B', 'C', 'D'], remote: { secret: CIPHER }, window: null };
  const context = { profiles: require('../src/performance-profiles'), mobilePolicy: require('../src/mobile-policy'), crypto: require('node:crypto'), describe: require('../src/app-log').describe, fs, path, configPath: file, config,
    prefsGuard: { canSave: () => true }, prefsRefusalLogged: false,
    appLog: { error: () => assert.fail('sem falha para registrar') }, backup: { pin: memory => memory } };
  vm.runInNewContext(main.slice(start, main.indexOf('// Pasta de Downloads', start)), context);
  context.save();
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).names, ['A', 'B', 'C', 'D']);
  assert.equal(fs.readFileSync(file + '.tmp', 'utf8'), 'antigo', 'o .tmp antigo continua onde estava');
});
