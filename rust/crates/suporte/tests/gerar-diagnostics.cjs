// Gera fixtures/diagnostics.json rodando src/diagnostics.js com dados inventados.
'use strict';
const path = require('node:path');
const { sorteio, gravar } = require('./gerar-comum.cjs');
const { createDiagnostics, supportLines } = require('../../../../src/diagnostics');
const r = sorteio(2512);
const CANARIO = 'NickCanario';

const valores = [null, true, false, 0, 1, 7, -1, 1.5, 9007199254740991, 9007199254740992, 1e21, '', '3', 'texto', [], [1], {}, { a: 1 }];
const talvez = (o, k, v) => { if (!r.chance(0.12)) o[k] = r.chance(0.2) ? r.um(valores) : v; };
const stats = () => { if (r.chance(0.1)) return r.um(valores); const o = {}; for (const k of ['frames', 'ignored', 'invalidJson', 'unknownTypes']) talvez(o, k, r.inteiro(0, 9999)); o.tipos = CANARIO; return o; };
const MOTIVOS = ['Limite de trocas', 'Confirmando retorno', 'Endereço inesperado.', 'Retorno não confirmado em 60 s. Confira e desligue/ligue a opção.',
  'Falha ao salvar a troca. Confira e desligue/ligue a opção.', 'Erro externo de ' + CANARIO, ' Limite de trocas', 'limite de trocas',
  'Troca interrompida. Confira e desligue/ligue a opção. Confira e desligue/ligue a opção.', '', null, 3, {}, 'constructor'];

const roteiros = [];
for (let n = 0; n < 40; n++) {
  let agora = 1e12, saida = [];
  const log = { info: (o, t) => saida.push(['info', o, t]), warn: (o, t) => saida.push(['warn', o, t]) };
  const d = createDiagnostics(log, () => agora), passos = [];
  for (let i = 0; i < 40; i++) {
    agora += r.um([0, 1, 1000, 299999, 300000, 300001, 3599999, 3600000, -5000, -1e9]);
    const id = r.inteiro(0, 3), op = r.um(['frames', 'pause', 'hunt']);
    let a, b;
    if (op === 'frames') { a = stats(); b = r.chance(0.5); }
    else if (op === 'pause') a = r.um(MOTIVOS);
    else { a = r.um(['nula', 'falha', 'limite', 'temporizador', 'outro', CANARIO]); b = r.um(valores); }
    d[op](id, a, b);
    passos.push({ op, id, a, b, agora, sai: saida }); saida = [];
  }
  roteiros.push(passos);
}

const CHAVES = ['useBalls', 'use_balls', 'autoUseBalls', 'auto_use_balls', 'auto_ball', 'ballsEnabled', 'balls_enabled', 'pokeball', 'potionIds', 'revive_ids', 'REVIVES_ON', 'lançar',
  'LANÇAR', 'lancarSempre', 'autoLancarBolas', 'poções', 'POÇÕES_ATIVO', 'poção', 'arremesso_contínuo', 'jogarAutomático', 'throwBalls', 'throw', 'throws', 'enable_heal', 'auto', 'autoauto',
  'ballsballs', 'use', 'on', 'auto__balls', 'use__balls', 'ballsNick', CANARIO, 'ballIds', 'ids', 'curarTudo', 'capturar_loop', 'catchall', 'ball_', '_ball', 'auto_', 'autothrow', 'autothrowthrow',
  'launch_ALWAYS', 'poKeball', 'dispararAuto', 'tirar', 'jogada', '12', '0', 'x'.repeat(41), 'pokeball' + 'x'.repeat(40), 'balls\n', 'usarpocao_ativa', 'healids', 'heal_IDS'];
const valorEstoque = () => r.um([true, false, null, 5, 'txt ' + CANARIO, [], [1, 'a'], [true, null, {}], { [CANARIO]: 1 }, { 25: { q: 1 }, x: 'y' }, r.chance(0.05) ? Array.from({ length: 130 }, (_, i) => i < 128 ? i : 'fim') : {}]);
const estoque = () => {
  if (r.chance(0.12)) return r.um([null, 0, '', false, true, 'abc', 5]);
  const o = {}; if (r.chance(0.9)) o.balls = valorEstoque(); if (r.chance(0.9)) o.items = valorEstoque();
  if (r.chance(0.92)) { o.automation = {}; for (let i = r.inteiro(0, 35); i > 0; i--) o.automation[r.um(CHAVES)] = valorEstoque(); }
  if (r.chance(0.08)) o.automation = r.um([null, [], [true], 'x', 3]);
  return o;
};
const hunt = () => {
  if (r.chance(0.12)) return r.um([null, false, 0, '', 'abc', 4]);
  const o = {}; talvez(o, 'sugerirHunt', r.chance(0.8)); talvez(o, 'modo', r.um(['trocar', 'sugerir', CANARIO])); talvez(o, 'plano', r.um(['farm', 'xp', CANARIO]));
  talvez(o, 'melhorHunt', { acao: r.um(['sugerir', 'trocar', 'nada', null]), motivo: r.um(MOTIVOS), destino: CANARIO }); talvez(o, 'leiturasNulas', r.inteiro(0, 50));
  return o;
};
const linhas = [];
const roda = dados => { let sai; try { sai = supportLines(dados); } catch { sai = null; } linhas.push({ dados, sai }); };
for (let n = 0; n < 250; n++) {
  const d = {};
  for (const k of ['strict', 'hidden', 'windows', 'remote']) talvez(d, k, r.chance(0.5));
  if (r.chance(0.9)) { d.lives = {}; for (const k of ['enabled', 'memoryGuard', 'memoryWarning']) talvez(d.lives, k, r.chance(0.5)); talvez(d.lives, 'maxTwitch', 2); talvez(d.lives, 'maxKick', 0);
    d.lives.lives = r.um([[], [{ erro: '' }, { erro: CANARIO }, null, 5], [{ erro: 1 }]]); if (r.chance(0.3)) d.lives.error = r.um(['', CANARIO, null]); }
  d.rows = Array.from({ length: r.inteiro(0, 4) }, () => {
    const c = {}; if (r.chance(0.9)) c.stats = stats(); if (r.chance(0.9)) c.hunt = hunt(); if (r.chance(0.5)) c.pause = r.um(MOTIVOS); if (r.chance(0.9)) c.stock = estoque();
    if (r.chance(0.9)) { c.groups = {}; for (const k of ['bolas', 'pocoes', 'revives']) talvez(c.groups, k, { disponivel: r.chance(0.7), ativo: r.um([true, false, null]) }); }
    talvez(c, 'choiceEnabled', r.chance(0.5)); if (r.chance(0.7)) c.choiceSummary = r.um(['nenhum', 'capturas 3', null, 4]);
    return c;
  });
  roda(d);
}
for (const d of [null, {}, { rows: null }, { rows: [null] }, { rows: 'abc' }, { rows: [], lives: { lives: 'abc' } }, { rows: [], lives: { lives: {} } }, { rows: [], lives: null }, { rows: [5, 'x', true] }]) roda(d);
gravar(path.join(__dirname, 'fixtures'), 'diagnostics', { canario: CANARIO, roteiros, linhas });
