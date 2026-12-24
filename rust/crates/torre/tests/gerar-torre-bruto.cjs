'use strict';
// Gera tests/fixtures/torre_escolha_bruto.json com literais JSON BRUTOS.
// Aqui está o que `JSON.stringify` não guarda: o texto original de decimais
// longos. A fixture já existente grava `entrada` normalizada, então um id como
// 3.00000000000000023 viraria 3.0000000000000004 e não provaria a leitura.
// O Rust precisa ler estes literais com o mesmo arredondamento do JSON.parse.
const fs = require('node:fs');
const path = require('node:path');
const { decidir } = require('../../../../src/torre-escolha');

const brutos = [
  // Caso da revisão: o JSON.parse do Node lê 3.0000000000000004 (não inteiro).
  '{"tipoAndar":"comum","equipe":[{"id":3.00000000000000023,"hp":1,"hpMax":1,"caido":false}]}',
  // Logo acima do meio entre 3 e o próximo double; o mesmo arredondamento.
  '{"tipoAndar":"comum","equipe":[{"id":3.00000000000000024,"hp":1,"hpMax":1,"caido":false}]}',
  // Logo abaixo do meio: ainda é 3 e o id seguro continua válido.
  '{"tipoAndar":"comum","equipe":[{"id":3.00000000000000022,"hp":100,"hpMax":100,"caido":false}]}',
  // Mesmo valor do caso da revisão em notação com expoente.
  '{"tipoAndar":"comum","equipe":[{"id":30.0000000000000023e-1,"hp":1,"hpMax":1,"caido":false}]}',
  // Outros tamanhos: o literal é um não inteiro no Node, não um id aceito.
  '{"tipoAndar":"comum","equipe":[{"id":100.00000000000001,"hp":100,"hpMax":100,"caido":false}]}',
  '{"tipoAndar":"comum","equipe":[{"id":1000.0000000000001,"hp":100,"hpMax":100,"caido":false}]}',
  '{"tipoAndar":"comum","equipe":[{"id":12345.000000000001,"hp":100,"hpMax":100,"caido":false}]}',
  // Abaixo do meio entre 3 e o double anterior: o Node lê 3 e aceita.
  '{"tipoAndar":"comum","equipe":[{"id":2.99999999999999978,"hp":100,"hpMax":100,"caido":false}]}',
  // Inteiro escrito com casa decimal: continua válido.
  '{"tipoAndar":"comum","equipe":[{"id":4.0,"hp":100,"hpMax":100,"caido":false}]}',
  // Id grande seguro com ".0": precisa continuar igual a 9007199254740991
  // para casar com o principalId e voltar como alvoId (não 9007199254740990).
  '{"tipoAndar":"chefe","principalId":9007199254740991,"equipe":[{"id":9007199254740991.0,"hp":0,"hpMax":100,"caido":true,"temAoE":false},{"id":2,"hp":0,"hpMax":100,"caido":true,"temAoE":false},{"id":99,"hp":100,"hpMax":100,"caido":false,"temAoE":true},{"id":98,"hp":100,"hpMax":100,"caido":false,"temAoE":true}]}',
  // principalId com decimal longo não casa com o id 3; sobra o menor id, 2.
  '{"tipoAndar":"chefe","principalId":3.00000000000000023,"equipe":[{"id":3,"hp":0,"hpMax":100,"caido":true,"temAoE":false,"poder":10},{"id":2,"hp":0,"hpMax":100,"caido":true,"temAoE":false,"poder":10},{"id":99,"hp":100,"hpMax":100,"caido":false,"temAoE":true},{"id":98,"hp":100,"hpMax":100,"caido":false,"temAoE":true}]}',
  // hpMax não inteiro deixa a média abaixo de 100 (defesa com limiar 100).
  '{"tipoAndar":"comum","equipe":[{"id":1,"hp":100,"hpMax":100.00000000000001,"caido":false}],"politica":{"limiarDefesaPct":100,"vivosMinimosParaAoE":3}}',
  // hp um pouco acima do hpMax: inválido no Node, não um dano.
  '{"tipoAndar":"comum","equipe":[{"id":1,"hp":100.00000000000001,"hpMax":100,"caido":false}]}'
];

const casos = brutos.map(entrada => ({ entrada, saida: decidir(JSON.parse(entrada)) }));
const fixture = { casos };
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(
  path.join(__dirname, 'fixtures', 'torre_escolha_bruto.json'),
  JSON.stringify(fixture, null, 2) + '\n'
);
console.log(`${casos.length} casos com JSON bruto`);
