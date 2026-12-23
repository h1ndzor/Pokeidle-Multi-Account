'use strict';
// Robustez do diagnostics: contadores hostis nunca viram mentira (zero ≠
// ausente), repetição suprimida por janela, relógio para trás, vocabulário
// fechado dos motivos e relatório de suporte sem lanço nem dado de conta.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createDiagnostics, supportLines } = require('../src/diagnostics');

function memoria(relogio) {
  const vistos = [];
  const d = createDiagnostics({ info: (tag, msg) => vistos.push(['info', tag, msg]), warn: (tag, msg) => vistos.push(['warn', tag, msg]) }, () => relogio.t);
  return { d, vistos };
}

test('frames: primeiro aviso sai, repetição em 1 h não, depois sai de novo', () => {
  const relogio = { t: 1000 };
  const { d, vistos } = memoria(relogio);
  const cheio = { frames: 1, ignored: 2, invalidJson: 0, unknownTypes: 3 };
  d.frames(0, cheio, true);
  assert.deepEqual(vistos, [['info', 'vigia', 'Conta 1: filtro normal; quadros: 1; ignorados: 2; JSON inválido: 0; tipos desconhecidos: 3']]);
  relogio.t = 2000;
  d.frames(0, cheio, true); // dentro da janela: nada
  assert.equal(vistos.length, 1);
  relogio.t = 1000 + 3600000; // exatamente 1 h: diferença não é menor que o período → sai de novo
  d.frames(0, cheio, true);
  assert.equal(vistos.length, 2);
  relogio.t += 1; // agora dentro da janela: suprimido
  d.frames(0, cheio, true);
  assert.equal(vistos.length, 2);
  assert.match(vistos[1][2], /filtro normal; quadros: 1/);
});

test('frames: estatística parcial não inventa número; zero permanece zero', () => {
  const relogio = { t: 1000 };
  const { d, vistos } = memoria(relogio);
  d.frames(0, { frames: 9 }, true);
  assert.equal(vistos[0][2], 'Conta 1: filtro normal; quadros: 9; ignorados: ?; JSON inválido: ?; tipos desconhecidos: ?');
});

test('frames: leitura normal (esperada) com anomalia usa warn de formato', () => {
  const relogio = { t: 1000 };
  const { d, vistos } = memoria(relogio);
  d.frames(0, { frames: 5, ignored: 0, invalidJson: 0, unknownTypes: 0 }, false);
  assert.deepEqual(vistos, [['warn', 'vigia', 'Conta 1: quadros: 5; ignorados: 0; JSON inválido: 0; tipos desconhecidos: 0']]);
  relogio.t = 2000;
  d.frames(1, null, false); // outra conta, estatística ausente: só '?' e nenhum número inventado
  assert.deepEqual(vistos[1], ['warn', 'vigia', 'Conta 2: quadros: ?; ignorados: ?; JSON inválido: ?; tipos desconhecidos: ?']);
});

test('pause: vocabulário fechado, sufixo retirado e desconhecido vira Sem confirmação', () => {
  const relogio = { t: 1000 };
  const { d, vistos } = memoria(relogio);
  d.pause(0, 'Limite de três retornos por hora');
  d.pause(0, 'Limite de três retornos por hora. Confira e desligue/ligue a opção.'); // mesmo motivo, suprimido
  d.pause(0, 'Qualquer coisa hostil \u0000 nick');
  assert.deepEqual(vistos.map(v => v[2]), ['Conta 1: pausa: Limite de três retornos por hora', 'Conta 1: pausa: Sem confirmação']);
});

test('pause: repetição suprimida por 5 min, contas independentes, relógio para trás volta a avisar', () => {
  const relogio = { t: 1000 };
  const { d, vistos } = memoria(relogio);
  d.pause(0, 'Carência entre trocas');
  d.pause(1, 'Carência entre trocas'); // outra conta: sai
  assert.equal(vistos.length, 2);
  relogio.t = 2000;
  d.pause(0, 'Carência entre trocas'); // mesma conta: suprimido
  assert.equal(vistos.length, 2);
  relogio.t = 1000 + 300000; // exatamente o período: diferença não é menor que ele → sai de novo
  d.pause(0, 'Carência entre trocas');
  assert.equal(vistos.length, 3);
  relogio.t += 1; // dentro da janela: suprimido
  d.pause(0, 'Carência entre trocas');
  assert.equal(vistos.length, 3);
  relogio.t = 100; // relógio para trás: at < anterior → sai de novo, sem inventar tempo negativo
  d.pause(0, 'Carência entre trocas');
  assert.equal(vistos.length, 4);
});

test('hunt: tipo desconhecido não avisa e não segura a janela do tipo conhecido', () => {
  const relogio = { t: 1000 };
  const { d, vistos } = memoria(relogio);
  d.hunt(0, 'ignorada', 5); // tipo fora do vocabulário: nada
  assert.deepEqual(vistos, []);
  d.hunt(0, 'nula', 0); // tipo conhecido NO MESMO instante: sai
  assert.match(vistos[0][2], /leituras nulas da \/hunt: 0$/); // zero real ≠ ausente
  // Se o tipo desconhecido tivesse consumido/juntado a janela, a chamada
  // conhecida acima estaria suprimida neste instante.
  d.hunt(0, 'nula', 0); // repetida no mesmo instante: suprimida pela própria janela
  assert.equal(vistos.length, 1);
  d.hunt(0, 'ignorada', 9); // desconhecida de novo entre ciclos: segue sem avisar
  assert.equal(vistos.length, 1);
  relogio.t += 300000; // exatamente o período: conhecida sai de novo
  d.hunt(0, 'nula', 'muitas');
  assert.match(vistos[1][2], /leituras nulas da \/hunt: \?$/); // total hostil vira '?'
});

test('hunt: outros tipos conhecidos avisam dentro do próprio vocabulário', () => {
  const relogio = { t: 1000 };
  const { d, vistos } = memoria(relogio);
  d.hunt(2, 'temporizador', null);
  assert.ok(vistos.some(v => v[2].includes('falha no temporizador')));
  d.hunt(2, 'temporizador', null); // repetido no mesmo instante: suprimido
  assert.equal(vistos.length, 1);
});

test('supportLines: campos hostis nunca lançam e não viram dado falso', () => {
  const linhas = supportLines({ strict: null, hidden: 'sim', windows: {}, remote: [], lives: 'não', rows: [] });
  assert.ok(Array.isArray(linhas));
  assert.ok(linhas.every(l => typeof l === 'string'));
  assert.ok(linhas.some(l => l.includes('Modo estrito: ?; ocultar jogos: ?')));
  assert.ok(linhas.some(l => l.includes('vigia de memória: ?')));
  assert.equal(linhas[linhas.length - 1], '');
});

test('supportLines: zero aparece como zero e ausente como ?', () => {
  const linhas = supportLines({ strict: true, hidden: false, windows: true, remote: false, lives: { enabled: true, maxTwitch: 0, maxKick: null, memoryGuard: true, memoryWarning: false, lives: [{ erro: false }, { erro: true }] }, rows: [] });
  assert.ok(linhas.some(l => l.includes('Modo estrito: sim; ocultar jogos: não')));
  assert.ok(linhas.some(l => l.includes('limites Twitch/Kick: 0/?')));
  assert.ok(linhas.some(l => l.includes('abertas: 2; com erro: 1; erro geral: não')));
  assert.ok(linhas.some(l => l.includes('Avisos de estoque — Windows: sim; remoto: não')));
});

test('supportLines: linha da conta tolera campos ausentes e motivo desconhecido', () => {
  const linhas = supportLines({ rows: [{ stats: undefined, groups: undefined, hunt: undefined, pause: 'x', choiceEnabled: undefined, choiceSummary: undefined, stock: undefined }] });
  assert.ok(linhas.some(l => l.includes('Escolha da Torre ligada: ?; motivos e sinais nesta sessão: ?')));
  assert.ok(linhas.some(l => l.includes('bolas indisponível; pocoes indisponível; revives indisponível')));
  assert.ok(linhas.some(l => l.includes('Auto hunt v2: indisponível'))); // hunt ausente não vira sinal falso
  assert.ok(linhas.some(l => l.includes('indisponível (sem estado recente)'))); // amostra do estoque ausente
});

test('supportLines: pausa e ação da decisão aparecem no motivo, na ordem certa', () => {
  const linhas = supportLines({ rows: [{ hunt: { melhorHunt: { acao: 'sugerir' }, modo: 'sugerir', plano: 'farm', sugerirHunt: true, leiturasNulas: 3 }, pause: 'Limite de trocas' }] });
  assert.ok(linhas.some(l => l.includes('ligado: sim; modo: sugerir; plano: farm; pausa: sim; motivo: Limite de trocas; leituras nulas da \/hunt: 3')));
  const outras = supportLines({ rows: [{ hunt: { melhorHunt: { acao: 'trocar' }, modo: 'trocar', plano: 'xp', sugerirHunt: false, leiturasNulas: 3 } }] });
  assert.ok(outras.some(l => l.includes('motivo: desligado;')));
});

test('supportLines: amostra do estoque limita chaves, filtra estranhas e marca amostra', () => {
  const automation = { auto_use_balls: true, use_potions_ids: [1, 2], nickAleatorio: 'x', [k => k]: 0 };
  automation['chave'.repeat(9)] = true; // nome maior que 40: fora
  const stock = { balls: { a: 1, b: 2 }, items: null, automation };
  const linhas = supportLines({ rows: [{ stock }] });
  const amostra = linhas.find(l => l.startsWith('Conta 1: balls:'));
  assert.ok(amostra.includes('balls: objeto{chaves:2, valores:número}')); // tipos iguais deduplicam
  assert.ok(amostra.includes('items: nulo'));
  assert.ok(amostra.includes('auto_use_balls: booleano'));
  assert.ok(amostra.includes('use_potions_ids: lista{chaves:2, valores:número}'));
  assert.ok(!amostra.includes('nickAleatorio'));
  const grande = { automation: {} };
  for (let i = 0; i < 30; i++) grande.automation['auto_balls_' + i] = true;
  const cortada = supportLines({ rows: [{ stock: grande }] }).find(l => l.startsWith('Conta 1: balls:'));
  assert.ok(cortada.includes('chaves:30'));
  assert.ok(!cortada.includes('auto_balls_25'));
  const enorme = { balls: {} };
  for (let i = 0; i < 129; i++) enorme.balls['k' + i] = 1;
  const marcada = supportLines({ rows: [{ stock: enorme }] }).find(l => l.startsWith('Conta 1: balls:'));
  assert.ok(marcada.includes(' (amostra)'));
});
