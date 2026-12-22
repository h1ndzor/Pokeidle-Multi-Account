'use strict';
/*
 * PokeIdle Multi · celular — cliente assinado (contrato MOBILE-AUTH-V1).
 *
 * Gera o par ECDSA P-256 com WebCrypto mantendo a chave privada NÃO
 * exportável, pareia com o código de 8 dígitos, assina a mensagem
 * versionada (ECDSA/SHA-256, IEEE P1363) e pluga `window.fetchSnapshot`.
 *
 * Armazenamento (IndexedDB da origem) e transporte (fetch) são injetáveis.
 * Guarda só {deviceId, privateKey, publicKey}; nunca guarda respostas.
 */
(function (raiz, fabrica) {
  const api = fabrica();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  else raiz.MobileClient = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const VERSAO = 'pokeidle-mobile-v1';
  const LOJA = 'identidade';
  const CHAVE = 'atual';
  const NOME_BANCO = 'pokeidle-mobile-v1';
  const SPKI_PREFIX = [0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01];
  // Cota do servidor/auth: 24 requisições por aparelho em 60 s (cada
  // tentativa de leitura gasta challenge + snapshot). O cliente se limita
  // à mesma janela para não se autobloquear com 401/429.
  const LIMITE_REQUISICOES = 24;
  const JANELA_REQUISICOES_MS = 60000;

  function criarErro(codigo, extras) {
    const erro = new Error(codigo);
    erro.name = 'MobileClientError';
    erro.code = codigo;
    if (extras) for (const chave of Object.keys(extras)) erro[chave] = extras[chave];
    return erro;
  }

  function b64urlDeBytes(bytes) {
    let binario = '';
    for (let i = 0; i < bytes.length; i++) binario += String.fromCharCode(bytes[i]);
    const b64 = typeof btoa === 'function' ? btoa(binario) : Buffer.from(bytes).toString('base64');
    return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function bytesDeB64url(texto, tamanho) {
    if (typeof texto !== 'string' || !/^[A-Za-z0-9_-]+$/.test(texto)) return null;
    if (typeof tamanho === 'number' && texto.length !== Math.ceil(tamanho * 4 / 3)) return null;
    const resto = texto.length % 4;
    if (resto === 1) return null;
    const b64 = texto.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - resto) % 4);
    let binario;
    try {
      binario = typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('binary');
    } catch (erro) {
      return null;
    }
    const bytes = new Uint8Array(binario.length);
    for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
    if (typeof tamanho === 'number' && bytes.length !== tamanho) return null;
    if (b64urlDeBytes(bytes) !== texto) return null;
    return bytes;
  }

  function hexDaImpressao(bytes) {
    let hex = '';
    for (let i = 0; i < 8; i++) hex += bytes[i].toString(16).padStart(2, '0').toUpperCase();
    return hex.match(/.{4}/g).join('-');
  }

  async function impressaoDeChave(publicKey, subtle) {
    const der = bytesDeB64url(publicKey, 91);
    if (!der) throw criarErro('chave');
    return impressaoDeBytes(der, subtle);
  }

  async function impressaoDeBytes(der, subtle) {
    if (!subtle || typeof subtle.digest !== 'function') throw criarErro('chave');
    const resumo = new Uint8Array(await subtle.digest('SHA-256', der));
    if (resumo.length < 8) throw criarErro('chave');
    return hexDaImpressao(resumo);
  }

  function mensagemAssinada(origem, deviceId, nonce) {
    return [VERSAO, origem, deviceId, 'snapshot', nonce].join('\n');
  }

  function criarErroDeStatus(status, cabecalhos, contexto) {
    if (status === 401) return criarErro(contexto === 'pair' ? 'negado' : 'nao-autorizado');
    if (status === 403 || status === 421) return criarErro('origem');
    if (status === 429) {
      const retry = cabecalhos && typeof cabecalhos.get === 'function' ? cabecalhos.get('Retry-After') : null;
      const ms = retry && /^\d+$/.test(String(retry).trim())
        ? Math.max(1000, Number(String(retry).trim()) * 1000)
        : 5000;
      return criarErro('limite', { retryAfterMs: ms });
    }
    if (status === 400 || status === 413 || status === 415) return criarErro('formato');
    return criarErro('resposta');
  }

  function criarArmazenamentoIndexedDB(opcoes) {
    opcoes = opcoes || {};
    const nome = typeof opcoes.nome === 'string' ? opcoes.nome : NOME_BANCO;
    const fabrica = opcoes.fabrica || globalThis['indexed' + 'DB'];

    function abrir() {
      return new Promise(function (resolve, reject) {
        if (!fabrica || typeof fabrica.open !== 'function') {
          reject(criarErro('armazenamento'));
          return;
        }
        let pedido;
        try {
          pedido = fabrica.open(nome, 1);
        } catch (erro) {
          reject(erro);
          return;
        }
        pedido.onupgradeneeded = function () {
          const banco = pedido.result;
          if (!banco.objectStoreNames.contains(LOJA)) banco.createObjectStore(LOJA);
        };
        pedido.onsuccess = function () { resolve(pedido.result); };
        pedido.onerror = function () { reject(pedido.error || new Error('idb')); };
        pedido.onblocked = function () { reject(new Error('idb-bloqueado')); };
      });
    }

    function transacao(banco, modo, operacao) {
      return new Promise(function (resolve, reject) {
        let tx;
        try {
          tx = banco.transaction(LOJA, modo);
        } catch (erro) {
          reject(erro);
          return;
        }
        const loja = tx.objectStore(LOJA);
        let pedido;
        try {
          pedido = operacao(loja);
        } catch (erro) {
          reject(erro);
          return;
        }
        let resultado;
        if (pedido) pedido.onsuccess = function () { resultado = pedido.result; };
        tx.oncomplete = function () { resolve(resultado); };
        tx.onerror = function () { reject(tx.error || new Error('idb')); };
        tx.onabort = function () { reject(tx.error || new Error('idb')); };
      });
    }

    function comBanco(acao) {
      return abrir().then(function (banco) {
        return Promise.resolve().then(function () { return acao(banco); }).then(
          function (valor) { try { banco.close(); } catch (erro) { /* ignora */ } return valor; },
          function (erro) { try { banco.close(); } catch (ignorado) { /* ignora */ } throw erro; }
        );
      });
    }

    return {
      lerIdentidade: function () {
        return comBanco(function (banco) {
          return transacao(banco, 'readonly', function (loja) { return loja.get(CHAVE); });
        });
      },
      salvarIdentidade: function (identidade) {
        return comBanco(function (banco) {
          return transacao(banco, 'readwrite', function (loja) { return loja.put(identidade, CHAVE); });
        });
      },
      apagarIdentidade: function () {
        return comBanco(function (banco) {
          return transacao(banco, 'readwrite', function (loja) { return loja.delete(CHAVE); });
        });
      }
    };
  }

  function criarCliente(opcoes) {
    opcoes = opcoes || {};
    const global = opcoes.global || globalThis;
    const janela = opcoes.janela || (typeof window !== 'undefined' ? window : null);
    const origem = opcoes.origem ||
      (janela && janela.location && janela.location.origin) ||
      (global.location && global.location.origin) || '';
    try {
      if (typeof origem !== 'string' || !origem || new URL(origem).origin !== origem) {
        throw new TypeError('origem inválida');
      }
    } catch (erro) {
      throw new TypeError('origem inválida');
    }
    const subtle = opcoes.subtle || (global.crypto && global.crypto.subtle);
    const armazenamento = opcoes.armazenamento || criarArmazenamentoIndexedDB();
    const transporte = opcoes.transporte || function (caminho, init) {
      const fn = global.fetch;
      if (typeof fn !== 'function') return Promise.reject(criarErro('rede'));
      return fn.call(global, caminho, init);
    };
    const agora = opcoes.agora || function () { return Date.now(); };
    const dormir = opcoes.dormir || function (ms, sinal) {
      return new Promise(function (resolve) {
        if (sinal && sinal.aborted) { resolve(); return; }
        let temporizador = setTimeout(function () {
          if (sinal) sinal.removeEventListener('abort', aoAbortar);
          resolve();
        }, ms);
        function aoAbortar() {
          clearTimeout(temporizador);
          resolve();
        }
        if (sinal) sinal.addEventListener('abort', aoAbortar);
      });
    };
    const intervaloAprovacaoMs = typeof opcoes.intervaloAprovacaoMs === 'number' ? opcoes.intervaloAprovacaoMs : 6000;
    const limiteAprovacaoMs = typeof opcoes.limiteAprovacaoMs === 'number' ? opcoes.limiteAprovacaoMs : 60000;
    const tempoLimiteMs = typeof opcoes.tempoLimiteMs === 'number' ? opcoes.tempoLimiteMs : 12000;

    let identidade = null;
    let aprovado = false;
    let esperaAte = 0;
    let requisicoes = [];
    let tentativaEmCurso = false;

    function podarRequisicoes(agoraAtual) {
      while (requisicoes.length && agoraAtual - requisicoes[0] >= JANELA_REQUISICOES_MS) {
        requisicoes.shift();
      }
    }

    // Retorna 0 se ainda cabe `necessarias` requisições na janela de 60 s;
    // senão, o tempo (ms) até liberar tantas vagas quantas faltarem.
    function esperaPorCota(necessarias) {
      const agoraAtual = agora();
      podarRequisicoes(agoraAtual);
      const excedente = requisicoes.length + necessarias - LIMITE_REQUISICOES;
      if (excedente <= 0) return 0;
      const indice = excedente - 1;
      return Math.max(1, JANELA_REQUISICOES_MS - (agoraAtual - requisicoes[indice]));
    }

    function contarRequisicao() {
      const agoraAtual = agora();
      podarRequisicoes(agoraAtual);
      requisicoes.push(agoraAtual);
    }

    function removerFetch() {
      if (!janela) return;
      try {
        if (janela.fetchSnapshot && janela.fetchSnapshot.__pokeidleMobile === true) delete janela.fetchSnapshot;
      } catch (erro) {
        try { janela.fetchSnapshot = undefined; } catch (ignorado) { /* ignora */ }
      }
    }

    function anexarFetch() {
      if (!janela || !aprovado || !identidade) return;
      const fn = function () { return lerSnapshot(); };
      fn.__pokeidleMobile = true;
      janela.fetchSnapshot = fn;
    }

    function validarIdentidade(valor) {
      if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return null;
      const chaves = Object.keys(valor);
      if (chaves.length !== 3 ||
          !Object.prototype.hasOwnProperty.call(valor, 'deviceId') ||
          !Object.prototype.hasOwnProperty.call(valor, 'privateKey') ||
          !Object.prototype.hasOwnProperty.call(valor, 'publicKey')) return null;
      if (!bytesDeB64url(valor.deviceId, 16)) return null;
      const spki = bytesDeB64url(valor.publicKey, 91);
      if (!spki) return null;
      for (let i = 0; i < SPKI_PREFIX.length; i++) if (spki[i] !== SPKI_PREFIX[i]) return null;
      const privada = valor.privateKey;
      if (!privada || typeof privada !== 'object' || privada.type !== 'private' ||
          privada.extractable !== false || !privada.algorithm ||
          privada.algorithm.name !== 'ECDSA' || privada.algorithm.namedCurve !== 'P-256') return null;
      return { deviceId: valor.deviceId, privateKey: privada, publicKey: valor.publicKey };
    }

    function requisitar(caminho, corpo) {
      if (agora() < esperaAte) {
        return Promise.reject(criarErro('limite', { retryAfterMs: esperaAte - agora() }));
      }
      const contaCota = caminho === '/api/v1/challenge' || caminho === '/api/v1/snapshot';
      if (contaCota) {
        const esperaCota = esperaPorCota(1);
        if (esperaCota > 0) {
          esperaAte = Math.max(esperaAte, agora() + esperaCota);
          return Promise.reject(criarErro('limite', { retryAfterMs: esperaCota }));
        }
      }
      if (!subtle) return Promise.reject(criarErro('rede'));
      const init = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(corpo),
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        referrerPolicy: 'no-referrer'
      };
      let promessa;
      try {
        if (contaCota) contarRequisicao();
        promessa = Promise.resolve(transporte(caminho, init));
      } catch (erro) {
        return Promise.reject(criarErro('rede'));
      }
      return new Promise(function (resolve, reject) {
        let terminado = false;
        const temporizador = setTimeout(function () {
          if (terminado) return;
          terminado = true;
          reject(criarErro('rede'));
        }, tempoLimiteMs);
        function concluir(fn, valor) {
          if (terminado) return;
          terminado = true;
          clearTimeout(temporizador);
          fn(valor);
        }
        promessa.then(function (resposta) {
          if (!resposta || typeof resposta.status !== 'number') {
            concluir(reject, criarErro('rede'));
            return;
          }
          const status = resposta.status;
          const cabecalhos = resposta.headers || null;
          if (status === 429) {
            const erro = criarErroDeStatus(status, cabecalhos, 'read');
            esperaAte = Math.max(esperaAte, agora() + erro.retryAfterMs);
          }
          const lerCorpo = resposta && typeof resposta.json === 'function'
            ? Promise.resolve().then(function () { return resposta.json(); })
            : Promise.resolve(null);
          lerCorpo.then(
            function (corpoJson) {
              concluir(resolve, { status: status, headers: cabecalhos, corpo: corpoJson });
            },
            function () {
              concluir(resolve, { status: status, headers: cabecalhos, corpo: null });
            }
          );
        }, function () {
          concluir(reject, criarErro('rede'));
        });
      });
    }

    async function marcarAprovado() {
      aprovado = true;
      try {
        await armazenamento.salvarIdentidade({
          deviceId: identidade.deviceId,
          privateKey: identidade.privateKey,
          publicKey: identidade.publicKey
        });
      } catch (erro) { /* segue em RAM; próxima leitura tenta de novo */ }
      anexarFetch();
    }

    async function esquecerLocal() {
      identidade = null;
      aprovado = false;
      removerFetch();
      try { await armazenamento.apagarIdentidade(); } catch (erro) { /* ignora */ }
    }

    async function tentarLeitura(pendente) {
      if (!identidade) throw criarErro('nao-pareado');
      if (!subtle) throw criarErro('rede');
      const esperaCota = esperaPorCota(2);
      if (esperaCota > 0) {
        esperaAte = Math.max(esperaAte, agora() + esperaCota);
        throw criarErro('limite', { retryAfterMs: esperaCota });
      }
      const deviceId = identidade.deviceId;
      const desafio = await requisitar('/api/v1/challenge', { deviceId: deviceId, op: 'snapshot' });
      if (desafio.status === 401) {
        if (!pendente) await esquecerLocal();
        throw criarErro('nao-autorizado');
      }
      if (desafio.status !== 200) throw criarErroDeStatus(desafio.status, desafio.headers, 'read');
      const dadosDesafio = desafio.corpo;
      if (!dadosDesafio || typeof dadosDesafio !== 'object' || Array.isArray(dadosDesafio) ||
          !bytesDeB64url(dadosDesafio.nonce, 32)) throw criarErro('resposta');
      const nonce = dadosDesafio.nonce;
      let assinatura;
      try {
        const mensagem = mensagemAssinada(origem, deviceId, nonce);
        const bytes = new TextEncoder().encode(mensagem);
        const bruta = new Uint8Array(await subtle.sign(
          { name: 'ECDSA', hash: 'SHA-256' }, identidade.privateKey, bytes
        ));
        if (bruta.length !== 64) throw new Error('tamanho');
        assinatura = b64urlDeBytes(bruta);
      } catch (erro) {
        throw criarErro('chave');
      }
      const resposta = await requisitar('/api/v1/snapshot', {
        deviceId: deviceId, nonce: nonce, signature: assinatura
      });
      if (resposta.status === 401) {
        if (!pendente) await esquecerLocal();
        throw criarErro('nao-autorizado');
      }
      if (resposta.status !== 200) throw criarErroDeStatus(resposta.status, resposta.headers, 'read');
      const snapshot = resposta.corpo;
      if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) throw criarErro('resposta');
      // Não guardar a resposta. Lock apenas devolve o aviso; pendência não persiste.
      return snapshot;
    }

    async function lerSnapshot() {
      if (!identidade) throw criarErro('nao-pareado');
      const snapshot = await tentarLeitura(false);
      if (!aprovado) await marcarAprovado();
      return snapshot;
    }

    async function iniciar() {
      let salva = null;
      try { salva = await armazenamento.lerIdentidade(); } catch (erro) { salva = null; }
      const valida = validarIdentidade(salva);
      if (!valida) {
        if (salva) { try { await armazenamento.apagarIdentidade(); } catch (erro) { /* ignora */ } }
        return false;
      }
      identidade = valida;
      aprovado = true;
      anexarFetch();
      return true;
    }

    async function criarPareamento(codigo, opcoesPareamento) {
      if (typeof codigo !== 'string' || !/^[0-9]{8}$/.test(codigo)) throw criarErro('codigo-invalido');
      if (aprovado && identidade) throw criarErro('ja-pareado');
      if (!subtle) throw criarErro('rede');
      let par;
      try {
        par = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
      } catch (erro) {
        throw criarErro('chave');
      }
      if (!par || !par.privateKey || !par.publicKey || par.privateKey.extractable !== false) {
        throw criarErro('chave');
      }
      let spki;
      try {
        spki = new Uint8Array(await subtle.exportKey('spki', par.publicKey));
      } catch (erro) {
        throw criarErro('chave');
      }
      if (spki.length !== 91) throw criarErro('chave');
      for (let i = 0; i < SPKI_PREFIX.length; i++) if (spki[i] !== SPKI_PREFIX[i]) throw criarErro('chave');
      const publicKey = b64urlDeBytes(spki);
      const impressao = await impressaoDeBytes(spki, subtle);
      if (opcoesPareamento && typeof opcoesPareamento.aoGerarChave === 'function') {
        try { opcoesPareamento.aoGerarChave({ impressao: impressao }); } catch (erro) { /* ignora */ }
      }
      const resposta = await requisitar('/api/v1/pair', { code: codigo, publicKey: publicKey });
      if (resposta.status !== 202) throw criarErroDeStatus(resposta.status, resposta.headers, 'pair');
      const corpo = resposta.corpo;
      if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo) ||
          Object.keys(corpo).length !== 1 || !bytesDeB64url(corpo.deviceId, 16)) {
        throw criarErro('resposta');
      }
      identidade = { deviceId: corpo.deviceId, privateKey: par.privateKey, publicKey: publicKey };
      aprovado = false;
      requisicoes = [];
      esperaAte = 0;
      return { estado: 'aguardando', deviceId: corpo.deviceId, impressao: impressao };
    }

    async function cancelarPendente() {
      if (!aprovado && identidade) await esquecerLocal();
    }

    async function aguardarAprovacao(opcoesEspera) {
      opcoesEspera = opcoesEspera || {};
      if (!identidade) return { estado: 'nao-pareado' };
      const sinal = opcoesEspera.sinal || null;
      const limite = typeof opcoesEspera.limiteMs === 'number' ? opcoesEspera.limiteMs : limiteAprovacaoMs;
      const intervalo = typeof opcoesEspera.intervaloMs === 'number' ? opcoesEspera.intervaloMs : intervaloAprovacaoMs;
      const inicio = agora();
      while (true) {
        if (aprovado && identidade) return { estado: 'aprovado' };
        if (sinal && sinal.aborted) {
          await cancelarPendente();
          return { estado: 'cancelado' };
        }
        if (agora() - inicio >= limite) {
          await cancelarPendente();
          return { estado: 'expirado' };
        }
        // Retry-After (ou cota local): espera o prazo sem insistir nem gastar
        // tentativa; o relógio de 60 s continua correndo.
        if (agora() < esperaAte) {
          const restanteEspera = limite - (agora() - inicio);
          await dormir(Math.min(esperaAte - agora(), restanteEspera), sinal);
          continue;
        }
        try {
          if (tentativaEmCurso) {
            const restanteOcupado = limite - (agora() - inicio);
            await dormir(Math.min(intervalo, Math.max(1, restanteOcupado)), sinal);
            continue;
          }
          tentativaEmCurso = true;
          let snapshot;
          try {
            snapshot = await tentarLeitura(true);
          } finally {
            tentativaEmCurso = false;
          }
          if (!aprovado) await marcarAprovado();
          return { estado: 'aprovado', snapshot: snapshot };
        } catch (erro) {
          const codigo = erro && erro.code;
          if (codigo === 'nao-autorizado' || codigo === 'rede' || codigo === 'limite') {
            const restante = limite - (agora() - inicio);
            if (restante <= 0) {
              await cancelarPendente();
              return { estado: 'expirado' };
            }
            let espera = intervalo;
            if (codigo === 'limite' && typeof erro.retryAfterMs === 'number' && erro.retryAfterMs > 0) {
              espera = Math.max(intervalo, erro.retryAfterMs);
            }
            await dormir(Math.min(espera, restante), sinal);
            continue;
          }
          if (codigo === 'nao-pareado') return { estado: 'nao-pareado' };
          await cancelarPendente();
          return { estado: 'erro', code: codigo || 'resposta' };
        }
      }
    }

    // Botão "Já aprovei": uma única tentativa imediata, respeitando a cota
    // local e o Retry-After. Não insiste e não age depois de aprovado.
    async function verificarAprovacao() {
      if (!identidade) return { estado: 'nao-pareado' };
      if (aprovado) return { estado: 'aprovado' };
      if (tentativaEmCurso) return { estado: 'aguardando' };
      tentativaEmCurso = true;
      let snapshot;
      try {
        snapshot = await tentarLeitura(true);
      } catch (erro) {
        const codigo = erro && erro.code;
        if (codigo === 'nao-autorizado' || codigo === 'rede') return { estado: 'aguardando' };
        if (codigo === 'limite') {
          return { estado: 'aguardando', retryAfterMs: erro.retryAfterMs || intervaloAprovacaoMs };
        }
        if (codigo === 'nao-pareado') return { estado: 'nao-pareado' };
        return { estado: 'erro', code: codigo || 'resposta' };
      } finally {
        tentativaEmCurso = false;
      }
      if (!aprovado) await marcarAprovado();
      return { estado: 'aprovado', snapshot: snapshot };
    }

    async function desparear() {
      await esquecerLocal();
      esperaAte = 0;
      requisicoes = [];
    }

    function pareado() {
      return aprovado && !!identidade;
    }

    async function impressao() {
      if (!identidade) throw criarErro('nao-pareado');
      return impressaoDeChave(identidade.publicKey, subtle);
    }

    return {
      iniciar: iniciar,
      pareado: pareado,
      criarPareamento: criarPareamento,
      aguardarAprovacao: aguardarAprovacao,
      verificarAprovacao: verificarAprovacao,
      lerSnapshot: lerSnapshot,
      desparear: desparear,
      impressao: impressao,
      cancelarPareamento: cancelarPendente
    };
  }

  return {
    VERSAO: VERSAO,
    criarCliente: criarCliente,
    criarArmazenamentoIndexedDB: criarArmazenamentoIndexedDB,
    impressaoDeChave: impressaoDeChave,
    mensagemAssinada: mensagemAssinada,
    b64urlDeBytes: b64urlDeBytes,
    bytesDeB64url: bytesDeB64url
  };
});
