'use strict';
// Gera tests/fixtures/hunt_intervalo.json rodando o JS original. Entradas sintéticas.
const fs = require('node:fs');
const path = require('node:path');
const {
  PADRAO, HORA_MS, DIA_MS, INTERVALO_MIN_S, INTERVALO_MAX_S,
  criarEstado, pode, registrarAceite, serializar, desserializar, sanear
} = require('../../../../src/hunt-intervalo');

const T = 1_000_000;
const nulo = v => (v === undefined ? null : v);

const roteiros = [];
function roteiro(nome, passos) {
  let estado = null;
  const saida = [];
  for (const passo of passos) {
    const p = { ...passo, config: passo.config === undefined ? null : passo.config };
    if (p.acao === 'criar') {
      estado = criarEstado();
      p.estado = estado;
    } else if (p.acao === 'aceitar') {
      estado = registrarAceite(estado, p.agora, p.config === null ? undefined : p.config);
      p.estado = estado;
    } else if (p.acao === 'pode') {
      p.saida = pode(estado, p.agora, p.config === null ? undefined : p.config);
    } else if (p.acao === 'serializar') {
      p.saida = serializar(estado);
    } else if (p.acao === 'desserializar') {
      estado = desserializar(p.dados);
      p.estado = estado;
    } else if (p.acao === 'sanear') {
      estado = sanear(p.dados);
      p.estado = estado;
    }
    saida.push(p);
  }
  roteiros.push({ nome, passos: saida });
}

roteiro('intervalo padrão de 600 s, consulta não grava e aceite grava', [
  { acao: 'criar' },
  { acao: 'pode', agora: T },
  { acao: 'serializar' },
  { acao: 'aceitar', agora: T },
  { acao: 'serializar' },
  { acao: 'pode', agora: T + 1 },
  { acao: 'pode', agora: T + 599999 },
  { acao: 'pode', agora: T + 600000 },
  { acao: 'aceitar', agora: T + 600000 },
  { acao: 'pode', agora: T + 1199999 },
  { acao: 'pode', agora: T + 1200000 }
]);

roteiro('teto por hora com janela móvel', [
  { acao: 'criar' },
  { acao: 'pode', agora: 0, config: { tetoHora: 3, tetoDia: 100 } },
  { acao: 'aceitar', agora: 0, config: { tetoHora: 3, tetoDia: 100 } },
  { acao: 'aceitar', agora: 600000, config: { tetoHora: 3, tetoDia: 100 } },
  { acao: 'aceitar', agora: 1200000, config: { tetoHora: 3, tetoDia: 100 } },
  { acao: 'pode', agora: 1800000, config: { tetoHora: 3, tetoDia: 100 } },
  { acao: 'pode', agora: 3599999, config: { tetoHora: 3, tetoDia: 100 } },
  { acao: 'pode', agora: 3600000, config: { tetoHora: 3, tetoDia: 100 } },
  { acao: 'serializar' }
]);

roteiro('teto por dia com intervalo mínimo', [
  { acao: 'criar' },
  { acao: 'aceitar', agora: 0, config: { tetoHora: 100, tetoDia: 2, intervaloMinimo: 120 } },
  { acao: 'aceitar', agora: 120000, config: { tetoHora: 100, tetoDia: 2, intervaloMinimo: 120 } },
  { acao: 'pode', agora: 240000, config: { tetoHora: 100, tetoDia: 2, intervaloMinimo: 120 } },
  { acao: 'pode', agora: DIA_MS - 1, config: { tetoHora: 100, tetoDia: 2, intervaloMinimo: 120 } },
  { acao: 'pode', agora: DIA_MS, config: { tetoHora: 100, tetoDia: 2, intervaloMinimo: 120 } },
  { acao: 'serializar' }
]);

roteiro('relógio para trás não recua carimbo', [
  { acao: 'criar' },
  { acao: 'aceitar', agora: 1000000 },
  { acao: 'pode', agora: 900000 },
  { acao: 'aceitar', agora: 900000 },
  { acao: 'serializar' },
  { acao: 'pode', agora: 1000000 },
  { acao: 'pode', agora: 1600000 }
]);

roteiro('roundtrip JSON e estados saneados no meio', [
  { acao: 'criar' },
  { acao: 'aceitar', agora: 5 },
  { acao: 'aceitar', agora: 100.5 },
  { acao: 'serializar' },
  { acao: 'desserializar', dados: '{"versao":1,"aceitas":[300,"x",null,-1,100,300]}' },
  { acao: 'pode', agora: 301 },
  { acao: 'serializar' },
  { acao: 'desserializar', dados: 'não é json' },
  { acao: 'serializar' },
  { acao: 'sanear', dados: { aceitas: [5, 1, 5, 3] } },
  { acao: 'serializar' }
]);

// --- sanear ---
const saneares = [];
const estadosSujos = [
  null, undefined, 'x', 5, true, [], [1, 2], {}, { aceitas: null }, { aceitas: 'x' }, { aceitas: {} },
  { aceitas: [300, 'x', 'NaN', 'Infinity', -1, null, 100, 300] },
  { aceitas: [1.5, 0.25, 1.5] },
  { aceitas: [0, -0, 253402300799000, 253402300799001] },
  { aceitas: Array.from({ length: 5000 }, (_, i) => i + 1) },
  { aceitas: [...Array.from({ length: 2003 }, (_, i) => i), 'x', 'y'] },
  { aceitas: [true, false, {}, [], '1', ' 2 '] },
  { versao: 99, extra: true, aceitas: [7, 3] }
];
for (const entrada of estadosSujos) saneares.push({ entrada: nulo(entrada), saida: sanear(entrada) });

// --- pode ---
const potes = [];
const estadosPode = [
  null, undefined, {}, 'x', [], { aceitas: 'x' },
  { versao: 1, aceitas: [] },
  { versao: 1, aceitas: [0] },
  { versao: 1, aceitas: [0, 600000, 1200000] },
  { versao: 1, aceitas: [0, 600000, 1200000, 1800000] },
  { versao: 1, aceitas: [0, 100, 200, 300] },
  { versao: 1, aceitas: [0, 600000] },
  { versao: 1, aceitas: [5000000] },
  { versao: 1, aceitas: [300, 'x', 100, null, -1] },
  { versao: 1, aceitas: [1.5, 2.5] },
  { versao: 1, aceitas: [0, 300000000] }
];
const agoras = [T, 0, 1, 599999, 600000, 1199999, 1200000, 1800000, 3599999, 3600000, 5000000, 5600000,
  DIA_MS - 1, DIA_MS, -1, 253402300799000, 253402300799001, '1', null, true, {}, [], 1.5, 1e20];
const configs = [
  null, {}, { tetoHora: 3, tetoDia: 100 }, { tetoHora: 100, tetoDia: 2, intervaloMinimo: 120 },
  { tetoHora: 1, tetoDia: 100, intervaloMinimo: 120 }, { tetoHora: 0 }, { tetoDia: 0 },
  { tetoHora: -5, tetoDia: -5 }, { tetoHora: 9999, tetoDia: 99999 },
  { intervaloMinimo: 1 }, { intervaloMinimo: 999999 }, { intervaloMinimo: 600.5, tetoHora: 2, tetoDia: 2 },
  { intervaloMinimo: 120.25, tetoHora: 100, tetoDia: 100 }, { tetoHora: '3', tetoDia: 'x', intervaloMinimo: '600' },
  { tetoHora: 1.5, tetoDia: 2.5, intervaloMinimo: null }, [], 'x', 1, true
];
for (const estado of estadosPode) {
  for (const agora of agoras) {
    potes.push({ estado: nulo(estado), agora: nulo(agora), config: null, saida: pode(estado, agora) });
  }
}
for (const config of configs) {
  for (const estado of [null, { versao: 1, aceitas: [] }, { versao: 1, aceitas: [0, 600000, 1200000] }]) {
    for (const agora of [T, 1800000, 3599999, 3600000, DIA_MS]) {
      potes.push({ estado: nulo(estado), agora, config, saida: pode(estado, agora, config) });
    }
  }
}

// --- registrarAceite ---
const aceites = [];
const estadosAceite = [
  null, undefined, {}, 'x', [], { aceitas: 'x' },
  { versao: 1, aceitas: [] },
  { versao: 1, aceitas: [0] },
  { versao: 1, aceitas: [0, 100] },
  { versao: 1, aceitas: [1000000] },
  { versao: 1, aceitas: [0, 86400000 - 1] },
  { versao: 1, aceitas: [0, 86400000 - 1, 'x', null] },
  { versao: 1, aceitas: [300, 100, 300] },
  { versao: 1, aceitas: Array.from({ length: 2000 }, (_, i) => i + 1) },
  { versao: 1, aceitas: Array.from({ length: 2001 }, (_, i) => i) }
];
const agorasAceite = [0, 50_000, T, 900_000, 1_000_000, 1_100_000, 86_400_000, 86_400_001,
  1_500_000, 1.5, 253402300799000, 253402300799001, -1, '1', null, true, {}, []];
const configsAceite = [null, {}, { tetoHora: 0 }, { intervaloMinimo: 1 }, 'x', [], 1];
for (const estado of estadosAceite) {
  for (const agora of [0, T, 900_000, 1_000_000, 86_400_000, 1.5, 253402300799001, -1, '1', null]) {
    aceites.push({ estado: nulo(estado), agora: nulo(agora), config: null, saida: registrarAceite(estado, agora) });
  }
}
for (const config of configsAceite) {
  for (const agora of [0, T, 86_400_000]) {
    aceites.push({ estado: { versao: 1, aceitas: [0, 100] }, agora, config, saida: registrarAceite({ versao: 1, aceitas: [0, 100] }, agora, config) });
  }
}

// --- serializar ---
const serializares = [];
const estadosSerializar = [
  null, undefined, {}, 'x', [], { aceitas: [5, 1, 5, 3] },
  { versao: 1, aceitas: [0, 100, 100, 300] },
  { versao: 1, aceitas: [-0, 0.0000001, 1e-7, 1.5, 10000000000000000, 253402300799000] },
  { versao: 1, aceitas: [1e21, 5] },
  { versao: 1, aceitas: Array.from({ length: 2005 }, (_, i) => i) }
];
for (const estado of estadosSerializar) serializares.push({ estado: nulo(estado), saida: serializar(estado) });

// --- desserializar ---
const desserializares = [];
const dados = [
  null, undefined, 0, 1, true, 'x', {}, [], [1, 2],
  'null', '1', '"x"', '[]', '{}', '{', 'não é json', '', ' ', '01', 'NaN',
  '{"versao":1,"aceitas":[300,"x",null,-1,100,300]}',
  '{"versao":1,"aceitas":[1.5,0.25,1.5]}',
  '{"aceitas":[7,3,5]}',
  '{"aceitas":"x"}',
  'x'.repeat(200001),
  (' '.repeat(200000 - '{}'.length) + '{}'),
  (' '.repeat(200001 - '{}'.length) + '{}'),
  { versao: 1, aceitas: [9, 4] }
];
for (const dado of dados) desserializares.push({ dados: nulo(dado), saida: desserializar(dado) });

const fixture = {
  constantes: { PADRAO, HORA_MS, DIA_MS, INTERVALO_MIN_S, INTERVALO_MAX_S },
  roteiros, sanear: saneares, pode: potes, registrarAceite: aceites,
  serializar: serializares, desserializar: desserializares
};
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures', 'hunt_intervalo.json'), JSON.stringify(fixture) + '\n');
console.log(JSON.stringify({
  roteiros: roteiros.length,
  sanear: saneares.length,
  pode: potes.length,
  registrarAceite: aceites.length,
  serializar: serializares.length,
  desserializar: desserializares.length
}));
