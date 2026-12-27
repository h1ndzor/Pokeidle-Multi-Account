// Passe de Batalha: só leitura do selo e lembrete. Quem pega é a pessoa.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const passeModule = require('../src/passe');
const { createPasse, QUERY, REMIND_HOUR } = passeModule;

function setup(replies, start = Date.parse('2026-12-05T13:00:00Z')) { // 10h em Brasília
  const asked = [], reminders = [];
  let now = start;
  const pages = replies.map((_, id) => ({ id, wc: { isDestroyed: () => false, executeJavaScript: async (code, gesture) => { asked.push([id, code, gesture]); if (replies[id] instanceof Error) throw replies[id]; return replies[id]; } } }));
  // auto, skip e claim são da versão antiga: passados de propósito, para provar que não ligam nada.
  const passe = createPasse({ pages: () => pages, changed() {}, remind: ids => reminders.push(ids), auto: () => true, skip: () => false, now: () => now });
  return { passe, asked, reminders, replies, at: iso => { now = Date.parse(iso); } };
}

test('a consulta lê o selo do botão sem clicar nem escrever', () => {
  const run = (classes, hidden) => {
    const button = { classList: { contains: name => classes.includes(name) }, click() { throw Error('clique'); } };
    const document = { querySelector: s => s === '#app' ? { classList: { contains: () => hidden } } : s.includes('data-modal') ? button : null };
    return vm.runInNewContext(QUERY, { document });
  };
  assert.deepEqual([run(['tem-premio'], false), run([], false), run(['tem-premio'], true)], ['pronto', 'nada', 'fora']);
});

test('com prêmio pronto, o app só consulta: nenhum outro código entra na página, nem com a opção antiga ligada', async () => {
  const x = setup(['pronto', 'nada', new Error('fechada'), 'lixo']);
  for (let i = 0; i < 5; i++) await x.passe.refreshAll();
  assert.ok(x.asked.length >= 20 && x.asked.every(([, code, gesture]) => code === QUERY && gesture === false), 'sempre a mesma leitura, sem gesto de usuário');
  assert.deepEqual([0, 1, 2, 3].map(x.passe.stateOf), ['pronto', 'nada', 'unknown', 'unknown']);
  for (const gone of ['claimAll', 'claimOne', 'summary']) assert.equal(gone in x.passe, false, gone);
  assert.deepEqual(Object.keys(passeModule).sort(), ['QUERY', 'REMIND_HOUR', 'createPasse']);
});

test('lembrete das 21h: uma vez por dia, só de quem não pegou e só depois de saber de todas', async () => {
  const x = setup(['pronto', 'nada']);
  await x.passe.refreshAll();
  assert.deepEqual(x.reminders, [], 'de dia não lembra');
  x.at('2026-12-06T00:05:00Z'); // 21h05 em Brasília
  assert.equal(REMIND_HOUR, 21);
  await x.passe.refreshAll(); await x.passe.refreshAll();
  assert.deepEqual(x.reminders, [[0]]);
  x.at('2026-12-07T00:05:00Z');
  await x.passe.refreshAll();
  assert.deepEqual(x.reminders, [[0], [0]]);
  const y = setup(['pronto', new Error('carregando')], Date.parse('2026-12-06T00:05:00Z'));
  await y.passe.refreshAll();
  assert.deepEqual(y.reminders, []);
});
