const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const h = require('../src/history');
const periods = require('../src/period-summary');
const row = (xp = 120, gold = 60, kills = 12, shinies = 1, ms = 3600000) => [xp, gold, kills, shinies, ms];
const state = days => ({ version: 2, days, daily: null, weekly: null });
const fixture = () => state({
  '2026-12-11': [row(3600, 1800, 100, 1), row(7200, 3600, 200, 2), row(null, null, 0, 0, 0), row(null, null, 0, 0, 0)],
  '2026-12-12': [row(1800, 900, 50, 0, 1800000), row(1800, 900, 50, 0, 1800000), row(null, null, 0, 0, 0), row(null, null, 0, 0, 0)]
});

test('migra o formato antigo sem perder dias, reservas ou contagens', () => {
  const old = { days: { '2026-12-01': [row(), row(), row(), row()] }, daily: '2026-11-30', weekly: null };
  const original = JSON.stringify(old), migrated = h.migrate(old);
  assert.equal(migrated.version, 2);
  assert.deepEqual(migrated.days, old.days);
  assert.equal(migrated.daily, '2026-11-30');
  assert.equal(JSON.stringify(old), original);
  assert.notEqual(migrated.days['2026-12-01'], old.days['2026-12-01']);
});

test('arquivo antigo é gravado como versão 2 na próxima descarga e sobrevive à reabertura', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'history-old-')), file = path.join(dir, 'period-stats.json');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const old = { days: { '2026-12-01': [row(), row(), row(), row()] }, daily: null, weekly: null };
  fs.writeFileSync(file, JSON.stringify(old));
  const store = periods.open(file, fs);
  assert.deepEqual(store.snapshot().days, old.days);
  store.flush();
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).version, 2);
  assert.deepEqual(periods.open(file, fs).snapshot().days, old.days);
});

test('histórico consome somente o acumulado da F3, sem segunda coleta nem nick no CSV privado', () => {
  const disk = { statSync() { throw Object.assign(new Error(), { code: 'ENOENT' }); }, writeFileSync() {}, renameSync() {} };
  const store = periods.open('stats', disk), at = +new Date(2026, 11, 11, 15);
  const read = (gold, ms) => store.sample(0, { inGame: true, nick: 'oculto',
    session: { ms, gold, xpTreinador: 2 * gold } }, true, at + ms, 7);
  read(10, 0); read(20, 20000); store.record(0, 2, at + 20000);
  const snapshot = store.snapshot(), options = { now: new Date(2026, 11, 12), accountCount: 1 };
  const day = h.build(snapshot, options).daily.at(-2);
  assert.deepEqual([day.total.xp, day.total.xpH, day.total.gold, day.total.goldH, day.total.kills, day.total.ms],
    [20, 3600, 10, 1800, 1, 20000]);
  const output = h.csv(snapshot, { ...options, privacy: true });
  assert.ok(output.includes('1,2026-12-11,2026-12-11,0,20,3600,10,1800,1,0,20000'));
  assert.doesNotMatch(output, /oculto/);
});

test('validação estrita recusa envelope, datas, linhas, números e chaves hostis', () => {
  const good = fixture();
  const cases = [null, [], {}, { ...good, extra: true }, { ...good, version: 1 }, { ...good, version: 3 },
    { ...good, daily: '2026-02-30' }, { ...good, days: [] }, { ...good, days: { '2026-02-30': good.days['2026-12-11'] } },
    { ...good, days: { '2026-12-11': good.days['2026-12-11'].slice(0, 3) } },
    { ...good, days: { '2026-12-11': [row(-1), row(), row(), row()] } },
    { ...good, days: { '2026-12-11': [row('120'), row(), row(), row()] } },
    { ...good, days: { '2026-12-11': [row(null, null, null), row(), row(), row()] } },
    JSON.parse('{"version":2,"days":{},"daily":null,"weekly":null,"__proto__":{"polluted":true}}')];
  for (const value of cases) assert.throws(() => h.migrate(value), /Histórico inválido/);
  assert.equal({}.polluted, undefined);
  for (const text of ['', '{quebrado', 'null', 'x'.repeat(h.MAX_FILE_BYTES + 1)]) assert.throws(() => h.parse(text));
});

test('arquivo hostil fica intocado e não fornece histórico', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'history-hostile-')), file = path.join(dir, 'period-stats.json');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(file, '{"version":2,"days":{"2026-12-12":"=cmd"},"daily":null,"weekly":null}');
  const before = fs.readFileSync(file, 'utf8'), store = periods.open(file, fs);
  store.record(0, 0, Date.now()); store.flush();
  assert.throws(() => store.snapshot(), /inválido/);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('retenção guarda os 90 dias mais novos e descarta somente o excedente', () => {
  let saved;
  const disk = { statSync() { throw Object.assign(new Error(), { code: 'ENOENT' }); },
    writeFileSync(_file, text) { saved = JSON.parse(text); }, renameSync() {} };
  const store = periods.open('stats', disk), start = new Date(2026, 0, 1, 12);
  for (let i = 0; i < 91; i++) store.record(0, 2, +h.move(start, i));
  store.flush();
  const keys = Object.keys(saved.days);
  assert.equal(keys.length, 90);
  assert.equal(keys.includes(h.day(start)), false);
  assert.equal(keys.includes(h.day(h.move(start, 1))), true);
  assert.equal(saved.days[h.day(h.move(start, 90))][0][2], 1);
});

test('janelas trazem 14 dias e 8 semanas domingo–sábado, com período atual parcial', () => {
  const view = h.build(fixture(), { now: new Date(2026, 11, 12, 15), accountCount: 2 });
  assert.equal(view.daily.length, 14); assert.equal(view.weekly.length, 8);
  assert.deepEqual([view.daily[0].start, view.daily.at(-1).start], ['2026-11-29', '2026-12-12']);
  assert.deepEqual([view.weekly[0].start, view.weekly.at(-1).start, view.weekly.at(-1).end], ['2026-10-18', '2026-12-06', '2026-12-12']);
  assert.equal(view.daily.at(-1).partial, true); assert.equal(view.weekly.at(-1).partial, true);
  assert.equal(view.weekly.at(-1).days, 7);
});

test('XP/h e Gold/h vêm do ganho dividido pelo tempo observado; zero e ausência não se confundem', () => {
  const view = h.build(fixture(), { now: new Date(2026, 11, 12), accountCount: 2 });
  const yesterday = view.daily.at(-2), today = view.daily.at(-1), empty = view.daily[0];
  assert.deepEqual([yesterday.accounts[0].xpH, yesterday.accounts[0].goldH], [3600, 1800]);
  assert.deepEqual([today.accounts[0].xp, today.accounts[0].xpH], [1800, 3600]);
  for (const key of h.METRICS) assert.equal(empty.accounts[0][key], null);
  assert.equal(empty.accounts[0].kills, null);
});

test('total exige a métrica em todas as contas incluídas e privacidade elimina linhas individuais', () => {
  const two = h.build(fixture(), { now: new Date(2026, 11, 12), accountCount: 2 });
  assert.equal(two.daily.at(-2).total.xp, 10800);
  const four = h.build(fixture(), { now: new Date(2026, 11, 12), accountCount: 4 });
  assert.equal(four.daily.at(-2).total.xp, null);
  assert.equal(four.daily.at(-2).total.kills, 300);
  const privateView = h.build(fixture(), { now: new Date(2026, 11, 12), accountCount: 2, privacy: true });
  assert.equal(privateView.privacy, true);
  assert.ok([...privateView.daily, ...privateView.weekly].every(period => period.accounts.length === 0));
  assert.equal(privateView.daily.at(-2).total.xp, 10800);
});

test('semana agrega os dias anteriores e ignora qualquer dia futuro do período corrente', () => {
  const input = fixture();
  input.days['2026-12-13'] = [row(999999), row(999999), row(), row()];
  const view = h.build(input, { now: new Date(2026, 11, 12), accountCount: 2 });
  assert.equal(view.weekly.at(-1).total.xp, 14400);
  assert.equal(view.weekly.at(-1).total.kills, 400);
});

test('dias civis e semanas não usam 24 horas fixas em mudanças de DST', t => {
  const old = process.env.TZ; process.env.TZ = 'America/New_York';
  t.after(() => { if (old === undefined) delete process.env.TZ; else process.env.TZ = old; });
  for (const [month, date, hours] of [[2, 8, 23], [10, 1, 25]]) {
    const start = new Date(2026, month, date), end = new Date(2026, month, date + 1);
    assert.equal((end - start) / 3600000, hours);
    const view = h.build(state({}), { now: end });
    assert.equal(view.daily.at(-1).start, h.day(end));
    assert.equal(view.weekly.at(-1).start, h.day(h.move(end, -end.getDay())));
  }
});

test('CSV contém somente números e datas ISO por conta e total, com vazio para indisponível', () => {
  const output = h.csv(fixture(), { now: new Date(2026, 11, 12), accountCount: 2 });
  const lines = output.replace(/^\uFEFF/, '').trim().split('\r\n');
  assert.equal(lines[0], 'dias,inicio,fim,conta,xp,xp_h,gold,gold_h,abates,shinies,tempo_ligado_ms');
  assert.equal(lines.length, 1 + (14 + 8) * 3);
  for (const line of lines.slice(1)) for (const cell of line.split(',')) assert.match(cell, /^(?:\d{4}-\d{2}-\d{2}|\d+(?:\.\d+)?)?$/);
  assert.ok(lines.includes('1,2026-12-11,2026-12-11,1,3600,3600,1800,1800,100,1,3600000'));
  assert.ok(lines.includes('1,2026-12-11,2026-12-11,0,10800,10800,5400,5400,300,3,7200000'));
  assert.ok(lines.some(line => line.startsWith('7,2026-12-06,2026-12-12,0,')));
  assert.doesNotMatch(output, /[=+@;"]|Conta |nick|nome/i);
});

test('todo campo CSV neutraliza fórmulas e escapa delimitadores sem alterar texto comum', () => {
  for (const [value, expected] of [['=1+1', "'=1+1"], ['+2', "'+2"], ['-3', "'-3"], ['@SUM(1)', "'@SUM(1)"],
    ['\t=1+1', "'\t=1+1"], ['\r+2', "\"'\r+2\""], [' -3', "' -3"], [' \t@SUM(1)', "' \t@SUM(1)"]])
    assert.equal(h.csvCell(value), expected);
  assert.equal(h.csvCell('texto'), 'texto');
  assert.equal(h.csvCell(null), '');
  assert.equal(h.csvCell('a,b'), '"a,b"');
  assert.equal(h.csvCell('a"b'), '"a""b"');
  assert.equal(h.csvCell('=1,2'), '"\'=1,2"');
  assert.equal(h.csvCell('linha\noutra'), '"linha\noutra"');
});

test('CSV em privacidade exporta somente totais agregados', () => {
  const output = h.csv(fixture(), { now: new Date(2026, 11, 12), accountCount: 2, privacy: true });
  const lines = output.trim().split('\r\n');
  assert.equal(lines.length, 1 + 22);
  assert.ok(lines.slice(1).every(line => line.split(',')[3] === '0'));
});

test('arquivo hostil não vira fórmula nem registro no CSV', () => {
  const input = fixture();
  input.names = ['=HYPERLINK("https://invalido")'];
  assert.throws(() => h.csv(input, { now: new Date(2026, 11, 12) }));
  delete input.names;
  const output = h.csv(input, { now: new Date(2026, 11, 12), accountCount: 2 });
  assert.doesNotMatch(output, /HYPERLINK|invalido/);
});

test('formatação de tela e nome do arquivo preservam indisponibilidade e data local', () => {
  assert.equal(h.metricText(null, 'xp'), 'indisponível');
  assert.equal(h.metricText(0, 'xpH'), '0/h');
  assert.equal(h.metricText(3660000, 'ms'), '1 h 01 min');
  assert.equal(h.fileName(new Date(2026, 11, 12)), 'pokeidle-historico-2026-12-12.csv');
  assert.match(h.periodText(h.build(fixture(), { now: new Date(2026, 11, 12) }).weekly.at(-1)), /parcial/);
});
