// Estrutura e contrato da tela Auto hunt v2 (experimental) em Ajustes → Por conta.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '../src/index.html'), 'utf8');
const renderer = fs.readFileSync(path.join(__dirname, '../src/renderer.js'), 'utf8');
const view = require('../src/autohunt-v2-view');
const panel = html.split('id="account-panel"')[1].split('</section>')[0];

test('a seção fica em Por conta com os ids, textos e padrões do contrato', () => {
  assert.match(panel, /<div class="card" id="pa-hunt2">/);
  assert.ok(panel.includes('<h3>Auto hunt v2 (experimental)</h3>'));
  for (const id of ['pa-hunt2', 'pa-hunt2-sugerir', 'pa-hunt2-modo', 'pa-hunt2-plano', 'pa-hunt2-limiar',
    'pa-hunt2-restante', 'pa-hunt2-carencia', 'pa-hunt2-retorno-nota', 'pa-hunt2-aviso-modo',
    'pa-hunt2-aviso-leitura', 'pa-hunt2-estado', 'pa-hunt2-evento', 'pa-hunt2-melhor', 'pa-hunt2-minutos']) {
    assert.equal(html.split('id="' + id + '"').length - 1, 1, id + ' aparece uma única vez');
  }
  for (const text of [
    'Sugerir a melhor hunt',
    'Só sugerir',
    'Trocar sozinho',
    'Farmar na Outland',
    'Priorizar XP',
    'Bônus mínimo de XP (%)',
    'Tempo restante mínimo (min)',
    'Intervalo entre trocas (min)',
    'Em “Só sugerir”, o app não troca de hunt. “Trocar sozinho” exige retorno automático e confirmação por conta.',
    'Se não conseguir ler o evento ou o ranking da /hunt, o app aguarda sem trocar de hunt.'
  ]) assert.ok(panel.includes(text), text);
  const control = id => panel.match(new RegExp('<[^>]*id="' + id + '"[^>]*>'))?.[0] ?? '';
  assert.doesNotMatch(control('pa-hunt2-sugerir'), /\bchecked\b/);
  assert.match(panel, /id="pa-hunt2-modo">[\s\S]*?<option value="sugerir" selected>Só sugerir<\/option>[\s\S]*?<option value="trocar">Trocar sozinho<\/option>[\s\S]*?<\/select>/);
  assert.match(panel, /id="pa-hunt2-plano">[\s\S]*?<option value="farm" selected>Farmar na Outland<\/option>[\s\S]*?<option value="xp">Priorizar XP<\/option>[\s\S]*?<\/select>/);
  assert.match(control('pa-hunt2-limiar'), /type="number"[^>]*min="0"[^>]*max="10000"[^>]*value="200"/);
  assert.match(control('pa-hunt2-restante'), /type="number"[^>]*min="0"[^>]*max="10080"[^>]*value="15"/);
  assert.match(control('pa-hunt2-carencia'), /type="number"[^>]*min="2"[^>]*max="1440"[^>]*value="10"/);
  assert.match(panel, /id="pa-hunt2-retorno-nota"[^>]*hidden[^>]*>Para usar “Trocar sozinho”, ative “Voltar à última hunt” para esta conta em Ajustes → Contas\./);
  assert.doesNotMatch(panel, /\s(?:style|on\w+)\s*=|<script/i);
});

test('o renderer não ganhou innerHTML, não usa style inline e envia o comando completo', () => {
  assert.equal((renderer.match(/innerHTML/g) || []).length, 1);
  assert.doesNotMatch(html, /style="|onclick=/i);
  assert.match(renderer, /command\('auto-hunt-v2-config', huntV2Config\(\)\)/);
  for (const id of ['pa-hunt2-sugerir', 'pa-hunt2-modo', 'pa-hunt2-plano', 'pa-hunt2-limiar', 'pa-hunt2-restante', 'pa-hunt2-carencia']) {
    assert.ok(renderer.includes("'" + '#' + id + "'"), id + ' ligado no renderer');
  }
  assert.match(renderer, /querySelector\('option\[value="trocar"\]'\)\.disabled = !returnOn/);
  assert.match(renderer, /textContent = view2\.eventoText/);
  assert.match(renderer, /textContent = view2\.melhorText/);
  assert.match(renderer, /textContent = minutosHoje/);
});

test('configFrom devolve exatamente os seis campos do contrato, sem extras', () => {
  const esperado = { id: 0, sugerirHunt: false, modo: 'sugerir', plano: 'farm',
    limiarXpEvento: 200, restanteMinimoEvento: 900, carencia: 600 };
  assert.deepEqual(view.configFrom(0, view.DEFAULTS, {}), esperado);
  assert.deepEqual(Object.keys(view.configFrom(0, view.DEFAULTS, {})), Object.keys(esperado));
  const custom = view.configFrom(2, { sugerirHunt: true, modo: 'trocar', plano: 'xp', limiarXpEvento: 150,
    restanteMinimoEvento: 1800, carencia: 300 }, { sugerirHunt: true, modo: 'trocar', plano: 'xp',
    limiarXpEvento: '350', restanteMinutos: '45', carenciaMinutos: '5' });
  assert.deepEqual(custom, { id: 2, sugerirHunt: true, modo: 'trocar', plano: 'xp',
    limiarXpEvento: 350, restanteMinimoEvento: 2700, carencia: 300 });
  // Limites: % 0–10000, restante 0–604800 s, carência 120–86400 s.
  assert.equal(view.configFrom(1, view.DEFAULTS, { limiarXpEvento: -5, restanteMinutos: -1, carenciaMinutos: 0 }).limiarXpEvento, 0);
  assert.equal(view.configFrom(1, view.DEFAULTS, { limiarXpEvento: 'abc', restanteMinutos: 'x', carenciaMinutos: 'y' }).limiarXpEvento, 200);
  assert.equal(view.configFrom(1, view.DEFAULTS, { limiarXpEvento: 99999 }).limiarXpEvento, 10000);
  assert.equal(view.configFrom(1, view.DEFAULTS, { restanteMinutos: 99999 }).restanteMinimoEvento, 604800);
  assert.equal(view.configFrom(1, view.DEFAULTS, { carenciaMinutos: 1 }).carencia, 120);
  assert.equal(view.configFrom(1, view.DEFAULTS, { carenciaMinutos: 99999 }).carencia, 86400);
  assert.equal(view.configFrom(9, view.DEFAULTS, {}).id, 0);
  assert.equal(view.configFrom(3, undefined, undefined).id, 3);
});

test('textos de estado: evento, melhor hunt e minutos; sem dados não quebra', () => {
  assert.equal(view.eventoText({ ativo: true, bonusXp: 500, restaSegundos: 4800 }), 'Evento de XP +500%, faltam 1 h 20 min');
  assert.equal(view.eventoText({ ativo: false }), 'Sem evento detectado');
  assert.equal(view.eventoText(undefined), 'Sem evento detectado');
  assert.equal(view.eventoText(null), 'Sem evento detectado');
  assert.equal(view.eventoText({ ativo: true, bonusXp: 300, restaSegundos: null }), 'Evento de XP +300%, tempo restante desconhecido');
  assert.doesNotMatch(view.eventoText({ ativo: true, bonusXp: 300, restaSegundos: null }), /infinit/i);
  assert.equal(view.tempoRestante(0), '0 min');
  assert.equal(view.tempoRestante(30), 'menos de 1 min');
  assert.equal(view.tempoRestante(15 * 60), '15 min');
  assert.equal(view.melhorText({ acao: 'sugerir', destino: 'floresta-alta', motivo: 'mais XP/h' }), 'Melhor hunt agora: floresta-alta (mais XP/h)');
  assert.equal(view.melhorText({ destino: null, motivo: 'Aguardando leitura segura' }), 'Sem dados para sugerir');
  assert.equal(view.melhorText(undefined), 'Sem dados para sugerir');
  assert.equal(view.melhorText({}), 'Sem dados para sugerir');
  assert.equal(view.minutosText({ farm: 12, ouro: 0, shiny: 0, xp: 5 }), 'Hoje: farm 12 min · ouro 0 min · shiny 0 min · xp 5 min');
  assert.equal(view.minutosText({ farm: 12 }), 'Hoje: farm 12 min');
  assert.equal(view.minutosText(undefined), '');
  assert.equal(view.minutosText({}), '');
  assert.equal(view.minutosText({ farm: 'x', xp: -1 }), '');
  assert.equal(view.minutosDeSegundos(900, 600, 0, 10080), 15);
  assert.equal(view.minutosDeSegundos(undefined, 600, 2, 1440), 10);
});

test('minutos digitados com vírgula são lidos; limites e arredondamento ganham frase curta', () => {
  assert.equal(view.configFrom(1, view.DEFAULTS, { restanteMinutos: '15,5' }).restanteMinimoEvento, 16 * 60);
  assert.equal(view.configFrom(1, view.DEFAULTS, { carenciaMinutos: '2,4' }).carencia, 120);
  assert.equal(view.configFrom(1, view.DEFAULTS, { restanteMinutos: 'x' }).restanteMinimoEvento, 900, 'texto inválido mantém o valor anterior');
  const restante = valor => view.configFrom(0, view.DEFAULTS, { restanteMinutos: valor }).restanteMinimoEvento;
  const carencia = valor => view.configFrom(0, view.DEFAULTS, { carenciaMinutos: valor }).carencia;
  assert.equal(view.ajusteMinutosText('restante', '15', restante('15')), '', 'valor exato não gera aviso');
  assert.equal(view.ajusteMinutosText('restante', '15,5', restante('15,5')),
    'Tempo restante mínimo: usei 16 min, porque o campo aceita minutos inteiros.');
  assert.equal(view.ajusteMinutosText('restante', '20000', restante('20000')),
    'Tempo restante mínimo: usei 10080 min, porque o máximo é 10080 min.');
  assert.equal(view.ajusteMinutosText('carencia', '1', carencia('1')),
    'Intervalo entre trocas: usei 2 min, porque o mínimo é 2 min.');
  assert.equal(view.ajusteMinutosText('carencia', '99999', carencia('99999')),
    'Intervalo entre trocas: usei 1440 min, porque o máximo é 1440 min.');
  assert.equal(view.ajusteMinutosText('restante', '-5', restante('-5')),
    'Tempo restante mínimo: usei 0 min, porque o valor não pode ser negativo.');
  assert.equal(view.ajusteMinutosText('restante', 'abc', restante('abc')),
    'Tempo restante mínimo: não entendi o valor; usei 15 min.');
  assert.equal(view.ajusteMinutosText('restante', '', restante('')), '', 'campo vazio não gera aviso');
  assert.equal(view.ajusteMinutosText('outro', '15', 900), '');
});

test('a tela tem a região do aviso de minutos, escondida, e o renderer a preenche com o valor aplicado', () => {
  assert.match(panel, /<p class="card-desc" id="pa-hunt2-ajuste" role="status" aria-live="polite" hidden><\/p>/);
  const css = fs.readFileSync(path.join(__dirname, '../src/styles.css'), 'utf8');
  assert.match(css, /#pa-hunt2-ajuste \{ color: var\(--warn\); \}/);
  assert.match(renderer, /function huntV2Nota\(text\) \{/);
  assert.match(renderer, /for \(const \[selector, campo, chave\] of \[\['#pa-hunt2-restante', 'restante', 'restanteMinimoEvento'\], \['#pa-hunt2-carencia', 'carencia', 'carencia'\]\]\)/);
  assert.match(renderer, /if \(huntV2NotaConta !== paId\) \{ huntV2NotaConta = paId; huntV2Nota\(''\); \}/, 'trocar de conta limpa o aviso');
});

test('aviso só aparece após o estado confirmar o ajuste, não em erro ou cancelamento', async () => {
  const fields = {};
  const pa = key => fields[key] ??= {};
  const nota = pa('#pa-hunt2-ajuste'), restante = pa('#pa-hunt2-restante');
  const account = { autoHuntV2: { ...view.DEFAULTS }, autoHunt: { enabled: true } };
  pa('#pa-hunt2-modo').value = 'trocar';
  pa('#pa-hunt2-sugerir').checked = true;
  let resultado;
  const command = async (_, config) => {
    assert.equal(nota.hidden, true);
    if (resultado === 'salvo') account.autoHuntV2 = config;
    restante.value = String(account.autoHuntV2.restanteMinimoEvento / 60);
    return resultado !== 'erro';
  };
  const trecho = renderer.slice(renderer.indexOf('let huntV2Edicao'), renderer.indexOf('// Estoque (bolas'));
  require('node:vm').runInNewContext(trecho, {
    pa, paId: 0, window: { AutohuntV2View: view }, lastState: { accounts: [account] },
    bind: (el, send) => { el.onchange = send; }, command
  });
  for (resultado of ['cancelado', 'salvo', 'erro']) {
    restante.value = '15.5';
    await restante.onchange();
    assert.equal(nota.hidden, resultado !== 'salvo');
    if (!nota.hidden) assert.match(nota.textContent, /usei 16 min/);
  }
});
