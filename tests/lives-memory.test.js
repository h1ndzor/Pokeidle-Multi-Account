'use strict';
// Robustez do vigia de memória das lives: leituras de sistema que falham não
// derrubam nem travam o resto, pids hostis não recarregam nada (com coleta que
// chega a trazer exatamente esses pids e um controle válido), limite de
// 500 MB é > estrito, carência de 10 min contada do instante do aviso,
// transições honestas na MESMA instância e reset + start re-agendam.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createLivesMemory } = require('../src/lives-memory');

const HORA_MS = 30000, CARENCIA = 600000;

function ambiente({ total = 10000, free = 9000, falhaOs = false, falhaMetrics = false, metricas = () => [] } = {}) {
  // total e free vivem no estado para a MESMA instância poder variar a
  // memória livre entre ticks (prova de transição, não de instância nova).
  const estado = { t: 1000, avisos: [], falhaMetrics, falhaOs, total, free };
  const os = { totalmem: () => { if (estado.falhaOs) throw new Error('EIO no totalmem'); return estado.total; }, freemem: () => { if (estado.falhaOs) throw new Error('EIO no freemem'); return estado.free; } };
  const mem = createLivesMemory({
    os,
    metrics: () => { if (estado.falhaMetrics) throw new Error('coleta morreu'); return metricas(); },
    platform: 'linux',
    now: () => estado.t,
    warn: msg => estado.avisos.push(msg),
  });
  return { mem, estado };
}

test('antes do start nada roda; start agenda a checagem 30 s à frente', () => {
  let coletas = 0;
  const { mem, estado } = ambiente({ metricas: () => { coletas++; return []; } });
  const ativo = new Map([['l1', { window: { pid: () => 7, reload: () => true } }]]);
  assert.equal(mem.tick(ativo), false);
  assert.equal(coletas, 0); // sem start: nem chega à coleta
  mem.start();
  assert.equal(mem.tick(ativo), false); // ainda antes da hora
  assert.equal(coletas, 0); // nada coletado antes do prazo
  estado.t += HORA_MS;
  assert.equal(mem.tick(ativo), false); // roda, sem processo pesado
  assert.equal(coletas, 1); // a coleta acontece exatamente uma vez no prazo
  estado.t += HORA_MS;
  assert.equal(mem.tick(ativo), false);
  assert.equal(coletas, 2); // reagendada 30 s após o ciclo anterior
});

test('fronteira de 85%: exato não avisa, acima avisa uma vez e só repete na carência exata', () => {
  const { mem, estado } = ambiente({ total: 1000, free: 150 }); // uso = 85% exato: não é acima
  mem.start();
  estado.t += HORA_MS;
  assert.equal(mem.tick(new Map()), false);
  assert.deepEqual(estado.avisos, []);
  const cheio = ambiente({ total: 1000, free: 140 }); // uso = 86%
  cheio.mem.start();
  const inicio = 1000 + HORA_MS; // instante do primeiro aviso
  cheio.estado.t = inicio;
  assert.equal(cheio.mem.tick(new Map()), true); // transição false→true
  assert.deepEqual(cheio.estado.avisos, ['Uso de memória do sistema acima de 85%.']);
  for (let k = 1; k < CARENCIA / HORA_MS; k++) { // cada ciclo de 30 s até 9 min e meio: sem repetir
    cheio.estado.t = inicio + HORA_MS * k;
    assert.equal(cheio.mem.tick(new Map()), false);
    assert.equal(cheio.estado.avisos.length, 1, 'ciclo ' + k);
  }
  cheio.estado.t = inicio + CARENCIA; // exatamente 10 min DEPOIS DO AVISO: repete
  assert.equal(cheio.mem.tick(new Map()), false); // aviso já ativo: retorno sem mudança
  assert.equal(cheio.estado.avisos.length, 2);
});

test('total zero ou livre negativo nunca viram aviso (impossível ≠ crítico)', () => {
  const zero = ambiente({ total: 0, free: 0 });
  zero.mem.start();
  zero.estado.t += HORA_MS;
  assert.equal(zero.mem.tick(new Map()), false);
  assert.deepEqual(zero.estado.avisos, []);
  const negativo = ambiente({ total: 1000, free: -1 });
  negativo.mem.start();
  negativo.estado.t += HORA_MS;
  assert.equal(negativo.mem.tick(new Map()), false);
  assert.deepEqual(negativo.estado.avisos, []);
});

test('transição de volta ao normal é reportada como mudança na mesma instância', () => {
  const { mem, estado } = ambiente({ total: 1000, free: 100 }); // 90%
  mem.start();
  estado.t += HORA_MS;
  assert.equal(mem.tick(new Map()), true);
  assert.equal(mem.warning(), true);
  estado.t += HORA_MS;
  assert.equal(mem.tick(new Map()), false); // continua em alerta: sem mudança
  estado.free = 900; // MESMA instância: memória volta ao normal (10%)
  estado.t += HORA_MS; // próximo ciclo de 30 s
  assert.equal(mem.tick(new Map()), true); // a saída do alerta também é mudança
  assert.equal(mem.warning(), false);
  assert.equal(estado.avisos.length, 1); // voltar ao normal não emite aviso novo
  estado.t += HORA_MS;
  assert.equal(mem.tick(new Map()), false); // já normal: nenhuma mudança
});

test('falha de leitura do sistema (totalmem/freemem): sem aviso novo e a recarga das lives segue', () => {
  // Falha de LEITURA do sistema operacional no mock — não equivale a falha de
  // gravação em disco; o contrato provado aqui é conter o erro e seguir.
  let recargas = 0;
  const { mem, estado } = ambiente({ falhaOs: true, metricas: () => [{ pid: 9, memory: { workingSetSize: 600 * 1024 } }] });
  mem.start();
  estado.t += HORA_MS;
  const ativo = new Map([['l1', { window: { pid: () => 9, reload: () => { recargas++; return true; } } }]]);
  assert.equal(mem.tick(ativo), false); // warning fica false na falha
  assert.equal(mem.warning(), false);
  assert.deepEqual(estado.avisos, ['Recarga solicitada: processo de live acima de 500 MB.']);
  assert.equal(recargas, 1); // a falha do sistema não trava o resto
});

test('coleta de processos falhando: nada recarrega, retorno só reflete a mudança de aviso', () => {
  let recargas = 0;
  const { mem, estado } = ambiente({ total: 1000, free: 100, falhaMetrics: true });
  mem.start();
  estado.t += HORA_MS;
  assert.equal(mem.tick(new Map()), true); // aviso de memória sai
  estado.t += HORA_MS;
  const ativo = new Map([['l1', { window: { pid: () => 5, reload: () => { recargas++; return true; } } }]]);
  assert.equal(mem.tick(ativo), false); // sem dado de coleta: nenhuma ação
  assert.equal(recargas, 0);
});

test('pids hostis não recarregam: coleta traz exatamente esses pids e um controle válido', () => {
  let recargas = 0;
  const janela = () => ({ pid: () => { throw new Error('processo saiu'); }, reload: () => { recargas++; return true; } });
  const pids = [0, -1, NaN, 2 ** 53, '7', undefined, null, Infinity];
  const { mem, estado } = ambiente({ metricas: () => [
    ...pids.map(p => ({ pid: p, memory: { workingSetSize: 999 * 1024 } })), // mesmos pids hostis, memória absurda
    { pid: 42, memory: { workingSetSize: 999 * 1024 } }, // controle válido: deve recarregar
  ] });
  mem.start();
  estado.t += HORA_MS;
  const ativo = new Map(pids.map((p, i) => ['b' + i, { window: { pid: () => p, reload: () => { recargas++; return true; } } }]));
  ativo.set('quebrada', { window: janela() });
  ativo.set('controle', { window: { pid: () => 42, reload: () => { recargas++; return true; } } });
  assert.equal(mem.tick(ativo), false);
  assert.equal(recargas, 1); // só o controle: o filtro de pid é o que segurou os hostis
  assert.deepEqual(estado.avisos, ['Recarga solicitada: processo de live acima de 500 MB.']);
});

test('limite de 500 MB é estrito: 500 não recarrega, 501 recarrega', () => {
  const janela = { recargas: 0, pids: 0 };
  const { mem, estado } = ambiente({ metricas: () => [{ pid: 3, memory: { workingSetSize: 500 * 1024 } }] });
  mem.start();
  estado.t += HORA_MS;
  const ativo = new Map([['l1', { window: { pid: () => { janela.pids++; return 3; }, reload: () => { janela.recargas++; return true; } } }]]);
  assert.equal(mem.tick(ativo), false);
  assert.equal(janela.recargas, 0);
  estado.t += HORA_MS;
  const pesada = ambiente({ metricas: () => [{ pid: 3, memory: { workingSetSize: 501 * 1024 } }] });
  pesada.mem.start();
  pesada.estado.t = estado.t;
  assert.equal(pesada.mem.tick(ativo), false);
  assert.equal(janela.recargas, 1);
  assert.deepEqual(pesada.estado.avisos, ['Recarga solicitada: processo de live acima de 500 MB.']);
});

test('recarga bem-sucedida dá carência de 10 min; pid nem é consultado na janela', () => {
  const janela = { pids: 0, recargas: 0 };
  const { mem, estado } = ambiente({ metricas: () => [{ pid: 4, memory: { workingSetSize: 800 * 1024 } }] });
  mem.start();
  estado.t += HORA_MS;
  const ativo = new Map([['l1', { window: { pid: () => { janela.pids++; return 4; }, reload: () => { janela.recargas++; return true; } } }]]);
  mem.tick(ativo);
  assert.equal(janela.recargas, 1);
  estado.t += HORA_MS;
  mem.tick(ativo); // em carência
  estado.t += HORA_MS;
  mem.tick(ativo); // ainda em carência
  assert.equal(janela.recargas, 1);
  assert.equal(janela.pids, 1); // pid não é consultado durante a carência
  estado.t = 1000 + HORA_MS + CARENCIA; // carência vencida (until <= agora)
  mem.tick(ativo);
  assert.equal(janela.recargas, 2);
});

test('reload recusado não gera carência: tenta de novo no próximo ciclo', () => {
  let tentativas = 0;
  const { mem, estado } = ambiente({ metricas: () => [{ pid: 5, memory: { workingSetSize: 700 * 1024 } }] });
  mem.start();
  estado.t += HORA_MS;
  const ativo = new Map([['l1', { window: { pid: () => 5, reload: () => { tentativas++; return false; } } }]]);
  mem.tick(ativo);
  estado.t += HORA_MS;
  mem.tick(ativo);
  assert.equal(tentativas, 2);
});

test('lives independentes: a carência de uma não trava a outra', () => {
  const recargas = { a: 0, b: 0 };
  let bPesada = false;
  const { mem, estado } = ambiente({ metricas: () => {
    const lista = [{ pid: 1, memory: { workingSetSize: 600 * 1024 } }];
    if (bPesada) lista.push({ pid: 2, memory: { workingSetSize: 600 * 1024 } });
    return lista;
  } });
  mem.start();
  estado.t += HORA_MS;
  const ativo = new Map([
    ['a', { window: { pid: () => 1, reload: () => { recargas.a++; return true; } } }],
    ['b', { window: { pid: () => 2, reload: () => { recargas.b++; return true; } } }],
  ]);
  mem.tick(ativo); // só a está pesada: recarrega e ganha carência própria
  assert.deepEqual(recargas, { a: 1, b: 0 });
  bPesada = true;
  estado.t += HORA_MS;
  mem.tick(ativo); // b recarrega agora; a segue em carência (pid nem consultado)
  assert.deepEqual(recargas, { a: 1, b: 1 });
});

test('plataforma win32 lê do mapa privado; sem valor não recarrega', () => {
  const metrica = { pid: 8 };
  let recargas = 0;
  const ativo = new Map([['l1', { window: { pid: () => 8, reload: () => { recargas++; return true; } } }]]);
  const privado = new Map([[metrica, 600]]);
  const { mem, estado } = ambiente({ metricas: () => [metrica] });
  const win = createLivesMemory({ os: { totalmem: () => 10000, freemem: () => 9000 }, metrics: () => [metrica], platform: 'win32', privateSet: privado, now: () => estado.t, warn: () => {} });
  win.start();
  estado.t += HORA_MS;
  assert.equal(win.tick(ativo), false);
  assert.equal(recargas, 1);
  const semMapa = createLivesMemory({ os: { totalmem: () => 10000, freemem: () => 9000 }, metrics: () => [metrica], platform: 'win32', privateSet: undefined, now: () => estado.t, warn: () => {} });
  semMapa.start();
  estado.t += HORA_MS;
  assert.equal(semMapa.tick(ativo), false);
  assert.equal(recargas, 1); // sem leitura de memória não há recarga
});

test('reset zera o estado; start volta a agendar, checar e avisar', () => {
  const { mem, estado } = ambiente({ total: 1000, free: 100 }); // 90%
  mem.start();
  estado.t += HORA_MS; // primeiro aviso em t = 1000 + 30.000
  assert.equal(mem.tick(new Map()), true);
  assert.equal(mem.warning(), true);
  mem.reset();
  assert.equal(mem.warning(), false);
  estado.t += HORA_MS * 5;
  assert.equal(mem.tick(new Map()), false); // sem start, não roda mais
  mem.start(); // re-agenda 30 s à frente
  assert.equal(mem.tick(new Map()), false); // dentro do novo agendamento: nada
  estado.t += HORA_MS;
  assert.equal(mem.tick(new Map()), true); // voltou a checar: alerta volta como mudança
  assert.equal(mem.warning(), true);
  estado.t = 1000 + HORA_MS + CARENCIA; // exatamente a carência do PRIMEIRO aviso
  assert.equal(mem.tick(new Map()), false);
  assert.equal(estado.avisos.length, 2); // o aviso de memória também volta após a carência
});
