// Gera tests/fixtures/update-marker.json rodando o JS original. Cenários com disco de mentira.
const { gravar } = require('./gerar-comum.cjs');
const { createUpdateMarker } = require('../../../../src/update-marker');

function fakeFs({ inicial = {}, falhaEscrita = false, falhaLeitura = false, falhaRemocao = false } = {}) {
  const disco = { ...inicial };
  const chamadas = [];
  return {
    disco, chamadas,
    fs: {
      writeFileSync: (arquivo, dados) => {
        chamadas.push(['escrever', arquivo, dados]);
        if (falhaEscrita) throw Error('ENOSPC');
        disco[arquivo] = dados;
      },
      readFileSync: arquivo => {
        chamadas.push(['ler', arquivo]);
        if (falhaLeitura) throw Error('ENOENT');
        if (!(arquivo in disco)) throw Object.assign(Error('ENOENT'), { code: 'ENOENT' });
        return disco[arquivo];
      },
      rmSync: arquivo => {
        chamadas.push(['remover', arquivo]);
        if (falhaRemocao) throw Error('EACCES');
        delete disco[arquivo];
      }
    }
  };
}

const ARQUIVO = 'marca.json';
const cenarios = [];
const versoes = ['1.3.0', '0.4.0-beta.2', '', ' ', '0', null, 0, 42, true, false, {}, [], ['1.3.0'], { v: '1.3.0' }, 1.5,
  '𝕏.0.0', 'texto', '{"version":"1.3.0"}'];
for (const versao of versoes) {
  const env = fakeFs();
  const inicial = { ...env.disco };
  const marker = createUpdateMarker({ file: ARQUIVO, fs: env.fs, now: () => 1 });
  const resultado = marker.mark(versao);
  cenarios.push({ nome: 'marcar ' + JSON.stringify(versao), agora: 1, ops: [{ op: 'marcar', versao }],
    resultados: [resultado], inicial, disco: { ...env.disco }, chamadas: env.chamadas });
}

// Agora em variações: 0, fracionário, grande, NaN (vira null no JSON) e ausente (chave sai).
for (const agora of [0, 1.5, 1766123456789, 'NaN', 'indefinido']) {
  const env = fakeFs();
  const inicial = { ...env.disco };
  const real = agora === 'NaN' ? Number('NaN') : agora === 'indefinido' ? undefined : agora;
  const marker = createUpdateMarker({ file: ARQUIVO, fs: env.fs, now: () => real });
  const resultados = [marker.mark('1.3.0'), marker.consume()];
  cenarios.push({ nome: 'agora ' + JSON.stringify(agora),
    agora: agora === 'indefinido' ? 'indefinido' : (agora === 'NaN' ? 'NaN' : agora),
    ops: [{ op: 'marcar', versao: '1.3.0' }, { op: 'consumir' }],
    resultados, inicial, disco: { ...env.disco }, chamadas: env.chamadas });
}

// Consumir: arquivo ausente, quebrado, sem versão, versões estranhas e duplicadas.
const conteudos = ['{"version":"1.3.0","at":1766123456789}', '{"version":"","at":1}', '{"at":5}', '{"version":42}',
  '{"version":null}', '{"version":true}', '{"version":["1.3.0"]}', '{"version":{"x":1}}', '"1.3.0"', '42', 'null', 'true',
  '[]', '[1,2]', '{"version":"1.3.0","version":"2.0.0"}', '{"__proto__":{"x":1},"version":"3.0.0"}',
  '  {"version":"9.9.9"}  ', '{"versão":"1.3.0"}', '{ "version" : "com espacos" }', '{ versão quebrada', '', '   ',
  '{"version":"é texto com acento"}', '{"version":"𝕏"}', '"[object Object]"',
  '{"version":"0"}', '{"version":"false"}', '{"version":"1.3.0","extra":{"profundo":[1,2,{"x":null}]}}',
  '{"version":1e2}', '{"version":-0}', '{"version":true,"at":null}'];
for (const conteudo of conteudos) {
  const env = fakeFs({ inicial: { [ARQUIVO]: conteudo } });
  const inicial = { ...env.disco };
  const marker = createUpdateMarker({ file: ARQUIVO, fs: env.fs, now: () => 1 });
  const resultados = [marker.consume(), marker.consume()];
  cenarios.push({ nome: 'consumir ' + JSON.stringify(conteudo), agora: 1,
    ops: [{ op: 'consumir' }, { op: 'consumir' }],
    resultados, inicial, disco: { ...env.disco }, chamadas: env.chamadas });
}

// Sequências: marcar e consumir; duas marcas; falhas de disco em cada operação.
const sequencias = [
  { nome: 'marcar e consumir', ops: [{ op: 'marcar', versao: '1.3.0' }, { op: 'consumir' }, { op: 'consumir' }] },
  { nome: 'duas marcas', ops: [{ op: 'marcar', versao: '1.3.0' }, { op: 'marcar', versao: '2.0.0' }, { op: 'consumir' }] },
  { nome: 'marca inválida não suja o disco', ops: [{ op: 'marcar', versao: 42 }, { op: 'marcar', versao: '' }, { op: 'consumir' }] },
  { nome: 'falha de escrita', falhaEscrita: true, ops: [{ op: 'marcar', versao: '1.3.0' }, { op: 'consumir' }] },
  { nome: 'falha de leitura', falhaLeitura: true, ops: [{ op: 'consumir' }, { op: 'consumir' }] },
  { nome: 'falha de remoção', falhaRemocao: true, ops: [{ op: 'marcar', versao: '1.3.0' }, { op: 'consumir' }, { op: 'consumir' }] },
  { nome: 'quebrado sai do caminho', inicial: { [ARQUIVO]: '{ quebrado' }, ops: [{ op: 'consumir' }, { op: 'marcar', versao: '2.0.0' }, { op: 'consumir' }] }
];
for (const s of sequencias) {
  const env = fakeFs({ inicial: s.inicial, falhaEscrita: s.falhaEscrita, falhaLeitura: s.falhaLeitura, falhaRemocao: s.falhaRemocao });
  const inicial = { ...env.disco };
  const marker = createUpdateMarker({ file: ARQUIVO, fs: env.fs, now: () => 7 });
  const resultados = [];
  for (const passo of s.ops) {
    if (passo.op === 'marcar') resultados.push(marker.mark(passo.versao));
    else resultados.push(marker.consume());
  }
  cenarios.push({ nome: s.nome, agora: 7, ops: s.ops, resultados, inicial, disco: { ...env.disco },
    falhaEscrita: !!s.falhaEscrita, falhaLeitura: !!s.falhaLeitura, falhaRemocao: !!s.falhaRemocao, chamadas: env.chamadas });
}

gravar('update-marker', { cenarios });
