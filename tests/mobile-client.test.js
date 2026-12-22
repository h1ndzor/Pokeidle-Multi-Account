'use strict';
// Cliente assinado da PWA do celular (contrato MOBILE-AUTH-V1):
// pareamento P-256 com chave privada não exportável, desafio de uso único,
// assinatura ECDSA/SHA-256 (IEEE P1363), erros genéricos e descarte de dados.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const { createMobileAuth } = require('../src/mobile-auth.js');
const MobileClient = require('../src/mobile-web/client.js');
const app = require('../src/mobile-web/app.js');
const four = require('./fixtures/mobile/four.json');
const detail = require('./fixtures/mobile/detail.json');

const ORIGEM = 'https://pokeidle.test.ts.net';
const DIR = path.join(__dirname, '..', 'src', 'mobile-web');
const clone = valor => structuredClone(valor);
const pausa = ms => new Promise(resolve => setTimeout(resolve, ms));

// ---- servidor falso: usa o mobile-auth.js real para validar assinaturas ----

function criarServidor(opcoes) {
  opcoes = opcoes || {};
  const relogio = opcoes.now || (() => Date.now());
  const cotaPorMinuto = typeof opcoes.cotaPorMinuto === 'number' ? opcoes.cotaPorMinuto : 0;
  const auth = createMobileAuth({
    origin: ORIGEM,
    now: relogio,
    monotonic: opcoes.monotonic || (() => performance.now())
  });
  const pedidos = [];
  const registrosCota = [];
  let estouros = 0;
  let snapshotAtual = clone(opcoes.snapshot || four);
  let forcar = null;

  function abrirCodigo() {
    const aberto = auth.openPair();
    assert.ok(aberto && /^[0-9]{8}$/.test(aberto.code));
    return aberto.code;
  }

  function tratar(caminho, corpo) {
    if (forcar) {
      const forjada = forcar(caminho, corpo);
      if (forjada) return forjada;
    }
    if (caminho === '/api/v1/pair') return auth.pair(ORIGEM, corpo);
    if (caminho === '/api/v1/challenge') return auth.challenge(ORIGEM, corpo);
    if (caminho === '/api/v1/snapshot') {
      const verificado = auth.verify(ORIGEM, corpo);
      if (verificado.status !== 200) return verificado;
      if (typeof verificado.current === 'function' && !verificado.current()) {
        return { status: 401, body: { error: 'denied' } };
      }
      return { status: 200, body: verificado.locked ? { locked: true } : clone(snapshotAtual) };
    }
    return { status: 404, body: { error: 'denied' } };
  }

  function transporte(caminho, init) {
    const corpo = JSON.parse(init.body);
    const quando = relogio();
    pedidos.push({ caminho, init, corpo, quando });
    if (cotaPorMinuto && (caminho === '/api/v1/challenge' || caminho === '/api/v1/snapshot')) {
      while (registrosCota.length && quando - registrosCota[0] >= 60000) registrosCota.shift();
      if (registrosCota.length >= cotaPorMinuto) {
        estouros++;
        const retry = Math.max(1, Math.ceil((registrosCota[0] + 60000 - quando) / 1000));
        return Promise.resolve({
          status: 429,
          headers: { get(nome) { return nome === 'Retry-After' ? String(retry) : null; } },
          json() { return Promise.resolve({ error: 'denied' }); }
        });
      }
      registrosCota.push(quando);
    }
    const resposta = tratar(caminho, corpo);
    return Promise.resolve({
      status: resposta.status,
      headers: {
        get(nome) {
          if (!resposta.headers) return null;
          const valor = resposta.headers[nome] !== undefined
            ? resposta.headers[nome]
            : resposta.headers[nome.toLowerCase()];
          return valor === undefined ? null : String(valor);
        }
      },
      json() { return Promise.resolve(clone(resposta.body)); }
    });
  }

  return {
    auth,
    pedidos,
    get estouros() { return estouros; },
    transporte,
    abrirCodigo,
    definirSnapshot(valor) { snapshotAtual = clone(valor); },
    forcar(fn) { forcar = fn; },
    corpoDoSnapshot() { return snapshotAtual; }
  };
}

// ---- armazenamento falso (só identidade) ----

function criarArmazenamento(inicial) {
  const dados = new Map();
  if (inicial) dados.set('identidade', inicial);
  const operacoes = [];
  return {
    dados,
    operacoes,
    async lerIdentidade() {
      operacoes.push('ler');
      return dados.has('identidade') ? dados.get('identidade') : null;
    },
    async salvarIdentidade(identidade) {
      operacoes.push('salvar');
      dados.set('identidade', identidade);
    },
    async apagarIdentidade() {
      operacoes.push('apagar');
      dados.delete('identidade');
    }
  };
}

function criarClienteDeTeste(servidor, extras) {
  extras = extras || {};
  const armazenamento = extras.armazenamento || criarArmazenamento();
  const janela = extras.janela || {};
  const agora = extras.agora || (() => Date.now());
  const cliente = MobileClient.criarCliente({
    origem: ORIGEM,
    subtle: globalThis.crypto.subtle,
    transporte: servidor.transporte,
    armazenamento,
    janela,
    agora,
    intervaloAprovacaoMs: extras.intervaloAprovacaoMs || 5,
    limiteAprovacaoMs: extras.limiteAprovacaoMs || 2000
  });
  return { cliente, armazenamento, janela };
}

// Relógio falso com dormir que avança o tempo virtual na hora.
function criarRelogioFalso(inicio) {
  const relogio = {
    valor: inicio || 1_000_000,
    dormidas: [],
    dormir(ms) {
      relogio.dormidas.push(ms);
      relogio.valor += ms;
      return Promise.resolve();
    }
  };
  return relogio;
}

// Cliente sem sobrescrever o intervalo/limite padrão (6000 ms / 60 s).
function criarClienteDeAprovacao(servidor, extras) {
  extras = extras || {};
  const armazenamento = extras.armazenamento || criarArmazenamento();
  const janela = extras.janela || {};
  const relogio = extras.relogio || criarRelogioFalso();
  const cliente = MobileClient.criarCliente({
    origem: ORIGEM,
    subtle: globalThis.crypto.subtle,
    transporte: servidor.transporte,
    armazenamento,
    janela,
    agora: extras.agora || (() => relogio.valor),
    dormir: extras.dormir || relogio.dormir
  });
  return { cliente, armazenamento, janela, relogio };
}

async function parearAprovado(servidor, extras) {
  const ctx = criarClienteDeTeste(servidor, extras);
  const codigo = servidor.abrirCodigo();
  const inicio = await ctx.cliente.criarPareamento(codigo);
  assert.equal(inicio.estado, 'aguardando');
  assert.equal(servidor.auth.decide(inicio.deviceId, true), true);
  const resultado = await ctx.cliente.aguardarAprovacao({ intervaloMs: 5, limiteMs: 1000 });
  assert.equal(resultado.estado, 'aprovado');
  return Object.assign(ctx, { inicio });
}

// ---- pareamento e leitura felizes, contra mobile-auth real ----

test('pareamento completo: impressão igual, assinatura aceita pelo verificador do Node e fetchSnapshot plugado', async () => {
  const servidor = criarServidor();
  const { cliente, armazenamento, janela } = criarClienteDeTeste(servidor);
  assert.equal(await cliente.iniciar(), false);
  await assert.rejects(() => cliente.lerSnapshot(), erro => erro.code === 'nao-pareado');
  assert.equal(cliente.pareado(), false);

  const codigo = servidor.abrirCodigo();
  let impressaoGerada = null;
  const inicio = await cliente.criarPareamento(codigo, {
    aoGerarChave(info) { impressaoGerada = info.impressao; }
  });
  assert.equal(inicio.estado, 'aguardando');
  assert.match(inicio.impressao, /^[0-9A-F]{4}(?:-[0-9A-F]{4}){3}$/);
  assert.equal(impressaoGerada, inicio.impressao);

  // O servidor pendente guarda o mesmo id e a mesma impressão do DER.
  const pendente = servidor.auth.approval();
  assert.equal(pendente.deviceId, inicio.deviceId);
  assert.equal(pendente.fingerprint, inicio.impressao);
  // Ainda não aprovado: nada persistido; 401 pendente não apaga a chave em RAM.
  assert.equal(armazenamento.dados.size, 0);
  assert.equal(cliente.pareado(), false);

  assert.equal(servidor.auth.decide(inicio.deviceId, true), true);
  const resultado = await cliente.aguardarAprovacao({ intervaloMs: 5, limiteMs: 1000 });
  assert.equal(resultado.estado, 'aprovado');
  assert.deepEqual(resultado.snapshot, four);
  assert.equal(cliente.pareado(), true);
  assert.equal(typeof janela.fetchSnapshot, 'function');

  // Armazenamento guarda SOMENTE a identidade, com os três campos do contrato.
  assert.deepEqual(Array.from(armazenamento.dados.keys()), ['identidade']);
  const identidade = armazenamento.dados.get('identidade');
  assert.deepEqual(Object.keys(identidade).sort(), ['deviceId', 'privateKey', 'publicKey']);
  assert.equal(identidade.deviceId, inicio.deviceId);
  assert.equal(identidade.privateKey.extractable, false, 'chave privada não exportável');
  assert.equal(identidade.privateKey.type, 'private');
  assert.equal(identidade.privateKey.algorithm.name, 'ECDSA');
  assert.equal(identidade.privateKey.algorithm.namedCurve, 'P-256');
  assert.equal(typeof identidade.publicKey, 'string');
  assert.equal(MobileClient.bytesDeB64url(identidade.publicKey, 91).length, 91);

  // exportKey falha para a chave privada (não exportável).
  await assert.rejects(
    () => globalThis.crypto.subtle.exportKey('pkcs8', identidade.privateKey),
    erro => erro.name === 'InvalidAccessError'
  );
  await assert.rejects(
    () => globalThis.crypto.subtle.exportKey('jwk', identidade.privateKey),
    erro => erro.name === 'InvalidAccessError'
  );

  // Leitura via window.fetchSnapshot (plugado pelo cliente).
  const lido = await janela.fetchSnapshot();
  assert.deepEqual(lido, four);

  // Confere a mensagem assinada e o formato IEEE P1363 (64 bytes, 86 chars).
  const ultimoSnapshot = servidor.pedidos.filter(p => p.caminho === '/api/v1/snapshot').pop();
  const corpo = ultimoSnapshot.corpo;
  assert.deepEqual(Object.keys(corpo).sort(), ['deviceId', 'nonce', 'signature']);
  assert.equal(corpo.deviceId, identidade.deviceId);
  assert.match(corpo.signature, /^[A-Za-z0-9_-]{86}$/);
  assert.equal(corpo.nonce.length, 43);
  const mensagem = Buffer.from(
    ['pokeidle-mobile-v1', ORIGEM, identidade.deviceId, 'snapshot', corpo.nonce].join('\n'),
    'utf8'
  );
  const assinatura = Buffer.from(corpo.signature, 'base64url');
  assert.equal(assinatura.length, 64);
  const chavePublica = crypto.createPublicKey({
    key: Buffer.from(identidade.publicKey, 'base64url'), format: 'der', type: 'spki'
  });
  assert.equal(
    crypto.verify('sha256', mensagem, { key: chavePublica, dsaEncoding: 'ieee-p1363' }, assinatura),
    true
  );

  // Todos os pedidos são POST nas rotas fixas; nenhum segredo em URL.
  for (const pedido of servidor.pedidos) {
    assert.equal(pedido.init.method, 'POST');
    assert.equal(pedido.caminho.startsWith('/api/v1/'), true);
    assert.equal(pedido.caminho.includes('?'), false);
    assert.equal(/\b(?:code|deviceId|nonce|signature)=/.test(pedido.caminho), false);
  }
  assert.deepEqual(
    Array.from(new Set(servidor.pedidos.map(p => p.caminho))).sort(),
    ['/api/v1/challenge', '/api/v1/pair', '/api/v1/snapshot']
  );
  const pedidoPair = servidor.pedidos.find(p => p.caminho === '/api/v1/pair');
  assert.deepEqual(Object.keys(pedidoPair.corpo).sort(), ['code', 'publicKey']);
  assert.equal(pedidoPair.corpo.publicKey.length, 122);

  // Depois das leituras, o storage continua só com a identidade.
  assert.deepEqual(Array.from(armazenamento.dados.keys()), ['identidade']);
  assert.deepEqual(Object.keys(armazenamento.dados.get('identidade')).sort(),
    ['deviceId', 'privateKey', 'publicKey']);
});

test('polling de aprovação: espera aprovação que chega depois e respeita cancelamento e limite', async () => {
  // Aprovação chega após alguns ciclos.
  const servidor = criarServidor();
  const ctx = criarClienteDeTeste(servidor);
  const codigo = servidor.abrirCodigo();
  const inicio = await ctx.cliente.criarPareamento(codigo);
  const espera = ctx.cliente.aguardarAprovacao({ intervaloMs: 5, limiteMs: 1000 });
  await pausa(18);
  assert.equal(servidor.auth.decide(inicio.deviceId, true), true);
  const aprovado = await espera;
  assert.equal(aprovado.estado, 'aprovado');
  assert.equal(ctx.cliente.pareado(), true);
  assert.ok(servidor.pedidos.filter(p => p.caminho === '/api/v1/snapshot').length >= 2,
    'fez mais de uma tentativa com novo desafio');

  // Cancelamento: aborta a espera, limpa a pendência e para de pedir.
  const servidor2 = criarServidor();
  const ctx2 = criarClienteDeTeste(servidor2);
  const codigo2 = servidor2.abrirCodigo();
  await ctx2.cliente.criarPareamento(codigo2);
  const controle = new AbortController();
  const esperaCancelada = ctx2.cliente.aguardarAprovacao({
    intervaloMs: 5, limiteMs: 1000, sinal: controle.signal
  });
  await pausa(18);
  controle.abort();
  const cancelado = await esperaCancelada;
  assert.equal(cancelado.estado, 'cancelado');
  assert.equal(ctx2.cliente.pareado(), false);
  assert.equal(ctx2.armazenamento.dados.size, 0);
  const quantidade = servidor2.pedidos.length;
  await pausa(25);
  assert.equal(servidor2.pedidos.length, quantidade, 'não continua pedindo após cancelar');

  // Limite: sem aprovação expira, limpa e não persiste.
  const servidor3 = criarServidor();
  const ctx3 = criarClienteDeTeste(servidor3);
  const codigo3 = servidor3.abrirCodigo();
  await ctx3.cliente.criarPareamento(codigo3);
  const expirado = await ctx3.cliente.aguardarAprovacao({ intervaloMs: 4, limiteMs: 35 });
  assert.equal(expirado.estado, 'expirado');
  assert.equal(ctx3.cliente.pareado(), false);
  assert.equal(ctx3.armazenamento.dados.size, 0);
});

test('espera de aprovação: intervalo padrão de 6 s nunca passa de 24 requisições/min contra mobile-auth real', async () => {
  const relogio = criarRelogioFalso(1_000_000);
  const servidor = criarServidor({
    now: () => relogio.valor,
    monotonic: () => relogio.valor,
    cotaPorMinuto: 24
  });
  const ctx = criarClienteDeAprovacao(servidor, { relogio });
  const inicio = await ctx.cliente.criarPareamento(servidor.abrirCodigo());
  const resultado = await ctx.cliente.aguardarAprovacao();
  assert.equal(resultado.estado, 'expirado');
  assert.equal(inicio.estado, 'aguardando');
  assert.equal(ctx.armazenamento.dados.size, 0);
  assert.equal(servidor.estouros, 0, 'cliente nunca estoura a cota de 24/min');
  const requisicoes = servidor.pedidos.filter(p =>
    p.caminho === '/api/v1/challenge' || p.caminho === '/api/v1/snapshot');
  assert.equal(requisicoes.length, 20, '10 tentativas de 2 requisições em 60 s');
  for (const p of requisicoes) {
    const janela = requisicoes.filter(q => q.quando >= p.quando && q.quando < p.quando + 60000);
    assert.ok(janela.length <= 24, 'no máximo 24 requisições em qualquer janela de 60 s');
  }
  assert.ok(ctx.relogio.dormidas.every(ms => ms === 6000), 'intervalo padrão de 6000 ms');
});

test('429 na espera: respeita Retry-After sem insistir e não gasta tentativa extra', async () => {
  const relogio = criarRelogioFalso(1_000_000);
  const servidor = criarServidor({
    now: () => relogio.valor,
    monotonic: () => relogio.valor
  });
  const ctx = criarClienteDeAprovacao(servidor, { relogio });
  const inicio = await ctx.cliente.criarPareamento(servidor.abrirCodigo());
  assert.equal(servidor.auth.decide(inicio.deviceId, true), true);
  let primeira = true;
  servidor.forcar(caminho => {
    if (caminho === '/api/v1/challenge' && primeira) {
      primeira = false;
      return { status: 429, body: { error: 'denied' }, headers: { 'Retry-After': '30' } };
    }
    return null;
  });
  const resultado = await ctx.cliente.aguardarAprovacao();
  assert.equal(resultado.estado, 'aprovado');
  const desafios = servidor.pedidos.filter(p => p.caminho === '/api/v1/challenge');
  assert.equal(desafios.length, 2, 'uma tentativa após o Retry-After');
  assert.ok(desafios[1].quando - desafios[0].quando >= 30000);
  assert.equal(ctx.relogio.dormidas[0], 30000, 'espera o Retry-After inteiro');
  assert.equal(servidor.pedidos.filter(p => p.caminho === '/api/v1/snapshot').length, 1);
  assert.equal(ctx.armazenamento.dados.size, 1);
});

test('botão "Já aprovei": verificarAprovacao faz uma tentativa imediata e para depois de aprovar', async () => {
  const relogio = criarRelogioFalso(1_000_000);
  const servidor = criarServidor({
    now: () => relogio.valor,
    monotonic: () => relogio.valor
  });
  const ctx = criarClienteDeAprovacao(servidor, { relogio });
  const inicio = await ctx.cliente.criarPareamento(servidor.abrirCodigo());
  const primeira = await ctx.cliente.verificarAprovacao();
  assert.equal(primeira.estado, 'aguardando');
  assert.equal(servidor.pedidos.filter(p => p.caminho === '/api/v1/challenge').length, 1);
  assert.equal(servidor.pedidos.filter(p => p.caminho === '/api/v1/snapshot').length, 1);
  assert.equal(ctx.cliente.pareado(), false);
  assert.equal(ctx.armazenamento.dados.size, 0);

  assert.equal(servidor.auth.decide(inicio.deviceId, true), true);
  const segunda = await ctx.cliente.verificarAprovacao();
  assert.equal(segunda.estado, 'aprovado');
  assert.deepEqual(segunda.snapshot, four);
  assert.equal(ctx.cliente.pareado(), true);
  assert.equal(ctx.armazenamento.dados.size, 1);

  const antes = servidor.pedidos.length;
  const terceira = await ctx.cliente.verificarAprovacao();
  assert.equal(terceira.estado, 'aprovado');
  assert.equal(servidor.pedidos.length, antes, 'após aprovar não faz tentativa extra');
});

test('tentativas manuais respeitam a cota de 24/min e o Retry-After', async () => {
  const relogio = criarRelogioFalso(1_000_000);
  const servidor = criarServidor({
    now: () => relogio.valor,
    monotonic: () => relogio.valor,
    cotaPorMinuto: 24
  });
  const ctx = criarClienteDeAprovacao(servidor, { relogio });
  await ctx.cliente.criarPareamento(servidor.abrirCodigo());
  for (let i = 0; i < 12; i++) {
    const resultado = await ctx.cliente.verificarAprovacao();
    assert.equal(resultado.estado, 'aguardando');
  }
  const contadas = () => servidor.pedidos.filter(p =>
    p.caminho === '/api/v1/challenge' || p.caminho === '/api/v1/snapshot');
  assert.equal(contadas().length, 24);
  assert.equal(servidor.estouros, 0);
  const bloqueada = await ctx.cliente.verificarAprovacao();
  assert.equal(bloqueada.estado, 'aguardando');
  assert.ok(bloqueada.retryAfterMs > 0, 'informa quanto falta para liberar a cota');
  assert.equal(contadas().length, 24, 'não chama a rede com a cota cheia');

  relogio.valor += 60000;
  const depois = await ctx.cliente.verificarAprovacao();
  assert.equal(depois.estado, 'aguardando');
  assert.equal(contadas().length, 26);
});

test('"Já aprovei" em 429: uma requisição, respeita Retry-After e não insiste', async () => {
  const relogio = criarRelogioFalso(1_000_000);
  const servidor = criarServidor({
    now: () => relogio.valor,
    monotonic: () => relogio.valor
  });
  const ctx = criarClienteDeAprovacao(servidor, { relogio });
  await ctx.cliente.criarPareamento(servidor.abrirCodigo());
  servidor.forcar(caminho => (caminho === '/api/v1/challenge'
    ? { status: 429, body: { error: 'denied' }, headers: { 'Retry-After': '20' } }
    : null));
  const contadas = () => servidor.pedidos.filter(p =>
    p.caminho === '/api/v1/challenge' || p.caminho === '/api/v1/snapshot');
  const primeira = await ctx.cliente.verificarAprovacao();
  assert.equal(primeira.estado, 'aguardando');
  assert.equal(primeira.retryAfterMs, 20000);
  assert.equal(contadas().length, 1);
  const segunda = await ctx.cliente.verificarAprovacao();
  assert.equal(segunda.estado, 'aguardando');
  assert.equal(contadas().length, 1, 'não insiste durante o Retry-After');

  relogio.valor += 20000;
  servidor.forcar(null);
  const terceira = await ctx.cliente.verificarAprovacao();
  assert.equal(terceira.estado, 'aguardando');
  assert.equal(contadas().length, 3, 'volta com um desafio e um snapshot');
});

test('cancelar durante o Retry-After para a espera e não faz novas requisições', async () => {
  const relogio = criarRelogioFalso(1_000_000);
  const servidor = criarServidor({
    now: () => relogio.valor,
    monotonic: () => relogio.valor
  });
  let dormiuMs = 0;
  const dormir = (ms, sinal) => new Promise(resolve => {
    dormiuMs = ms;
    if (!sinal) return;
    if (sinal.aborted) { resolve(); return; }
    sinal.addEventListener('abort', () => resolve(), { once: true });
  });
  const ctx = criarClienteDeAprovacao(servidor, { relogio, dormir });
  const inicio = await ctx.cliente.criarPareamento(servidor.abrirCodigo());
  assert.equal(servidor.auth.decide(inicio.deviceId, false), false);
  servidor.forcar(caminho => (caminho === '/api/v1/challenge'
    ? { status: 429, body: { error: 'denied' }, headers: { 'Retry-After': '45' } }
    : null));
  const controle = new AbortController();
  const espera = ctx.cliente.aguardarAprovacao({ sinal: controle.signal });
  for (let i = 0; i < 100 && dormiuMs === 0; i++) await pausa(2);
  assert.equal(dormiuMs, 45000);
  const antes = servidor.pedidos.length;
  controle.abort();
  const resultado = await espera;
  assert.equal(resultado.estado, 'cancelado');
  assert.equal(ctx.cliente.pareado(), false);
  assert.equal(ctx.armazenamento.dados.size, 0);
  await pausa(15);
  assert.equal(servidor.pedidos.length, antes, 'cancelou e não pediu mais nada');
});

test('replay: nonce é de uso único; a mesma prova assinada é recusada pelo servidor', async () => {
  const servidor = criarServidor();
  const { cliente } = await parearAprovado(servidor);
  const lido = await cliente.lerSnapshot();
  assert.deepEqual(lido, four);
  const prova = servidor.pedidos.filter(p => p.caminho === '/api/v1/snapshot').pop().corpo;
  const reenvio = servidor.auth.verify(ORIGEM, prova);
  assert.equal(reenvio.status, 401);
  assert.deepEqual(reenvio.body, { error: 'denied' });
  // Uma nova leitura usa novo nonce e nova assinatura.
  const antes = servidor.pedidos.filter(p => p.caminho === '/api/v1/snapshot').length;
  await cliente.lerSnapshot();
  const depois = servidor.pedidos.filter(p => p.caminho === '/api/v1/snapshot');
  assert.equal(depois.length, antes + 1);
  assert.notEqual(depois[depois.length - 1].corpo.nonce, prova.nonce);
  assert.notEqual(depois[depois.length - 1].corpo.signature, prova.signature);
});

test('401 apaga a identidade local, remove fetchSnapshot e volta a exigir pareamento', async () => {
  const servidor = criarServidor();
  const { cliente, armazenamento, janela, inicio } = await parearAprovado(servidor);
  assert.equal(armazenamento.dados.size, 1);
  assert.equal(typeof janela.fetchSnapshot, 'function');
  servidor.auth.revoke(inicio.deviceId);
  await assert.rejects(() => cliente.lerSnapshot(), erro => erro.code === 'nao-autorizado');
  assert.equal(cliente.pareado(), false);
  assert.equal(armazenamento.dados.size, 0);
  assert.equal(janela.fetchSnapshot, undefined);
  await assert.rejects(() => cliente.lerSnapshot(), erro => erro.code === 'nao-pareado');
});

test('locked devolve só o bloqueio, não guarda resposta e não persiste snapshot', async () => {
  const servidor = criarServidor();
  const { cliente, armazenamento } = await parearAprovado(servidor);
  const primeira = await cliente.lerSnapshot();
  assert.deepEqual(primeira, four);
  servidor.definirSnapshot({ locked: true });
  const bloqueado = await cliente.lerSnapshot();
  assert.deepEqual(bloqueado, { locked: true });
  // Sem cache: nova leitura devolve novo objeto; storage só tem a identidade.
  assert.equal('snapshot' in cliente, false);
  assert.deepEqual(Array.from(armazenamento.dados.keys()), ['identidade']);
  assert.equal(JSON.stringify(armazenamento.dados.get('identidade')).includes('accounts'), false);
  servidor.definirSnapshot(four);
  const segunda = await cliente.lerSnapshot();
  assert.deepEqual(segunda, four);
  assert.notEqual(primeira, segunda, 'respostas não são reaproveitadas');
  // Apagar dados de tela: o render de locked não mantém contas.
  const tela = app.render({ locked: true }, Date.now());
  assert.equal(tela.attrs['data-estado'], 'bloqueado');
  assert.equal(JSON.stringify(tela).includes('Conta 1'), false);
});

test('429: respeita a espera sem insistir e volta a ler depois do prazo', async () => {
  const servidor = criarServidor();
  const relogio = { valor: 1_000_000 };
  const { cliente, armazenamento } = await parearAprovado(servidor, { agora: () => relogio.valor });
  servidor.forcar(caminho => {
    if (caminho === '/api/v1/snapshot') {
      return { status: 429, body: { error: 'denied' }, headers: { 'Retry-After': '2' } };
    }
    return null;
  });
  const antes = servidor.pedidos.length;
  await assert.rejects(
    () => cliente.lerSnapshot(),
    erro => erro.code === 'limite' && erro.retryAfterMs === 2000
  );
  assert.equal(servidor.pedidos.length, antes + 2);
  servidor.forcar(null);
  // Dentro da espera: não chama a rede.
  await assert.rejects(
    () => cliente.lerSnapshot(),
    erro => erro.code === 'limite' && erro.retryAfterMs === 2000
  );
  assert.equal(servidor.pedidos.length, antes + 2);
  relogio.valor += 1999;
  await assert.rejects(() => cliente.lerSnapshot(), erro => erro.code === 'limite');
  assert.equal(servidor.pedidos.length, antes + 2);
  relogio.valor += 1;
  const lido = await cliente.lerSnapshot();
  assert.deepEqual(lido, four);
  assert.equal(servidor.pedidos.length, antes + 4);
  // 429 não apaga a identidade.
  assert.equal(cliente.pareado(), true);
  assert.equal(armazenamento.dados.size, 1);
});

test('403/421 mostram origem inválida; falha de rede vira "rede"; erros genéricos do servidor', async () => {
  const servidor = criarServidor();
  const { cliente, armazenamento } = await parearAprovado(servidor);

  for (const status of [403, 421]) {
    servidor.forcar(caminho => (caminho === '/api/v1/challenge'
      ? { status, body: { error: 'denied' } }
      : null));
    await assert.rejects(() => cliente.lerSnapshot(), erro => erro.code === 'origem');
  }
  servidor.forcar(null);

  // Erro 400/401 no desafio (fora do fluxo pendente) vira formato/nao-autorizado.
  servidor.forcar(caminho => (caminho === '/api/v1/challenge'
    ? { status: 400, body: { error: 'denied' } }
    : null));
  await assert.rejects(() => cliente.lerSnapshot(), erro => erro.code === 'formato');
  servidor.forcar(null);
  assert.equal(cliente.pareado(), true, '403/421/400 não apagam a identidade');
  assert.equal(armazenamento.dados.size, 1);

  // Falha de transporte.
  const servidorRede = criarServidor();
  const ctxRede = criarClienteDeTeste(servidorRede);
  const codigo = servidorRede.abrirCodigo();
  await ctxRede.cliente.criarPareamento(codigo);
  await assert.rejects(
    () => ctxRede.cliente.criarPareamento('00000000'),
    erro => erro.code === 'codigo-invalido' || erro.code === 'negado' || erro.code === 'ja-pareado'
  );
  const semRede = MobileClient.criarCliente({
    origem: ORIGEM,
    subtle: globalThis.crypto.subtle,
    armazenamento: criarArmazenamento(),
    transporte() { return Promise.reject(new Error('offline')); },
    janela: {},
    agora: () => 1
  });
  await assert.rejects(() => semRede.criarPareamento('12345678'), erro => erro.code === 'rede');
});

test('pareamento: código inválido e código errado não persistem identidade', async () => {
  const servidor = criarServidor();
  const { cliente, armazenamento, janela } = criarClienteDeTeste(servidor);
  await assert.rejects(() => cliente.criarPareamento('123'), erro => erro.code === 'codigo-invalido');
  await assert.rejects(() => cliente.criarPareamento(undefined), erro => erro.code === 'codigo-invalido');
  assert.equal(servidor.pedidos.length, 0);

  const codigo = servidor.abrirCodigo();
  const errado = codigo === '00000000' ? '11111111' : '00000000';
  await assert.rejects(() => cliente.criarPareamento(errado), erro => erro.code === 'negado');
  assert.equal(armazenamento.dados.size, 0);
  assert.equal(cliente.pareado(), false);
  assert.equal(janela.fetchSnapshot, undefined);
});

test('identidade persistida: novo cliente inicia pareado e continua lendo com a chave guardada', async () => {
  const servidor = criarServidor();
  const { armazenamento, inicio } = await parearAprovado(servidor);
  const janela2 = {};
  const cliente2 = MobileClient.criarCliente({
    origem: ORIGEM,
    subtle: globalThis.crypto.subtle,
    transporte: servidor.transporte,
    armazenamento,
    janela: janela2,
    agora: () => 1_000_000
  });
  assert.equal(await cliente2.iniciar(), true);
  assert.equal(cliente2.pareado(), true);
  assert.equal(typeof janela2.fetchSnapshot, 'function');
  const lido = await cliente2.lerSnapshot();
  assert.deepEqual(lido, four);
  const ultimo = servidor.pedidos.filter(p => p.caminho === '/api/v1/snapshot').pop().corpo;
  assert.equal(ultimo.deviceId, inicio.deviceId);
  assert.equal((await cliente2.impressao()), inicio.impressao);
});

test('desparear apaga a identidade local e remove fetchSnapshot sem chamar o servidor', async () => {
  const servidor = criarServidor();
  const { cliente, armazenamento, janela } = await parearAprovado(servidor);
  const antes = servidor.pedidos.length;
  await cliente.desparear();
  assert.equal(armazenamento.dados.size, 0);
  assert.equal(cliente.pareado(), false);
  assert.equal(janela.fetchSnapshot, undefined);
  assert.equal(servidor.pedidos.length, antes, 'desparear local não fala com o servidor');
  await assert.rejects(() => cliente.lerSnapshot(), erro => erro.code === 'nao-pareado');
});

// ---- IndexedDB: adaptador mínimo (uma loja, uma chave) ----

function criarIndexedDBFalso() {
  const bancos = new Map();
  function criarBanco(nome) {
    const lojas = new Map();
    const banco = {
      nome,
      lojas,
      objectStoreNames: { contains: n => lojas.has(n) },
      createObjectStore(n) {
        if (!lojas.has(n)) lojas.set(n, new Map());
        return {};
      },
      close() {},
      transaction(nomeLoja, modo) {
        const tx = { oncomplete: null, onerror: null, onabort: null };
        const mapa = lojas.get(nomeLoja);
        function operacao(fn) {
          const pedido = {};
          queueMicrotask(() => {
            try {
              pedido.result = fn();
              if (typeof pedido.onsuccess === 'function') pedido.onsuccess();
              if (typeof tx.oncomplete === 'function') tx.oncomplete();
            } catch (erro) {
              tx.error = erro;
              if (typeof tx.onerror === 'function') tx.onerror();
            }
          });
          return pedido;
        }
        tx.objectStore = () => ({
          get: chave => operacao(() => mapa.get(chave)),
          put: (valor, chave) => operacao(() => { mapa.set(chave, valor); return chave; }),
          delete: chave => operacao(() => { mapa.delete(chave); return undefined; })
        });
        return tx;
      }
    };
    return banco;
  }
  return {
    bancos,
    open(nome) {
      const pedido = {};
      queueMicrotask(() => {
        let banco = bancos.get(nome);
        let novo = false;
        if (!banco) {
          banco = criarBanco(nome);
          bancos.set(nome, banco);
          novo = true;
        }
        pedido.result = banco;
        if (novo && typeof pedido.onupgradeneeded === 'function') pedido.onupgradeneeded();
        if (typeof pedido.onsuccess === 'function') pedido.onsuccess();
      });
      return pedido;
    }
  };
}

test('IndexedDB: usa uma única loja e a chave "identidade" (nada além disso)', async () => {
  const idb = criarIndexedDBFalso();
  const armazenamento = MobileClient.criarArmazenamentoIndexedDB({ fabrica: idb, nome: 'teste-mobile' });
  const identidade = { deviceId: 'abc', privateKey: { type: 'private' }, publicKey: 'xyz' };
  await armazenamento.salvarIdentidade(identidade);
  assert.deepEqual(await armazenamento.lerIdentidade(), identidade);
  const banco = idb.bancos.get('teste-mobile');
  assert.deepEqual(Array.from(banco.lojas.keys()), ['identidade']);
  const mapa = banco.lojas.get('identidade');
  assert.deepEqual(Array.from(mapa.keys()), ['atual']);
  await armazenamento.apagarIdentidade();
  assert.equal(await armazenamento.lerIdentidade(), undefined);
  assert.equal(mapa.size, 0);
  // Sem IndexedDB disponível, o adaptador apenas falha (cliente trata como não pareado).
  const semIdb = MobileClient.criarArmazenamentoIndexedDB({ fabrica: null });
  await assert.rejects(() => semIdb.lerIdentidade());
});

// ---- Telas de pareamento (render puro) ----

function elementoFalso(tag, ns, doc) {
  const attrs = new Map();
  const ouvintes = new Map();
  const el = {
    nodeType: 1,
    tagName: String(tag).toUpperCase(),
    namespaceURI: ns || null,
    ownerDocument: doc,
    parentNode: null,
    childNodes: [],
    value: '',
    hidden: false,
    setAttribute(nome, valor) {
      attrs.set(String(nome), String(valor));
      if (String(nome) === 'hidden') el.hidden = true;
    },
    getAttribute(nome) { return attrs.has(String(nome)) ? attrs.get(String(nome)) : null; },
    removeAttribute(nome) {
      attrs.delete(String(nome));
      if (String(nome) === 'hidden') el.hidden = false;
    },
    hasAttribute(nome) { return attrs.has(String(nome)); },
    getAttributeNames() { return Array.from(attrs.keys()); },
    appendChild(filho) {
      if (filho && typeof filho === 'object') filho.parentNode = el;
      el.childNodes.push(filho);
      return filho;
    },
    removeChild(filho) {
      const i = el.childNodes.indexOf(filho);
      if (i < 0) throw new Error('filho inexistente');
      el.childNodes.splice(i, 1);
      return filho;
    },
    addEventListener(nome, fn) {
      if (!ouvintes.has(nome)) ouvintes.set(nome, new Set());
      ouvintes.get(nome).add(fn);
    },
    removeEventListener(nome, fn) {
      if (ouvintes.has(nome)) ouvintes.get(nome).delete(fn);
    },
    emitir(nome, evento) {
      for (const fn of Array.from(ouvintes.get(nome) || [])) fn(evento || {});
    },
    get firstChild() { return el.childNodes[0] || null; },
    get textContent() {
      return el.childNodes.map(t => (t && t.nodeType === 3 ? t.texto : (t && t.textContent) || '')).join('');
    }
  };
  return el;
}

function documentoFalso(extras) {
  extras = extras || {};
  const doc = {
    hidden: false,
    visibilityState: 'visible',
    createElement(tag) { return elementoFalso(tag, null, doc); },
    createElementNS(ns, tag) { return elementoFalso(tag, ns, doc); },
    createTextNode(texto) { return { nodeType: 3, texto: String(texto), ownerDocument: doc }; },
    getElementById() { return null; },
    addEventListener() {},
    removeEventListener() {}
  };
  return Object.assign(doc, extras);
}

function documentoComEventos() {
  const ouvintes = new Map();
  return documentoFalso({
    addEventListener(nome, fn) {
      if (!ouvintes.has(nome)) ouvintes.set(nome, new Set());
      ouvintes.get(nome).add(fn);
    },
    removeEventListener(nome, fn) {
      if (ouvintes.has(nome)) ouvintes.get(nome).delete(fn);
    },
    emitir(nome, evento) {
      for (const fn of Array.from(ouvintes.get(nome) || [])) fn(evento || {});
    }
  });
}

function montar(arvore) {
  const doc = documentoFalso();
  const raiz = doc.createElement('main');
  app.aplicar(raiz, arvore);
  return raiz;
}

function textoDe(no) {
  if (!no) return '';
  if (no.nodeType === 3) return no.texto;
  return (no.childNodes || []).map(textoDe).join(' ');
}

function acharPorTag(raiz, tag) {
  const saida = [];
  (function andar(no) {
    if (!no || no.nodeType !== 1) return;
    if (no.tagName === tag.toUpperCase()) saida.push(no);
    for (const filho of no.childNodes || []) andar(filho);
  })(raiz);
  return saida;
}

test('tela de pareamento: código, aguardando com impressão, aprovado e negado/expirado', () => {
  const codigo = app.renderPareamento({ passo: 'codigo' });
  assert.equal(codigo.attrs['data-estado'], 'pareamento');
  assert.equal(codigo.attrs['data-passo'], 'codigo');
  const domCodigo = montar(codigo);
  const textoCodigo = textoDe(domCodigo);
  assert.equal(textoCodigo.includes('Parear celular'), true);
  assert.equal(textoCodigo.includes('O código vale por 90 segundos'), true);
  const entrada = acharPorTag(domCodigo, 'input')[0];
  assert.equal(entrada.getAttribute('id'), 'codigo');
  assert.equal(entrada.getAttribute('maxlength'), '8');
  assert.equal(acharPorTag(domCodigo, 'button')[0].getAttribute('data-acao'), 'parear');
  assert.equal(acharPorTag(domCodigo, 'button')[0].textContent, 'Parear');
  // Erro conhecido é mostrado; valor fora da lista não é ecoado.
  const erro = app.renderPareamento({ passo: 'codigo', erro: 'negado' });
  assert.equal(textoDe(montar(erro)).includes('Código incorreto ou expirado'), true);
  const canario = app.renderPareamento({ passo: 'codigo', erro: '<script>canario</script>' });
  const textoCanario = textoDe(montar(canario));
  assert.equal(textoCanario.includes('canario'), false);
  assert.equal(textoCanario.includes('Não foi possível parear'), false);

  const aguardando = app.renderPareamento({
    passo: 'aguardando', impressao: 'A1B2-C3D4-E5F6-0718'
  });
  assert.equal(aguardando.attrs['data-passo'], 'aguardando');
  const domAguardando = montar(aguardando);
  const textoAguardando = textoDe(domAguardando);
  assert.equal(textoAguardando.includes('Aguardando aprovação no PC'), true);
  assert.equal(textoAguardando.includes('Aguardando aprovação no PC. Compare a impressão da chave.'), false);
  assert.equal(textoAguardando.includes('A1B2-C3D4-E5F6-0718'), true);
  assert.equal(textoAguardando.includes('Impressão da chave'), true);
  assert.equal(textoAguardando.includes('Aprove no PC; verificando a cada 6 s'), true);
  const botoesAguardando = acharPorTag(domAguardando, 'button');
  const jaAprovei = botoesAguardando.find(b => b.getAttribute('data-acao') === 'japrovei');
  assert.ok(jaAprovei, 'botão "Já aprovei" presente');
  assert.equal(jaAprovei.textContent, 'Já aprovei');
  const cancelar = botoesAguardando.find(b => b.getAttribute('data-acao') === 'cancelar');
  assert.ok(cancelar, 'botão "Cancelar" presente');
  assert.equal(cancelar.getAttribute('data-acao'), 'cancelar');
  assert.equal(cancelar.textContent, 'Cancelar');
  const aguardandoCanario = app.renderPareamento({
    passo: 'aguardando', impressao: 'CANARIO-<img>-x'
  });
  const textoAguardandoCanario = textoDe(montar(aguardandoCanario));
  assert.equal(textoAguardandoCanario.includes('CANARIO'), false);
  assert.equal(textoAguardandoCanario.includes('————-————-————-————'), true);

  const aprovado = app.renderPareamento({ passo: 'aprovado' });
  assert.equal(aprovado.attrs['data-passo'], 'aprovado');
  const domAprovado = montar(aprovado);
  assert.equal(textoDe(domAprovado).includes('Aparelho pareado'), true);
  const continuar = acharPorTag(domAprovado, 'button')[0];
  assert.equal(continuar.getAttribute('data-acao'), 'continuar');
  assert.equal(continuar.textContent, 'Ver resumo');

  for (const motivo of ['expirado', 'negado', 'cancelado', 'despareado']) {
    const negado = app.renderPareamento({ passo: 'negado', motivo });
    assert.equal(negado.attrs['data-passo'], 'negado');
    const dom = montar(negado);
    const texto = textoDe(dom);
    assert.equal(texto.includes('Pareamento não aprovado'), true);
    assert.equal(texto.includes('Tentar novamente'), true);
    const botao = acharPorTag(dom, 'button')[0];
    assert.equal(botao.getAttribute('data-acao'), 'novo');
    assert.equal(botao.getAttribute('type'), 'button');
  }
  const negadoCanario = app.renderPareamento({ passo: 'negado', motivo: '<b>canario</b>' });
  const textoNegadoCanario = textoDe(montar(negadoCanario));
  assert.equal(textoNegadoCanario.includes('canario'), false);
  assert.equal(textoNegadoCanario.includes('O pedido expirou'), true);
});

// ---- Integração main: parear pela tela, ler, desparear ----

test('main com cliente assinado: fluxo de pareamento pela tela, resumo e botão "Desparear este aparelho"', async () => {
  const snapshot = clone(four);
  snapshot.asOf = Date.now();
  const servidor = criarServidor({ snapshot });
  const armazenamento = criarArmazenamento();

  const doc = documentoFalso();
  const tela = elementoFalso('main', null, doc);
  const anuncio = { textContent: '' };
  const botaoDesparear = elementoFalso('button', null, doc);
  botaoDesparear.id = 'desparear';
  botaoDesparear.setAttribute('type', 'button');
  botaoDesparear.setAttribute('data-acao', 'desparear');
  botaoDesparear.setAttribute('hidden', '');
  doc.getElementById = id => (id === 'tela' ? tela : id === 'anuncio' ? anuncio : id === 'desparear' ? botaoDesparear : null);

  const win = {
    location: { origin: ORIGEM },
    hidden: false,
    visibilityState: 'visible',
    addEventListener() {},
    removeEventListener() {}
  };

  const cliente = MobileClient.criarCliente({
    origem: ORIGEM,
    subtle: globalThis.crypto.subtle,
    transporte: servidor.transporte,
    armazenamento,
    janela: win,
    agora: () => 1_000_000,
    intervaloAprovacaoMs: 5,
    limiteAprovacaoMs: 1000
  });

  const controle = app.iniciarNaPagina(win, doc, { cliente });
  assert.ok(controle);
  try {
    await controle.pronto;
    assert.equal(tela.getAttribute('data-estado'), 'pareamento');
    assert.equal(tela.getAttribute('data-passo'), 'codigo');
    assert.equal(botaoDesparear.hidden, true);

    const codigo = servidor.abrirCodigo();
    const entrada = acharPorTag(tela, 'input')[0];
    entrada.value = codigo;
    const botaoParear = acharPorTag(tela, 'button').find(b => b.getAttribute('data-acao') === 'parear');
    tela.emitir('click', { target: botaoParear });

    // Aguarda o pareamento aparecer e aprova no "PC".
    for (let i = 0; i < 100 && !servidor.auth.approval(); i++) await pausa(2);
    const pendente = servidor.auth.approval();
    assert.ok(pendente, 'pedido de pareamento chegou ao servidor');
    assert.equal(tela.getAttribute('data-passo'), 'aguardando');
    assert.equal(textoDe(tela).includes(pendente.fingerprint), true);
    assert.equal(servidor.auth.decide(pendente.deviceId, true), true);

    for (let i = 0; i < 200 && tela.getAttribute('data-passo') !== 'aprovado'; i++) await pausa(2);
    assert.equal(tela.getAttribute('data-passo'), 'aprovado');
    assert.equal(textoDe(tela).includes('Aparelho pareado'), true);

    // "Ver resumo" inicia a leitura e o controlador mostra os cartões.
    const continuar = acharPorTag(tela, 'button').find(b => b.getAttribute('data-acao') === 'continuar');
    tela.emitir('click', { target: continuar });
    for (let i = 0; i < 200 && tela.getAttribute('data-estado') !== 'contas'; i++) await pausa(2);
    assert.equal(tela.getAttribute('data-estado'), 'contas');
    assert.equal(acharPorTag(tela, 'article').length, 4);
    assert.equal(botaoDesparear.hidden, false);
    assert.equal(typeof win.fetchSnapshot, 'function');

    // Abas e detalhe: a troca é local (memória da página), sem novo pedido e
    // sem gravar snapshot/seleção no armazenamento.
    const pedidosAntesDasAbas = servidor.pedidos.length;
    const abaConta1 = acharPorTag(tela, 'button')
      .find(b => b.getAttribute('role') === 'tab' && b.getAttribute('data-conta') === '1');
    assert.ok(abaConta1, 'aba da Conta 1 presente');
    tela.emitir('click', { target: abaConta1 });
    assert.equal(tela.getAttribute('data-vista'), 'detalhe');
    assert.equal(tela.getAttribute('data-conta-selecionada'), '1');
    assert.equal(textoDe(tela).includes('O detalhe desta conta ainda não está disponível.'), true);
    assert.equal(servidor.pedidos.length, pedidosAntesDasAbas, 'aba não dispara pedido');
    assert.deepEqual(Array.from(armazenamento.dados.keys()), ['identidade']);
    assert.equal(JSON.stringify(Array.from(armazenamento.dados.values())).includes('accounts'), false);
    const abaResumo = acharPorTag(tela, 'button')
      .find(b => b.getAttribute('role') === 'tab' && b.getAttribute('data-conta') === 'resumo');
    tela.emitir('click', { target: abaResumo });
    assert.equal(tela.getAttribute('data-vista'), 'resumo');
    assert.equal(acharPorTag(tela, 'article').length, 4);
    assert.equal(servidor.pedidos.length, pedidosAntesDasAbas, 'voltar ao resumo não dispara pedido');
    assert.deepEqual(Array.from(armazenamento.dados.keys()), ['identidade']);

    // "Desparear este aparelho" apaga a identidade e volta ao pareamento.
    botaoDesparear.emitir('click', { target: botaoDesparear });
    for (let i = 0; i < 100 && (armazenamento.dados.size > 0 || tela.getAttribute('data-passo') !== 'negado'); i++) await pausa(2);
    assert.equal(armazenamento.dados.size, 0);
    assert.equal(win.fetchSnapshot, undefined);
    assert.equal(tela.getAttribute('data-passo'), 'negado');
    assert.equal(textoDe(tela).includes('despareado'), true);
    assert.equal(textoDe(tela).includes('Conta 1'), false);
    assert.equal(botaoDesparear.hidden, true);
  } finally {
    controle.parar();
  }
});

test('tela aguardando: "Já aprovei" faz uma tentativa e aprova sem esperar o intervalo', async () => {
  const servidor = criarServidor();
  const armazenamento = criarArmazenamento();
  const doc = documentoFalso();
  const tela = elementoFalso('main', null, doc);
  const anuncio = { textContent: '' };
  doc.getElementById = id => (id === 'tela' ? tela : id === 'anuncio' ? anuncio : null);
  const win = {
    location: { origin: ORIGEM },
    hidden: false,
    visibilityState: 'visible',
    addEventListener() {},
    removeEventListener() {}
  };
  const cliente = MobileClient.criarCliente({
    origem: ORIGEM,
    subtle: globalThis.crypto.subtle,
    transporte: servidor.transporte,
    armazenamento,
    janela: win,
    agora: () => 1_000_000,
    intervaloAprovacaoMs: 60000,
    limiteAprovacaoMs: 120000
  });
  const controle = app.iniciarNaPagina(win, doc, { cliente });
  try {
    await controle.pronto;
    const entrada = acharPorTag(tela, 'input')[0];
    entrada.value = servidor.abrirCodigo();
    const parear = acharPorTag(tela, 'button').find(b => b.getAttribute('data-acao') === 'parear');
    tela.emitir('click', { target: parear });
    for (let i = 0; i < 100 && !servidor.auth.approval(); i++) await pausa(2);
    const pendente = servidor.auth.approval();
    assert.ok(pendente, 'pedido chegou ao servidor');
    assert.equal(tela.getAttribute('data-passo'), 'aguardando');
    const jaAprovei = acharPorTag(tela, 'button').find(b => b.getAttribute('data-acao') === 'japrovei');
    assert.ok(jaAprovei, 'botão manual presente');
    // Ainda pendente: uma tentativa manual não muda de tela nem apaga a identidade.
    tela.emitir('click', { target: jaAprovei });
    for (let i = 0; i < 100 && servidor.pedidos.filter(p => p.caminho === '/api/v1/snapshot').length < 1; i++) await pausa(2);
    assert.equal(tela.getAttribute('data-passo'), 'aguardando');
    assert.equal(servidor.pedidos.filter(p => p.caminho === '/api/v1/snapshot').length, 1);
    await pausa(20); // deixa a tentativa manual terminar antes do próximo clique

    assert.equal(servidor.auth.decide(pendente.deviceId, true), true);
    tela.emitir('click', { target: jaAprovei });
    for (let i = 0; i < 200 && tela.getAttribute('data-passo') !== 'aprovado'; i++) await pausa(2);
    assert.equal(tela.getAttribute('data-passo'), 'aprovado');
    assert.equal(cliente.pareado(), true);
  } finally {
    controle.parar();
  }
});

// ---- Segurança estática: sem APIs perigosas, sem inline, CSP de origem ----

test('src/mobile-web sem APIs perigosas e cliente só com armazenamento/transporte injetados', () => {
  const arquivos = [];
  (function listar(dir) {
    for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
      const caminho = path.join(dir, entrada.name);
      if (entrada.isDirectory()) listar(caminho);
      else arquivos.push(caminho);
    }
  })(DIR);

  const proibidos = [
    ['innerHTML', /innerHTML/],
    ['outerHTML', /outerHTML/],
    ['insertAdjacentHTML', /insertAdjacentHTML/],
    ['eval(', /\beval\s*\(/],
    ['new Function', /new\s+Function\b/],
    ['document.write', /document\.write\b/],
    ['document.cookie', /document\.cookie\b/],
    ['localStorage', /localStorage/],
    ['sessionStorage', /sessionStorage/],
    ['XMLHttpRequest', /XMLHttpRequest/],
    ['WebSocket', /WebSocket/],
    ['serviceWorker', /serviceWorker/],
    ['sendBeacon', /sendBeacon/],
    ['fetch(', /\bfetch\s*\(/]
  ];
  for (const caminho of arquivos) {
    if (!/\.(html|js|css|svg|webmanifest)$/.test(caminho)) continue;
    const conteudo = fs.readFileSync(caminho, 'utf8');
    for (const [nome, regex] of proibidos) {
      assert.equal(regex.test(conteudo), false, nome + ' em ' + path.relative(DIR, caminho));
    }
  }

  const html = fs.readFileSync(path.join(DIR, 'index.html'), 'utf8');
  assert.equal(/<script\b[^>]*>\s*[^<\s]/i.test(html), false, 'sem script inline');
  assert.equal(/(?:^|[\s<])style\s*=/.test(html), false, 'sem style inline');
  assert.equal(/\son[a-z]+\s*=/i.test(html), false, 'sem handler inline');
  assert.equal(/<link[^>]+href\s*=\s*["']https?:/i.test(html), false, 'sem CDN');
  assert.ok(html.includes('src="client.js"'), 'cliente.js carregado');
  assert.ok(html.indexOf('client.js') < html.indexOf('app.js'), 'cliente antes do app');
  assert.equal(html.includes('Desparear este aparelho'), true);
  assert.equal(html.includes('data-acao="desparear"'), true);

  const clientSrc = fs.readFileSync(path.join(DIR, 'client.js'), 'utf8');
  assert.equal(clientSrc.includes("'indexed' + 'DB'"), true, 'IndexedDB acessado por nome dinâmico');
  assert.equal(/localStorage|sessionStorage|document\.cookie/.test(clientSrc), false);
  assert.equal(/\bfetch\s*\(/.test(clientSrc), false, 'transporte é injetável, sem chamada direta');
  assert.equal(clientSrc.includes('/api/v1/pair'), true);
  assert.equal(clientSrc.includes('/api/v1/challenge'), true);
  assert.equal(clientSrc.includes('/api/v1/snapshot'), true);

  // CSP do estudo continua coerente no doc e connect-src 'self'.
  const docs = fs.readFileSync(path.join(__dirname, '..', 'docs', 'MOBILE-PWA.md'), 'utf8');
  assert.equal(docs.includes("connect-src 'self'"), true);
  assert.equal(docs.includes('client.js'), true);

  // Renderer principal não foi tocado (innerHTML continua 1).
  const renderer = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer.js'), 'utf8');
  assert.equal((renderer.match(/innerHTML/g) || []).length, 1);
});

test('cliente assinado: abas e detalhe vivem na memória, sem novo pedido nem snapshot no armazenamento', async () => {
  const servidor = criarServidor();
  servidor.definirSnapshot(detail);
  const armazenamento = criarArmazenamento();
  const doc = documentoFalso();
  const tela = elementoFalso('main', null, doc);
  const anuncio = { textContent: '' };
  doc.getElementById = id => (id === 'tela' ? tela : id === 'anuncio' ? anuncio : null);
  const win = {
    location: { origin: ORIGEM },
    hidden: false,
    visibilityState: 'visible',
    addEventListener() {},
    removeEventListener() {}
  };
  const cliente = MobileClient.criarCliente({
    origem: ORIGEM,
    subtle: globalThis.crypto.subtle,
    transporte: servidor.transporte,
    armazenamento,
    janela: win,
    agora: () => 1_000_000,
    intervaloAprovacaoMs: 5,
    limiteAprovacaoMs: 1000
  });
  const inicio = await cliente.criarPareamento(servidor.abrirCodigo());
  assert.equal(servidor.auth.decide(inicio.deviceId, true), true);
  const aprovado = await cliente.aguardarAprovacao({ intervaloMs: 5, limiteMs: 1000 });
  assert.equal(aprovado.estado, 'aprovado');
  assert.equal(cliente.pareado(), true);
  assert.equal(typeof win.fetchSnapshot, 'function');

  const controle = app.iniciarNaPagina(win, doc, { cliente });
  assert.ok(controle);
  try {
    for (let i = 0; i < 200 && tela.getAttribute('data-estado') !== 'contas'; i++) await pausa(2);
    assert.equal(tela.getAttribute('data-estado'), 'contas');
    assert.equal(tela.getAttribute('data-vista'), 'resumo');
    assert.equal(acharPorTag(tela, 'article').length, 2);
    assert.deepEqual(Array.from(armazenamento.dados.keys()), ['identidade']);
    assert.equal(JSON.stringify(Array.from(armazenamento.dados.values())).includes('accounts'), false);

    await pausa(10);
    const pedidosAntes = servidor.pedidos.length;
    const abas = () => acharPorTag(tela, 'button').filter(b => b.getAttribute('role') === 'tab');
    assert.deepEqual(abas().map(b => b.getAttribute('data-conta')), ['resumo', '1', '3']);

    // Aba Conta 1: detalhe local; nenhum pedido e nenhuma gravação.
    tela.emitir('click', { target: abas().find(b => b.getAttribute('data-conta') === '1') });
    assert.equal(tela.getAttribute('data-vista'), 'detalhe');
    assert.equal(tela.getAttribute('data-conta-selecionada'), '1');
    const texto = textoDe(tela);
    for (const trecho of ['Hunt', 'rota-12', 'Pikachu', 'Bulbasaur', 'Ativo', 'Ver todos']) {
      assert.equal(texto.includes(trecho), true, 'detalhe contém ' + trecho);
    }
    assert.equal(servidor.pedidos.length, pedidosAntes, 'abrir o detalhe não gera pedido');

    // "Ver todos" é local.
    const verTodos = acharPorTag(tela, 'button').find(b => b.getAttribute('data-acao') === 'ver-todos');
    tela.emitir('click', { target: verTodos });
    assert.ok(acharPorTag(tela, 'button').some(b => b.getAttribute('data-acao') === 'ver-menos'));
    assert.equal(servidor.pedidos.length, pedidosAntes);
    assert.deepEqual(Array.from(armazenamento.dados.keys()), ['identidade']);

    // Troca para a Conta 3 (presente); depois o PC deixa de enviá-la.
    tela.emitir('click', { target: abas().find(b => b.getAttribute('data-conta') === '3') });
    assert.equal(tela.getAttribute('data-conta-selecionada'), '3');
    assert.equal(textoDe(tela).includes('Charizard'), true);
    const sem3 = clone(detail);
    sem3.accounts = [sem3.accounts[0]];
    sem3.events = sem3.events.filter(e => e.id === 1);
    servidor.definirSnapshot(sem3);
    controle.buscar();
    for (let i = 0; i < 200 && tela.getAttribute('data-vista') !== 'resumo'; i++) await pausa(2);
    assert.equal(tela.getAttribute('data-vista'), 'resumo');
    assert.equal(tela.getAttribute('data-conta-selecionada'), 'resumo');
    assert.equal(textoDe(tela).includes('Charizard'), false);
    assert.deepEqual(abas().map(b => b.getAttribute('data-conta')), ['resumo', '1']);
    assert.deepEqual(Array.from(armazenamento.dados.keys()), ['identidade']);
    assert.equal(JSON.stringify(Array.from(armazenamento.dados.values())).includes('accounts'), false);
  } finally {
    controle.parar();
  }
});

// ---- Privacidade local: código digitado não sobrevive a pagehide/ocultar/negado/desparear ----

test('pareamento: pagehide, ocultar e pageshow limpam o código digitado e voltam ao passo inicial', async () => {
  const doc = documentoComEventos();
  const tela = elementoFalso('main', null, doc);
  const anuncio = { textContent: '' };
  doc.getElementById = id => (id === 'tela' ? tela : id === 'anuncio' ? anuncio : null);
  const win = elementoFalso('window', null, doc);
  const cliente = { iniciar: async () => false };
  const controle = app.iniciarNaPagina(win, doc, { cliente });
  assert.ok(controle);
  try {
    await controle.pronto;
    assert.equal(tela.getAttribute('data-passo'), 'codigo');

    // pagehide: campo vazio, passo inicial e aria-live limpo.
    let entrada = acharPorTag(tela, 'input')[0];
    entrada.value = '12345678';
    win.emitir('pagehide', { persisted: true });
    assert.equal(entrada.value, '', 'campo antigo limpo');
    assert.equal(acharPorTag(tela, 'input')[0].value, '', 'campo novo vazio');
    assert.equal(tela.getAttribute('data-passo'), 'codigo');
    assert.equal(tela.getAttribute('data-estado'), 'pareamento');
    assert.equal(anuncio.textContent, 'Parear celular. Digite o código de 8 dígitos mostrado no PC.');

    // pageshow revalida a tela inicial e não traz o código de volta.
    win.emitir('pageshow', { persisted: true });
    assert.equal(acharPorTag(tela, 'input')[0].value, '');
    assert.equal(tela.getAttribute('data-passo'), 'codigo');

    // Página oculta (visibilitychange) tem o mesmo efeito.
    entrada = acharPorTag(tela, 'input')[0];
    entrada.value = '87654321';
    doc.visibilityState = 'hidden';
    doc.emitir('visibilitychange', {});
    assert.equal(entrada.value, '', 'campo antigo limpo ao ocultar');
    assert.equal(acharPorTag(tela, 'input')[0].value, '');
    assert.equal(tela.getAttribute('data-passo'), 'codigo');

    // Código inválido no envio: o campo já é limpo antes de avisar o erro.
    entrada = acharPorTag(tela, 'input')[0];
    entrada.value = '00000000';
    const parear = acharPorTag(tela, 'button').find(b => b.getAttribute('data-acao') === 'parear');
    tela.emitir('click', { target: parear });
    await pausa(10);
    assert.equal(entrada.value, '', 'campo limpo ao clicar em Parear');
    assert.equal(acharPorTag(tela, 'input')[0].value, '');
    assert.equal(tela.getAttribute('data-passo'), 'codigo');
  } finally {
    controle.parar();
  }
});

test('pareamento: ocultar aborta a espera, esquece a identidade pendente e o código não volta', async () => {
  const servidor = criarServidor();
  const armazenamento = criarArmazenamento();
  const doc = documentoComEventos();
  const tela = elementoFalso('main', null, doc);
  const anuncio = { textContent: '' };
  doc.getElementById = id => (id === 'tela' ? tela : id === 'anuncio' ? anuncio : null);
  const win = elementoFalso('window', null, doc);
  win.location = { origin: ORIGEM };
  const cliente = MobileClient.criarCliente({
    origem: ORIGEM,
    subtle: globalThis.crypto.subtle,
    transporte: servidor.transporte,
    armazenamento,
    janela: win,
    agora: () => 1_000_000,
    intervaloAprovacaoMs: 60000,
    limiteAprovacaoMs: 120000
  });
  const controle = app.iniciarNaPagina(win, doc, { cliente });
  assert.ok(controle);
  try {
    await controle.pronto;
    const entrada = acharPorTag(tela, 'input')[0];
    entrada.value = servidor.abrirCodigo();
    const parear = acharPorTag(tela, 'button').find(b => b.getAttribute('data-acao') === 'parear');
    tela.emitir('click', { target: parear });
    for (let i = 0; i < 100 && tela.getAttribute('data-passo') !== 'aguardando'; i++) await pausa(2);
    assert.equal(tela.getAttribute('data-passo'), 'aguardando');
    assert.equal(entrada.value, '');
    const pendente = servidor.auth.approval();
    assert.ok(pendente, 'pedido de pareamento chegou ao servidor');

    win.emitir('pagehide', { persisted: true });
    for (let i = 0; i < 50 && armazenamento.dados.size > 0; i++) await pausa(2);
    assert.equal(armazenamento.dados.size, 0, 'identidade pendente esquecida');
    assert.equal(tela.getAttribute('data-passo'), 'codigo');
    assert.equal(acharPorTag(tela, 'input')[0].value, '');
    assert.equal(acharPorTag(tela, 'input')[0].getAttribute('id'), 'codigo');

    // Mesmo que o PC aprove depois, a tela oculta não volta para "aprovado".
    assert.equal(servidor.auth.decide(pendente.deviceId, true), true);
    await pausa(30);
    assert.equal(tela.getAttribute('data-passo'), 'codigo');
    assert.equal(cliente.pareado(), false);
  } finally {
    controle.parar();
  }
});

test('pareamento: expirado e desparear não guardam o código; "Tentar novamente" abre o passo inicial vazio', async () => {
  const servidor = criarServidor();
  const armazenamento = criarArmazenamento();
  const doc = documentoComEventos();
  const tela = elementoFalso('main', null, doc);
  const anuncio = { textContent: '' };
  const botaoDesparear = elementoFalso('button', null, doc);
  botaoDesparear.id = 'desparear';
  botaoDesparear.setAttribute('data-acao', 'desparear');
  botaoDesparear.setAttribute('hidden', '');
  doc.getElementById = id => (id === 'tela' ? tela : id === 'anuncio' ? anuncio : id === 'desparear' ? botaoDesparear : null);
  const win = elementoFalso('window', null, doc);
  win.location = { origin: ORIGEM };
  const cliente = MobileClient.criarCliente({
    origem: ORIGEM,
    subtle: globalThis.crypto.subtle,
    transporte: servidor.transporte,
    armazenamento,
    janela: win,
    intervaloAprovacaoMs: 5,
    limiteAprovacaoMs: 40
  });
  const controle = app.iniciarNaPagina(win, doc, { cliente });
  assert.ok(controle);
  try {
    await controle.pronto;

    // Expira sem aprovação: tela negado, sem campo e sem código; "Tentar novamente" abre vazio.
    const entradaExpirada = acharPorTag(tela, 'input')[0];
    entradaExpirada.value = servidor.abrirCodigo();
    tela.emitir('click', { target: acharPorTag(tela, 'button').find(b => b.getAttribute('data-acao') === 'parear') });
    for (let i = 0; i < 200 && tela.getAttribute('data-passo') !== 'negado'; i++) await pausa(2);
    assert.equal(tela.getAttribute('data-passo'), 'negado');
    assert.equal(entradaExpirada.value, '', 'código limpo ao expirar');
    assert.equal(acharPorTag(tela, 'input').length, 0);
    assert.equal(textoDe(tela).includes('O pedido expirou'), true);
    tela.emitir('click', { target: acharPorTag(tela, 'button').find(b => b.getAttribute('data-acao') === 'novo') });
    assert.equal(tela.getAttribute('data-passo'), 'codigo');
    assert.equal(acharPorTag(tela, 'input')[0].value, '');
    assert.equal(textoDe(tela).includes('O pedido expirou'), false);

    // Pareia e aprova, lê o resumo e despareia: volta ao negado sem guardar código.
    const entrada = acharPorTag(tela, 'input')[0];
    entrada.value = servidor.abrirCodigo();
    tela.emitir('click', { target: acharPorTag(tela, 'button').find(b => b.getAttribute('data-acao') === 'parear') });
    for (let i = 0; i < 100 && !servidor.auth.approval(); i++) await pausa(2);
    const pendente = servidor.auth.approval();
    assert.ok(pendente);
    assert.equal(servidor.auth.decide(pendente.deviceId, true), true);
    for (let i = 0; i < 200 && tela.getAttribute('data-passo') !== 'aprovado'; i++) await pausa(2);
    assert.equal(tela.getAttribute('data-passo'), 'aprovado');
    assert.equal(entrada.value, '');
    tela.emitir('click', { target: acharPorTag(tela, 'button').find(b => b.getAttribute('data-acao') === 'continuar') });
    for (let i = 0; i < 200 && tela.getAttribute('data-estado') !== 'contas'; i++) await pausa(2);
    assert.equal(tela.getAttribute('data-estado'), 'contas');

    botaoDesparear.emitir('click', { target: botaoDesparear });
    for (let i = 0; i < 100 && (armazenamento.dados.size > 0 || tela.getAttribute('data-passo') !== 'negado'); i++) await pausa(2);
    assert.equal(armazenamento.dados.size, 0);
    assert.equal(tela.getAttribute('data-passo'), 'negado');
    assert.equal(acharPorTag(tela, 'input').length, 0);
    assert.equal(textoDe(tela).includes('despareado'), true);
    tela.emitir('click', { target: acharPorTag(tela, 'button').find(b => b.getAttribute('data-acao') === 'novo') });
    assert.equal(tela.getAttribute('data-passo'), 'codigo');
    assert.equal(acharPorTag(tela, 'input')[0].value, '');
    assert.equal(textoDe(tela).includes('despareado'), false);
  } finally {
    controle.parar();
  }
});
