// Exercita a projeção, o histórico local e a montagem sem Electron.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { accountsOf, headline, appendSample, points, segments, createView } = require('../src/home-view');
const { railItems } = require('../src/chrome-ui');
const state = () => ({ accountCount: 2, order: [1, 0, 2], memory: { limitMb: 200 },
  accounts: [{ enabled: true, name: 'Azul', game: { memory: 50, summary: { xpH: 12345 } } }, { enabled: false, name: 'Sol' }], game: {} });
test('Faixa distingue vazio, caça, espera, ocupação e prioridade dos problemas', () => {
  const head = (...pulses) => headline(pulses.map(pulse => ({ enabled: true, name: 'Sol', pulse, problem: pulse === 'problem' ? 'Sem conexão' : '' })));
  assert.equal(head(), 'Nenhuma conta aberta'); assert.equal(head('ok', 'ok'), 'Tudo caçando · 2 contas abertas');
  assert.equal(head('waiting'), 'Aguardando dados · 1 conta aberta'); assert.equal(head('busy', 'ok'), '2 contas abertas · 1 em caça');
  assert.match(head('slow'), /1 conta precisa de atenção: Sol — ritmo caindo/);
  assert.match(head('slow', 'problem'), /2 contas precisam de atenção: Sol — Sem conexão/);
});
test('Projeção segue a grade e limita a barra sem aceitar campos privados', () => {
  const s = state(); Object.assign(s.accounts[0].game, { token: 'segredo', url: 'https://teste', hunt: { secret: true } });
  const rows = accountsOf(s); assert.deepEqual(rows.map(r => r.id), [1, 0]);
  assert.doesNotMatch(JSON.stringify(rows), /segredo|https|secret/); assert.equal(rows[1].memoryPct, 25);
  s.memory.limitMb = 5; assert.equal(accountsOf(s)[1].memoryPct, 100);
  s.memory.limitMb = 0; assert.equal(accountsOf(s)[1].memoryPct, null);
});
test('Segmentos somam cem e ignoram contas sem medida', () => {
  const s = state(); s.accounts[1].enabled = true;
  const parts = segments(accountsOf(s), { accounts: [{ memory: 7 }, { memory: 3 }] });
  assert.deepEqual(parts.map(v => v.pct), [30, 70]); assert.deepEqual(segments(accountsOf(s), null), []);
});
test('Gráfico retém quarenta pontos válidos dentro da área', () => {
  let h = [];
  for (let i = 0; i < 60; i++) h = appendSample(h, { cpu: i, memory: 60 - i });
  assert.equal(h.length, 40); assert.equal(h[0].cpu, 20);
  assert.equal(appendSample(h, { cpu: NaN, memory: 2 }), h);
  const pairs = points([...h, { cpu: Infinity }], 'cpu').split(' ');
  assert.equal(pairs.length, 40);
  for (const pair of pairs) { const [x,y] = pair.split(',').map(Number); assert.ok(x >= 0 && x <= 100 && y >= 0 && y <= 24); }
});
test('Painel mostra valores completos, estados vazios e só cinco avisos', () => {
  const elem = () => ({ children: [], setAttribute(k,v) { this[k] = v; }, append(...xs) { this.children.push(...xs); }, replaceChildren(...xs) { this.children = xs; } });
  const roots = {}, doc = { createElement: elem, createElementNS: elem, querySelector: k => roots[k] ??= elem() };
  const draw = createView(doc, () => {}), s = state(); draw(s);
  const snapshot = JSON.stringify(roots);
  assert.match(snapshot, /01 · Azul/); assert.match(snapshot, /02 · Sol/);
  assert.match(snapshot, /12,3 mil/); assert.match(snapshot, /12\.345 XP\/h/); assert.match(snapshot, /Desativada/);
  assert.match(snapshot, /Aguardando as primeiras medidas/); assert.match(snapshot, /próximos avisos/);
  s.game.recent = Array.from({ length: 9 }, (_, at) => ({ at, text: 'Aviso ' + at, token: 'secreto' }));
  draw(s); assert.deepEqual(roots['#home-news'].children.map(e => e.textContent), [8,7,6,5,4].map(i => 'Aviso ' + i));
  assert.doesNotMatch(JSON.stringify(roots), /secreto/);
});
test('Trilho diz Painel e a aba diz Início sem alterar o comando nem usar atributos executáveis', () => {
  assert.equal(railItems({}).find(i => i.id === 'summary').label, 'Painel');
  const html = fs.readFileSync(require.resolve('../src/index.html'), 'utf8');
  assert.match(html, /id="tab-summary"[^\n]+>Início</); assert.doesNotMatch(html, /\s(?:style|onclick)\s*=/i);
});
test('Prioriza problema e lentidão, conserva a ordem das saudáveis e ignora desligadas na atenção', () => {
  const { ordered, attention } = require('../src/home-view');
  const rows = ['ok','problem','slow','ok','problem'].map((pulse, id) => ({ id, name:'Sol', enabled:id !== 4, pulse, since:60000 }));
  assert.deepEqual(ordered(rows).map(r => r.id), [1,2,0,3,4]);
  assert.deepEqual(attention(rows, 180000).map(i => i.text), ['Sol — problema · há 2 min','Sol — ritmo caindo · há 2 min']);
});
test('Sem contas a faixa orienta a ativação; em caça respeita singular e plural', () => {
  const { calmText } = require('../src/home-view');
  assert.match(calmText([]), /Nenhuma conta ligada.*ative/);
  const row = { enabled:true, pulse:'ok' };
  assert.equal(calmText([row]), '1 conta em caça'); assert.equal(calmText([row,row]), '2 contas em caça');
});
test('Próximo vencimento descarta concluídos e separa semanais do dia do jogo', () => {
  const { dueOf } = require('../src/home-view');
  assert.deepEqual(dueOf(null), { next:undefined, today:0 });
  const view = { resets:[{id:'passe',at:20},{id:'torre',at:10},{id:'semana',at:60}],
    diaria:{items:[{own:true,done:true},{id:'torre',text:'Entrar na Torre'}]}, semanal:{items:[{own:true,text:'Capturar'}]} };
  assert.equal(dueOf(view).today,1); assert.equal(dueOf(view).next.text,'Entrar na Torre');
});
