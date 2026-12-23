// Ida e volta com backups legítimos das versões 1.0 a 1.3 (fixtures congeladas no repositório).
// O exportador daquelas versões preservava a posição da lista com null quando o filtro barrava um texto:
// um nome de conta (virava null) e uma tarefa cujo texto parecia senha ou e-mail (a tarefa inteira virava null).
// Aqui se prova que esses arquivos continuam aceitos, sem deslocar contas, sem restaurar o texto filtrado e
// ignorando a tarefa omitida. Nenhum dado real: os arquivos são fictícios e não dependem do histórico do Git.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseBackup, validatePreferences, exportOf } = require('../src/backup');
const { createBackupSession } = require('../src/backup-session');

const DIR = '/home/pessoa/Fictício';
const FILE = path.join(DIR, 'preferences.json');
const TARGET = path.join(DIR, 'backup-legado.json');
const NOW = Date.parse('2026-12-22T12:00:00Z');
const TAGS = ['v1.0.0-beta.8', 'v1.0.0-beta.9', 'v1.1.0-beta.1', 'v1.2.0-beta.1', 'v1.2.0-beta.2', 'v1.3.0-beta.1'];
const fixture = tag => fs.readFileSync(path.join(__dirname, 'fixtures', 'backup', 'legacy-' + tag + '.json'), 'utf8');
const current = () => JSON.stringify({ names: ['Principal', 'Farm', 'Conta 3', 'Conta 4'], alerts: false, remote: { secret: 'enc:LOCAL' } });

function fakeDisk(files = {}) {
  const store = new Map(Object.entries(files));
  let nextFd = 1;
  const fdFiles = new Map();
  return {
    store,
    existsSync: target => store.has(target),
    statSync: target => { if (!store.has(target)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); return { size: Buffer.byteLength(store.get(target)) }; },
    readFileSync: target => store.get(target),
    openSync: (target, flags) => {
      if (flags === 'wx' && store.has(target)) throw Object.assign(new Error('EEXIST ' + target), { code: 'EEXIST' });
      const fd = nextFd++;
      fdFiles.set(fd, target);
      store.set(target, '');
      return fd;
    },
    closeSync: fd => { fdFiles.delete(fd); },
    writeFileSync: (target, data) => {
      if (typeof target === 'number') {
        const file = fdFiles.get(target);
        store.set(file, store.get(file) + String(data));
        return;
      }
      store.set(target, String(data));
    },
    copyFileSync: (from, to) => { store.set(to, store.get(from)); },
    renameSync: (from, to) => { store.set(to, store.get(from)); store.delete(from); },
    rmSync: target => { store.delete(target); }
  };
}

test('as seis fixtures das versões 1.0 a 1.3 passam na validação estrita com os null nas posições legadas', () => {
  for (const tag of TAGS) {
    const text = fixture(tag);
    const back = parseBackup(text, { strict: true });
    assert.equal(back.ok, true, tag + ': ' + back.erro);
    assert.equal(back.erro, '', tag);
    assert.equal(validatePreferences(JSON.parse(text).preferencias), '', tag);
    assert.deepEqual(back.preferencias.names, [null, 'B', 'C', 'D'], tag + ': a posição do nome filtrado fica reservada');
    assert.deepEqual(back.preferencias.objectives.tasks, [null, { id: 'tarefa-2', text: 'Pegar o Passe', period: 'semanal', doneAt: 0 }], tag);
    assert.ok(!text.includes('a@example.org'), 'o texto filtrado não está no arquivo');
  }
});

test('ida e volta: aceitar e aplicar uma fixture não desloca contas, não restaura o texto filtrado e ignora a tarefa omitida', () => {
  for (const tag of TAGS) {
    const disk = fakeDisk({ [FILE]: current(), [TARGET]: fixture(tag) });
    const session = createBackupSession({ file: FILE, fs: disk, version: '1.3.0-beta.1', now: () => NOW });
    const preview = session.previewFrom(TARGET);
    assert.equal(preview.ok, true, tag + ': ' + preview.erro);
    assert.deepEqual(session.apply({}), { ok: true, reiniciar: true }, tag);
    const written = JSON.parse(disk.store.get(FILE));
    assert.deepEqual(written.names, ['Principal', 'B', 'C', 'D'], tag + ': a conta 1 mantém o nome que já tinha e B, C e D não mudam de posição');
    assert.deepEqual(written.objectives.tasks, [{ id: 'tarefa-2', text: 'Pegar o Passe', period: 'semanal', doneAt: 0 }], tag + ': a tarefa omitida não volta');
    assert.ok(!JSON.stringify(written).includes('a@example.org'), tag + ': nenhum texto filtrado é restaurado');
    assert.equal(written.remote.secret, 'enc:LOCAL', tag + ': o que não é backup continua como estava');
    // Reexportar o que foi gravado continua sendo um backup aceito pela validação estrita.
    const again = exportOf(written, { version: '1.3.0-beta.1', now: NOW });
    assert.equal(parseBackup(JSON.stringify(again), { strict: true }).ok, true, tag + ': reexportação');
  }
});

test('sem preferências atuais, as posições null continuam no lugar e o próximo carregamento da 1.3 usa o nome padrão', () => {
  // A linha de carregamento da 1.3 (src/main.js): typeof v === 'string' && v.trim() ? ... : config.names[i].
  const tag = 'v1.3.0-beta.1';
  const disk = fakeDisk({ [TARGET]: fixture(tag) });
  const session = createBackupSession({ file: FILE, fs: disk, version: '1.3.0-beta.1', now: () => NOW });
  assert.equal(session.previewFrom(TARGET).ok, true);
  assert.deepEqual(session.apply({}), { ok: true, reiniciar: true });
  const written = JSON.parse(disk.store.get(FILE));
  assert.deepEqual(written.names, [null, 'B', 'C', 'D'], 'posições preservadas');
  const defaults = ['Conta 1', 'Conta 2', 'Conta 3', 'Conta 4'];
  const loaded = written.names.map((value, index) => typeof value === 'string' && value.trim() ? value.trim().slice(0, 24) : defaults[index]);
  assert.deepEqual(loaded, ['Conta 1', 'B', 'C', 'D'], 'a conta 1 fica com o nome padrão, sem deslocar as outras');
});

test('a saída efetiva do exportador com texto filtrado também passa na validação estrita', () => {
  const out = exportOf({
    names: ['a@example.org', 'B', 'C', 'D'],
    objectives: { tasks: [
      { id: 'tarefa-1', text: 'meu.token=abc123', period: 'diaria', doneAt: 0 },
      { id: 'tarefa-2', text: 'Pegar o Passe', period: 'diaria', doneAt: 0 }
    ] },
    alerts: true
  }, { version: '1.3.0-beta.1', now: NOW });
  assert.deepEqual(out.preferencias.names, [null, 'B', 'C', 'D']);
  assert.deepEqual(out.preferencias.objectives.tasks, [null, { id: 'tarefa-2', text: 'Pegar o Passe', period: 'diaria', doneAt: 0 }]);
  const back = parseBackup(JSON.stringify(out), { strict: true });
  assert.equal(back.ok, true, back.erro);
  assert.deepEqual(validatePreferences(out.preferencias), '');
});
