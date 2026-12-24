// Gera tests/fixtures/activity.json rodando o JS original. Entradas sinteticas.
const fs = require('node:fs');
const path = require('node:path');
const js = require('../../../../src/activity');
const agora = 1767000000000; // dentro de 2026-12-29 ~07:20 UTC
const itens = [
  { at: agora, text: 'a', type: 'shiny', account: 0 },
  { at: agora - 1000, text: 'b', type: 'kick', account: 1 },
  { at: agora - 2000, text: 'c', type: 'lives', account: null },
  { at: agora - 2000, text: 'c2', type: 'lives' },
  { at: agora - 3000, text: 'd', type: 'quedas', account: 2 },
  { at: agora - 4000, text: 'e', type: 'lenta', account: 3, silenced: true },
  { at: agora - 5000, text: 'f', type: 'memoria' },
  { at: agora - 6000, text: 'g', type: 'reminders' },
  { at: agora - 7000, text: 'h', type: 'p5', account: 1 },
  { at: agora - 8000, text: 'i', type: 'drop' },
  { at: agora - 9000, text: 'j', type: 'sniper', account: 2 },
  { at: agora - 10000, text: 'k', type: 'estoque' },
  { at: agora - 11000, text: 'l', type: 'liveEnded' },
  { at: agora - 86400000, text: 'ontem' },
  { at: agora - 3 * 86400000, text: 'tres dias' },
  { at: agora - 40 * 86400000, text: 'quarenta dias' },
  { at: agora, text: 42 }, { at: 'x', text: 'sem at' }, { at: NaN, text: 'nan' }, null, 7, 'x',
  { at: agora, text: 'sem tipo' }, { at: agora, text: 'tipo estranho', type: 'zzz' },
  { at: -86400000, text: '1969' }, { at: 0, text: 'epoca' }, { at: 1.5, text: 'meio ms' }
];
const mergeCases = [];
for (const a of [[], itens.slice(0, 3), itens.slice(3, 6)]) {
  for (const b of [[], itens.slice(6, 9), [{ at: agora, text: 'kick extra', type: 'kick' }]]) {
    mergeCases.push({ a, b, saida: js.merge(a, b) });
  }
}
const merge150 = [];
for (let i = 0; i < 160; i++) merge150.push({ at: agora - i, text: 'n' + i });
mergeCases.push({ a: merge150, b: [], saida: js.merge(merge150, []).length });
mergeCases.push({ a: merge150.slice(0, 100), b: merge150.slice(100), saida: js.merge(merge150.slice(0, 100), merge150.slice(100)).length });
const empate = [{ at: 5, text: 'primeiro' }, { at: 5, text: 'segundo' }, { at: 7, text: 'sete' }];
mergeCases.push({ a: empate, b: [], saida: js.merge(empate, []) });
const filterCases = ['todos', 'farming', 'jogo', 'contas', 'app', 'outro'].map(id => ({ id, saida: js.filterItems(itens.filter(Boolean), id) }));
const countsCases = [{ itens: itens.filter(Boolean), saida: js.counts(itens.filter(Boolean)) }, { itens: [], saida: js.counts([]) }];
const newCases = [{ itens: itens.filter(Boolean), last: agora - 4500, saida: js.newCount(itens.filter(Boolean), agora - 4500) }, { itens: itens.filter(Boolean), last: '__neginf__', saida: js.newCount(itens.filter(Boolean), -Infinity) }, { itens: itens.filter(Boolean), last: '__inf__', saida: js.newCount(itens.filter(Boolean), Infinity) }];
const zonas = ['UTC', 'America/Sao_Paulo'];
const groupCases = [];
// groupByDay lança RangeError no JS quando at não é tempo válido (NaN/'x'); não vai para a fixture.
const itensDia = itens.filter(Boolean).filter(i => Number.isFinite(i.at) && i.at >= -8.64e15 && i.at <= 8.64e15);
for (const zona of zonas) {
  const grupos = js.groupByDay(itensDia, { now: agora, timeZone: zona });
  groupCases.push({ zona, agora, saida: grupos });
}
groupCases.push({ zona: 'UTC', agora: 0, saida: js.groupByDay([{ at: 0, text: 'zero' }, { at: -1, text: 'antes' }], { now: 0, timeZone: 'UTC' }) });
groupCases.push({ zona: 'America/Sao_Paulo', agora: agora + 12 * 3600000, saida: js.groupByDay([{ at: agora + 12 * 3600000, text: 'tarde' }], { now: agora + 12 * 3600000, timeZone: 'America/Sao_Paulo' }) });
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures/activity.json'), JSON.stringify({ merge: mergeCases, filter: filterCases, counts: countsCases, newCount: newCases, groups: groupCases }) + '\n');
console.log(mergeCases.length + filterCases.length + countsCases.length + newCases.length + groupCases.length + ' casos');
