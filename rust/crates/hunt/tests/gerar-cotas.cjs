'use strict';
// Gera tests/fixtures/hunt_cotas.json rodando o JS original. Entradas sintéticas.
const fs = require('node:fs');
const path = require('node:path');
const {
  OBJETIVOS, DIA_MS, LACUNA_MAX_MS, estadoInicial, registrar, restante,
  escolherObjetivo, serializar, desserializar, sanear
} = require('../../../../src/hunt-cotas');

const T = Date.parse('2026-12-18T21:10:00Z'); // 18:10 de Brasília, dia 2026-12-18
const VIRADA = Date.parse('2026-12-18T21:00:00Z'); // 18:00 em ponto
const T0 = Date.parse('2026-12-18T20:30:00Z'); // 17:30, ainda dia 2026-12-17

const roteiros = [];
function roteiro(nome, passos) {
  let estado = null;
  const saida = [];
  for (const passo of passos) {
    const p = { ...passo, config: passo.config === undefined ? null : passo.config };
    if (p.acao === 'inicial') {
      estado = estadoInicial(p.agora, p.config === null ? undefined : p.config);
      p.estado = estado;
    } else if (p.acao === 'registrar') {
      estado = registrar(estado, p.amostra, p.config === null ? undefined : p.config);
      p.estado = estado;
    } else if (p.acao === 'restante') {
      p.saida = restante(estado);
    } else if (p.acao === 'escolher') {
      p.saida = escolherObjetivo(estado);
    } else if (p.acao === 'serializar') {
      p.saida = serializar(estado);
    } else if (p.acao === 'desserializar') {
      estado = desserializar(p.dados);
      p.estado = estado;
    }
    saida.push(p);
  }
  roteiros.push({ nome, passos: saida });
}

roteiro('dia normal, lacuna, virada e virada configurada', [
  { acao: 'inicial', agora: T0, config: null },
  { acao: 'registrar', amostra: { agora: T0, objetivo: 'farm' } },
  { acao: 'registrar', amostra: { agora: T0 + 60000, objetivo: 'farm' } },
  { acao: 'registrar', amostra: { agora: T0 + 360000, objetivo: 'farm' } },
  { acao: 'registrar', amostra: { agora: T0 + 661000, objetivo: 'farm' } },
  { acao: 'restante' },
  { acao: 'escolher' },
  { acao: 'serializar' },
  { acao: 'registrar', amostra: { agora: VIRADA + 30000, objetivo: 'farm' } },
  { acao: 'registrar', amostra: { agora: VIRADA + 90000, objetivo: 'ouro' } },
  { acao: 'restante' },
  { acao: 'escolher' },
  { acao: 'serializar' },
  { acao: 'registrar', amostra: { agora: VIRADA + 120000, objetivo: 'outro' } },
  { acao: 'restante' },
  { acao: 'escolher' }
]);

roteiro('relógio para trás e amostra desconhecida', [
  { acao: 'inicial', agora: T, config: null },
  { acao: 'registrar', amostra: { agora: T + 10000, objetivo: 'farm' } },
  { acao: 'registrar', amostra: { agora: T + 20000, objetivo: 'farm' } },
  { acao: 'registrar', amostra: { agora: T, objetivo: 'farm' } },
  { acao: 'restante' },
  { acao: 'registrar', amostra: { agora: T + 5000, objetivo: 'farm' } },
  { acao: 'registrar', amostra: { agora: T + 65000, objetivo: 'outro' } },
  { acao: 'registrar', amostra: { agora: T + 125000, objetivo: 'farm' } },
  { acao: 'restante' },
  { acao: 'escolher' },
  { acao: 'serializar' }
]);

roteiro('virada às 06:00 com fuso -300', [
  { acao: 'inicial', agora: Date.parse('2026-12-18T10:59:59Z'), config: { viradaHora: 6, viradaMinuto: 0, fusoMinutos: -300 } },
  { acao: 'registrar', amostra: { agora: Date.parse('2026-12-18T10:59:59Z') + 1000, objetivo: 'shiny' }, config: { viradaHora: 6, viradaMinuto: 0, fusoMinutos: -300 } },
  { acao: 'registrar', amostra: { agora: Date.parse('2026-12-18T10:59:59Z') + 60000, objetivo: 'shiny' }, config: { viradaHora: 6, viradaMinuto: 0, fusoMinutos: -300 } },
  { acao: 'restante' },
  { acao: 'serializar' }
]);

roteiro('desserializar no meio do roteiro e continuar', [
  { acao: 'inicial', agora: T, config: null },
  { acao: 'serializar' },
  { acao: 'desserializar', dados: JSON.stringify({ versao: 1, dia: '2026-12-18', acumulado: { farm: 3600000, ouro: 60000, shiny: 0, xp: 0 }, ultimaAmostra: T - 1000, ultimoObjetivo: 'farm' }) },
  { acao: 'registrar', amostra: { agora: T, objetivo: 'farm' } },
  { acao: 'restante' },
  { acao: 'escolher' },
  { acao: 'serializar' }
]);

// --- estadoInicial ---
const iniciais = [];
const agoras = [T, 0, 1.5, -1, T + 0.75, 253402300799000, 253402300799001, 'T', null, true, {}, []];
const datas = [
  '2026-12-18T10:59:59Z', '2026-12-18T11:00:00Z', '2026-12-31T23:59:59Z', '2027-01-01T00:00:00Z',
  '2024-02-29T12:00:00Z', '2023-03-01T02:59:59Z', '2023-03-01T03:00:00Z', '1970-01-01T00:00:00Z',
  '9999-12-31T23:59:59Z'
];
const configs = [
  null, {}, { viradaHora: 0, viradaMinuto: 0, fusoMinutos: 0 },
  { viradaHora: 6, viradaMinuto: 0, fusoMinutos: -300 },
  { viradaHora: 6, viradaMinuto: 30, fusoMinutos: -300 },
  { viradaHora: 23, viradaMinuto: 59, fusoMinutos: 840 },
  { viradaHora: 18, viradaMinuto: 0, fusoMinutos: -180 },
  { viradaHora: -5, viradaMinuto: 100, fusoMinutos: -9999 },
  { viradaHora: 24.5, viradaMinuto: '0', fusoMinutos: 'x' },
  { viradaHora: 1e20, viradaMinuto: -1e20, fusoMinutos: 'x' },
  [], 'x', 1, true
];
for (const agora of agoras) for (const config of configs) {
  iniciais.push({ agora: agora === undefined ? null : agora, config, saida: estadoInicial(agora, config) });
}
for (const data of datas) for (const config of [null, { viradaHora: 0, viradaMinuto: 0, fusoMinutos: 840 }, { viradaHora: 23, viradaMinuto: 59, fusoMinutos: 840 }]) {
  const agora = Date.parse(data);
  iniciais.push({ agora, config, saida: estadoInicial(agora, config) });
}
// --- sanear ---
const saneares = [];
const estadosSujos = [
  null, undefined, 'x', 1, true, [], [1, 2], {},
  { versao: 1, dia: '2026-12-18', acumulado: { farm: 1000, ouro: 0, shiny: 0, xp: 0 }, ultimaAmostra: T - 1000, ultimoObjetivo: 'farm' },
  { dia: '2026-1-1', acumulado: { farm: 1 } },
  { dia: '2026-12-18x', acumulado: { farm: 1 } },
  { dia: '+010000-01', acumulado: { farm: 1 } },
  { dia: 20261218, acumulado: { farm: 1 } },
  { dia: '2026-12-18', acumulado: null },
  { dia: '2026-12-18', acumulado: [] },
  { dia: '2026-12-18', acumulado: 'x' },
  { dia: '2026-12-18', acumulado: { farm: 1000.9, ouro: 500.1, shiny: -5, xp: '5' } },
  { dia: '2026-12-18', acumulado: { farm: 90000000, ouro: 10000000, shiny: 5, xp: 5 } },
  { dia: '2026-12-18', acumulado: { farm: 1e308, ouro: 1e308, shiny: 1, xp: 1 } },
  { dia: '2026-12-18', acumulado: { farm: null, ouro: true, shiny: [], xp: {} } },
  { dia: '2026-12-18', acumulado: { farm: 0, ouro: 0.9, shiny: 1.0000001, xp: 86399999.9 } },
  { dia: '2026-12-18', acumulado: { farm: 100, ouro: 200, shiny: 300, xp: 400 }, ultimaAmostra: 0, ultimoObjetivo: 'xp' },
  { dia: '2026-12-18', acumulado: { farm: 100 }, ultimaAmostra: 253402300799000, ultimoObjetivo: 'outro' },
  { dia: '2026-12-18', acumulado: { farm: 100 }, ultimaAmostra: 253402300799001, ultimoObjetivo: null },
  { dia: '2026-12-18', acumulado: { farm: 100 }, ultimaAmostra: -1, ultimoObjetivo: 1 },
  { dia: '2026-12-18', acumulado: { farm: 100 }, ultimaAmostra: 1.5, ultimoObjetivo: 'shiny' },
  { dia: '2026-12-18', acumulado: { farm: 100 }, ultimaAmostra: '10', ultimoObjetivo: [] },
  { versao: 99, extra: true, dia: '2026-12-18', acumulado: { farm: 100 } },
  { dia: '2026-12-18', acumulado: { farm: '1e999', ouro: 1 } },
  { dia: '2026-12-18', acumulado: { farm: 5, ouro: 86400000, shiny: 1, xp: 1 } }
];
for (const entrada of estadosSujos) saneares.push({ entrada: entrada === undefined ? null : entrada, saida: sanear(entrada) });

// --- registrar ---
const registrares = [];
const estadosBase = [
  null, undefined, {}, 'x', [],
  { versao: 1, dia: '2026-12-18', acumulado: { farm: 1000, ouro: 0, shiny: 0, xp: 0 }, ultimaAmostra: T - 1000, ultimoObjetivo: 'farm' },
  { versao: 1, dia: '2026-12-18', acumulado: { farm: 86370000, ouro: 0, shiny: 0, xp: 0 }, ultimaAmostra: T - 1000, ultimoObjetivo: 'farm' },
  { versao: 1, dia: '2026-12-18', acumulado: { farm: 86400000, ouro: 0, shiny: 0, xp: 0 }, ultimaAmostra: T - 1000, ultimoObjetivo: 'farm' },
  { versao: 1, dia: '2026-12-17', acumulado: { farm: 1000, ouro: 0, shiny: 0, xp: 0 }, ultimaAmostra: T - 1000, ultimoObjetivo: 'farm' },
  { versao: 1, dia: '2026-12-18', acumulado: { farm: 0, ouro: 0, shiny: 0, xp: 0 }, ultimaAmostra: null, ultimoObjetivo: null },
  { versao: 1, dia: '2026-12-18', acumulado: { farm: 0, ouro: 0, shiny: 0, xp: 0 }, ultimaAmostra: T + 1000, ultimoObjetivo: null }
];
const amostras = [
  null, undefined, {}, 'x', [],
  { agora: T, objetivo: 'farm' },
  { agora: T + 300000, objetivo: 'ouro' },
  { agora: T + 300001, objetivo: 'shiny' },
  { agora: T - 1, objetivo: 'xp' },
  { agora: T, objetivo: 'outro' },
  { agora: T, objetivo: null },
  { agora: T, objetivo: 5 },
  { agora: T, objetivo: [] },
  { agora: T + 1000.5, objetivo: 'farm' },
  { agora: T, ahora: T + 1000 },
  { agora: -1, objetivo: 'farm' },
  { agora: 'T', objetivo: 'farm' },
  { agora: 253402300799001, objetivo: 'farm' },
  { agora: T + 0.25, objetivo: 'xp' }
];
for (const estado of estadosBase) for (const amostra of amostras) {
  registrares.push({
    estado: estado === undefined ? null : estado,
    amostra: amostra === undefined ? null : amostra,
    config: null,
    saida: registrar(estado, amostra)
  });
}
for (const config of [null, { viradaHora: 0, viradaMinuto: 0, fusoMinutos: 0 }, { viradaHora: 6, viradaMinuto: 0, fusoMinutos: -300 },
  { viradaHora: 23, viradaMinuto: 59, fusoMinutos: 840 }, { viradaHora: -5, viradaMinuto: 100, fusoMinutos: -9999 }, 'x', [], 1, true]) {
  registrares.push({
    estado: { versao: 1, dia: estadoInicial(T, config).dia, acumulado: { farm: 1000, ouro: 0, shiny: 0, xp: 0 }, ultimaAmostra: T - 1000, ultimoObjetivo: 'farm' },
    amostra: { agora: T, objetivo: 'farm' },
    config,
    saida: registrar({ versao: 1, dia: estadoInicial(T, config).dia, acumulado: { farm: 1000, ouro: 0, shiny: 0, xp: 0 }, ultimaAmostra: T - 1000, ultimoObjetivo: 'farm' }, { agora: T, objetivo: 'farm' }, config)
  });
}

// --- restante / escolherObjetivo ---
const restantes = [];
const escolhas = [];
const estadosLeitura = [
  null, undefined, {}, 'x', [],
  { dia: '2026-12-18', acumulado: { farm: 3600000, ouro: 60000 } },
  { dia: '2026-12-18', acumulado: { farm: 100, ouro: 200, shiny: 300, xp: 50 } },
  { dia: '2026-12-18', acumulado: { farm: 3600000, ouro: 3600000, shiny: 3600000, xp: 3600000 } },
  { dia: '2026-12-18', acumulado: { farm: 86400000, ouro: 0, shiny: 0, xp: 0 } },
  { dia: '2026-12-18', acumulado: { farm: 90000000, ouro: 10000000, shiny: 5, xp: 5 } },
  { dia: '2026-12-18', acumulado: { farm: 86399999.5 } }
];
for (const estado of estadosLeitura) {
  restantes.push({ estado: estado === undefined ? null : estado, saida: restante(estado) });
  escolhas.push({ estado: estado === undefined ? null : estado, saida: escolherObjetivo(estado) });
}

// --- serializar ---
const serializares = [];
const estadosSerializar = [
  null, undefined, {}, 'x', [],
  { versao: 1, dia: '2026-12-18', acumulado: { farm: 1000, ouro: 2000, shiny: 3000, xp: 4000 }, ultimaAmostra: T - 1000, ultimoObjetivo: 'farm' },
  { dia: '2026-12-18', acumulado: { farm: 1.9, ouro: 0 }, ultimaAmostra: 1.5, ultimoObjetivo: 'xp' },
  { dia: '2026-12-18', acumulado: { farm: 100 }, ultimaAmostra: 0.0000001, ultimoObjetivo: 'shiny' },
  { dia: '2026-12-18', acumulado: { farm: 100 }, ultimaAmostra: 1e21, ultimoObjetivo: 'ouro' },
  { dia: '2026-12-18', acumulado: { farm: 90000000, ouro: 10000000, shiny: 5, xp: 5 }, ultimaAmostra: 253402300799000, ultimoObjetivo: 'xp' },
  { dia: '+010000-01', acumulado: { farm: 1 }, ultimaAmostra: 1, ultimoObjetivo: 'farm' },
  { dia: '2026-12-18', acumulado: { farm: 1e308 } },
  { dia: '2026-12-18', acumulado: { farm: '1e999' } }
];
for (const estado of estadosSerializar) serializares.push({ estado: estado === undefined ? null : estado, saida: serializar(estado) });
// Estado fracionário vindo de registrar (acumulado com fração)
{
  const baseEstado = { versao: 1, dia: '2026-12-18', acumulado: { farm: 0, ouro: 0, shiny: 0, xp: 0 }, ultimaAmostra: T + 0.25, ultimoObjetivo: 'xp' };
  const amostra = { agora: T + 100.75, objetivo: 'xp' };
  const estado = registrar(baseEstado, amostra);
  serializares.push({ estado, saida: serializar(estado) });
  restantes.push({ estado, saida: restante(estado) });
  escolhas.push({ estado, saida: escolherObjetivo(estado) });
}

// --- desserializar ---
const desserializares = [];
const dados = [
  null, undefined, 0, 1, true, 'x', {}, [], [1, 2],
  'null', '1', '"x"', '[]', '{}', '{', 'não é json', '', ' ', '01', 'NaN',
  JSON.stringify({ versao: 1, dia: '2026-12-18', acumulado: { farm: 1000, ouro: 0, shiny: 0, xp: 0 }, ultimaAmostra: T - 1000, ultimoObjetivo: 'farm' }),
  JSON.stringify({ dia: '2026-12-18', acumulado: { farm: 100.9, ouro: 90000000, shiny: -1, xp: '5' }, ultimaAmostra: 'x', ultimoObjetivo: 'outro' }),
  JSON.stringify({ dia: '2026-12-18', acumulado: { farm: '1e999' } }),
  'x'.repeat(100001),
  (' '.repeat(100000 - '{}'.length) + '{}'),
  (' '.repeat(100001 - '{}'.length) + '{}'),
  { versao: 1, dia: '2026-12-18', acumulado: { farm: 1000 }, ultimaAmostra: T, ultimoObjetivo: 'xp' }
];
for (const dado of dados) desserializares.push({ dados: dado === undefined ? null : dado, saida: desserializar(dado) });

const fixture = {
  constantes: { OBJETIVOS, DIA_MS, LACUNA_MAX_MS },
  roteiros, estadoInicial: iniciais, sanear: saneares, registrar: registrares,
  restante: restantes, escolherObjetivo: escolhas, serializar: serializares,
  desserializar: desserializares
};
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures', 'hunt_cotas.json'), JSON.stringify(fixture) + '\n');
console.log(JSON.stringify({
  roteiros: roteiros.length,
  estadoInicial: iniciais.length,
  sanear: saneares.length,
  registrar: registrares.length,
  restante: restantes.length,
  escolherObjetivo: escolhas.length,
  serializar: serializares.length,
  desserializar: desserializares.length
}));
