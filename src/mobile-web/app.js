'use strict';
/*
 * PokeIdle Multi · celular (PWA somente leitura) — contrato v1.
 * Sem frameworks, sem CDN, sem service worker, sem armazenamento local.
 * Toda string vinda do snapshot passa por listas permitidas; nada é
 * inserido como HTML (createElement/textContent/setAttribute apenas).
 */
(function (raiz, fabrica) {
  const api = fabrica();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  else raiz.MobileApp = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const NS_SVG = 'http://www.w3.org/2000/svg';
  const LIMITE_MS = 15000;
  const INTERVALO_MS = 10000;
  const INTERVALO_APROVACAO_SEGUNDOS = 6;

  function mapa(objeto) {
    const m = Object.create(null);
    for (const chave of Object.keys(objeto)) m[chave] = objeto[chave];
    return Object.freeze(m);
  }
  function deMapa(lista, chave) {
    return typeof chave === 'string' && Object.prototype.hasOwnProperty.call(lista, chave) ? lista[chave] : null;
  }
  function inteiro(valor) {
    return typeof valor === 'number' && Number.isSafeInteger(valor) && valor >= 0;
  }

  const PRESENCA = mapa({
    online: { rotulo: 'Online', icone: 'online' },
    offline: { rotulo: 'Offline', icone: 'offline' },
    inactive: { rotulo: 'Inativa', icone: 'inativa' },
    unknown: { rotulo: 'Desconhecida', icone: 'desconhecida' }
  });
  const LOCAL = mapa({
    hunt: 'Hunt',
    centro: 'Centro',
    casa: 'Casa',
    arena: 'Arena',
    torre: 'Torre',
    mistico: 'Místico',
    safari: 'Safari',
    outro: 'Outro'
  });
  const VOTO = mapa({ pendente: 'Pendente', feito: 'Feito' });
  const PASSE = mapa({ pendente: 'Pendente', feito: 'Feito', fora: 'Fora' });
  const TORRE = mapa({
    andamento: 'Em andamento',
    feita: 'Feita',
    livre: 'Livre',
    'sem-tokens': 'Sem tokens',
    fechada: 'Fechada'
  });
  const TIPO_EVENTO = mapa({
    shiny: { rotulo: 'Shiny', icone: 'shiny' },
    drop: { rotulo: 'Drop', icone: 'drop' },
    quedas: { rotulo: 'Quedas', icone: 'quedas' },
    estoque: { rotulo: 'Estoque', icone: 'estoque' }
  });
  const AVISO_ESTOQUE = mapa({ baixo: 'Baixo', zerado: 'Zerado', desligado: 'Desligado' });
  const GRUPO_ESTOQUE = [
    ['bolas', 'Bolas'],
    ['pocoes', 'Poções'],
    ['revives', 'Revives']
  ];

  const CAMINHOS = mapa({
    online: ['M22 11.08V12a10 10 0 1 1-5.93-9.14', 'M22 4 12 14.01l-3-3'],
    offline: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', 'M5.6 5.6l12.8 12.8'],
    inativa: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', 'M8 12h8'],
    desconhecida: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', 'M9.6 9.2a2.5 2.5 0 0 1 4.9.6c0 1.7-2.4 2-2.4 3.9', 'M12 17.4h.01'],
    bloqueado: ['M6 11h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1Z', 'M8 11V8a4 4 0 0 1 8 0v3'],
    semconexao: ['M2 2l20 20', 'M8.5 16.5a5 5 0 0 1 7 0', 'M5 12.6a10 10 0 0 1 5.1-2.7', 'M19 12.6a10 10 0 0 0-5.1-2.7', 'M12 20h.01'],
    vazio: ['M3 13l3-7h12l3 7v6H3Z', 'M3 13h5l1 3h6l1-3h5'],
    parear: ['M10 13a5 5 0 0 0 7.1 0l2-2a5 5 0 0 0-7.1-7.1l-1 1', 'M14 11a5 5 0 0 0-7.1 0l-2 2a5 5 0 0 0 7.1 7.1l1-1'],
    check: ['M20 6 9 17l-5-5'],
    aviso: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z', 'M12 8v5', 'M12 16.5h.01'],
    shiny: ['M12 3l2 5.2L19.2 10l-5.2 1.8L12 17l-2-5.2L4.8 10 10 8.2Z', 'M19 16l.7 1.8 1.8.7-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7Z'],
    drop: ['M12 3l6 7.6a6 6 0 1 1-12 0Z'],
    quedas: ['M12 4l9.5 16h-19Z', 'M12 10v4', 'M12 17h.01'],
    estoque: ['M3 7.5l9-4.5 9 4.5v9l-9 4.5-9-4.5Z', 'M3 7.5l9 4.5 9-4.5', 'M12 12v9']
  });

  const FORMATO = (function () {
    try {
      return new Intl.NumberFormat('pt-BR');
    } catch (erro) {
      return { format: function (n) { return String(n); } };
    }
  })();

  function no(tag, attrs, children) {
    return {
      tag: tag,
      attrs: attrs || {},
      children: (children || []).filter(function (c) {
        return c !== null && c !== undefined && c !== false && c !== '';
      })
    };
  }
  function svg(tag, attrs, children) {
    return { ns: NS_SVG, tag: tag, attrs: attrs || {}, children: children || [] };
  }
  function icone(nome, classeExtra) {
    const caminhos = deMapa(CAMINHOS, nome) || CAMINHOS.desconhecida;
    return svg(
      'svg',
      {
        class: 'icone' + (classeExtra ? ' ' + classeExtra : ''),
        viewBox: '0 0 24 24',
        width: '20',
        height: '20',
        'aria-hidden': 'true',
        focusable: 'false'
      },
      caminhos.map(function (d) { return svg('path', { d: d }); })
    );
  }

  function numero(valor) {
    if (!inteiro(valor)) return '—';
    return FORMATO.format(valor);
  }

  function formatarDuracao(ms) {
    if (!inteiro(ms)) return '—';
    const minutos = Math.floor(ms / 60000);
    if (minutos < 60) return minutos + ' min';
    if (minutos < 1440) return Math.floor(minutos / 60) + ' h ' + (minutos % 60) + ' min';
    return Math.floor(minutos / 1440) + ' d ' + Math.floor((minutos % 1440) / 60) + ' h';
  }

  function tempoRelativo(base, instante) {
    if (!inteiro(base) || !inteiro(instante)) return '';
    let diff = base - instante;
    if (diff < 0) diff = 0;
    if (diff < 1000) return 'agora';
    if (diff < 60000) return 'há ' + Math.floor(diff / 1000) + ' s';
    if (diff < 3600000) return 'há ' + Math.floor(diff / 60000) + ' min';
    if (diff < 86400000) return 'há ' + Math.floor(diff / 3600000) + ' h';
    return 'há ' + Math.floor(diff / 86400000) + ' d';
  }

  function atualizadoTexto(idadeMs) {
    if (!inteiro(idadeMs)) return '';
    if (idadeMs < 1000) return 'Atualizado agora';
    if (idadeMs < 60000) return 'Atualizado há ' + Math.floor(idadeMs / 1000) + ' s';
    if (idadeMs < 3600000) return 'Atualizado há ' + Math.floor(idadeMs / 60000) + ' min';
    return 'Atualizado há ' + Math.floor(idadeMs / 3600000) + ' h';
  }

  function classificar(snapshot, agora) {
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return 'erro';
    if (snapshot.locked === true) return 'bloqueado';
    if (snapshot.locked !== false) return 'erro';
    if (!inteiro(snapshot.asOf) || !inteiro(agora)) return 'erro';
    if (agora - snapshot.asOf > LIMITE_MS) return 'erro';
    if (!Array.isArray(snapshot.accounts) || !Array.isArray(snapshot.events)) return 'erro';
    if (snapshot.accounts.length > 4 || snapshot.events.length > 20) return 'erro';
    return 'aberto';
  }

  function contasValidas(lista) {
    const vistas = Object.create(null);
    const saida = [];
    for (const conta of lista) {
      if (!conta || typeof conta !== 'object' || Array.isArray(conta)) continue;
      if (!Number.isSafeInteger(conta.id) || conta.id < 1 || conta.id > 4) continue;
      if (vistas[conta.id]) continue;
      vistas[conta.id] = true;
      saida.push(conta);
      if (saida.length === 4) break;
    }
    return saida;
  }

  function objetoOuNulo(valor) {
    return valor && typeof valor === 'object' && !Array.isArray(valor) ? valor : null;
  }

  function estoqueTexto(stock) {
    const objeto = objetoOuNulo(stock);
    if (!objeto) return { texto: 'Estoque: ainda não disponível', disponivel: false };
    const partes = [];
    for (const [chave, rotulo] of GRUPO_ESTOQUE) {
      const grupo = objetoOuNulo(objeto[chave]);
      if (!grupo) continue;
      const duracao = formatarDuracao(grupo.duracaoMs);
      const aviso = deMapa(AVISO_ESTOQUE, grupo.aviso);
      partes.push(rotulo + ': ' + duracao + (aviso ? ' (' + aviso.toLowerCase() + ')' : ''));
    }
    if (!partes.length) return { texto: 'Estoque: ainda não disponível', disponivel: false };
    return { texto: 'Estoque · ' + partes.join(' · '), disponivel: true };
  }

  function noConta(conta) {
    const presencaChave = deMapa(PRESENCA, conta.presence) ? conta.presence : 'unknown';
    const presenca = PRESENCA[presencaChave];
    const sessao = objetoOuNulo(conta.session);
    const diaria = objetoOuNulo(conta.daily) || Object.create(null);
    const local = presencaChave === 'online' ? (deMapa(LOCAL, conta.place) || '—') : '—';
    const dados = [
      ['Sessão', sessao && inteiro(sessao.minutes) ? sessao.minutes + ' min' : '—'],
      ['XP/h', numero(sessao ? sessao.xpH : null)],
      ['Gold/h', numero(sessao ? sessao.goldH : null)],
      ['Abates', numero(sessao ? sessao.kills : null)],
      ['Shinies', numero(sessao ? sessao.shinies : null)],
      ['Drops', numero(sessao ? sessao.drops : null)]
    ];
    const diarias = [
      ['Voto', deMapa(VOTO, diaria.vote) || '—'],
      ['Passe', deMapa(PASSE, diaria.passe) || '—'],
      ['Torre', deMapa(TORRE, diaria.torre) || '—']
    ];
    const estoque = estoqueTexto(conta.stock);
    const id = conta.id;

    return no('article', {
      class: 'cartao presenca-' + presencaChave,
      'data-presenca': presencaChave,
      'aria-labelledby': 'conta-' + id
    }, [
      no('div', { class: 'cartao-topo' }, [
        no('h3', { class: 'cartao-nome', id: 'conta-' + id }, ['Conta ' + id]),
        no('span', { class: 'presenca presenca-' + presencaChave }, [
          icone(presenca.icone),
          no('span', { class: 'presenca-texto' }, [presenca.rotulo])
        ])
      ]),
      no('p', { class: 'cartao-local' }, [
        no('span', { class: 'rotulo-local' }, ['Local']),
        no('span', { class: 'valor-local' }, [local])
      ]),
      no('dl', { class: 'dados' }, dados.map(function (par) {
        return no('div', { class: 'dado' }, [no('dt', {}, [par[0]]), no('dd', {}, [par[1]])]);
      })),
      no('div', { class: 'bloco' }, [
        no('p', { class: 'bloco-titulo' }, ['Diárias']),
        no('dl', { class: 'diarias' }, diarias.map(function (par) {
          return no('div', { class: 'diaria' }, [no('dt', {}, [par[0]]), no('dd', {}, [par[1]])]);
        }))
      ]),
      no('p', { class: 'estoque' + (estoque.disponivel ? '' : ' estoque-indisponivel') }, [estoque.texto])
    ]);
  }

  function itensAvisos(eventos, asOf, contas) {
    const ids = Object.create(null);
    for (const conta of contas) ids[conta.id] = true;
    const itens = [];
    for (const evento of eventos.slice(0, 20)) {
      if (!evento || typeof evento !== 'object' || Array.isArray(evento)) continue;
      const tipo = deMapa(TIPO_EVENTO, evento.type);
      const id = Number.isSafeInteger(evento.id) && ids[evento.id] ? evento.id : null;
      const privado = !tipo || id === null;
      const texto = privado ? 'Aviso de uma conta' : tipo.rotulo + ' na Conta ' + id;
      const nomeIcone = privado ? 'aviso' : tipo.icone;
      const classeIcone = privado ? 'aviso-privado' : 'aviso-' + evento.type;
      const quando = tempoRelativo(asOf, evento.at);
      itens.push(no('li', { class: 'aviso' }, [
        icone(nomeIcone, classeIcone),
        no('span', { class: 'aviso-texto' }, [texto]),
        quando ? no('span', { class: 'aviso-quando' }, [quando]) : null
      ]));
    }
    return itens;
  }

  function topo(nota) {
    return no('header', { class: 'topo' }, [
      no('div', { class: 'marca' }, [
        no('span', { class: 'marca-sinal', 'aria-hidden': 'true' }),
        no('span', { class: 'marca-nome' }, ['PokeIdle Multi'])
      ]),
      nota ? no('p', { class: 'topo-nota' }, [nota]) : null
    ]);
  }

  function telaBloqueado() {
    return no('main', {
      id: 'tela',
      class: 'tela tela-bloqueado',
      'data-estado': 'bloqueado',
      'data-anuncio': 'Bloqueado no PC.'
    }, [
      no('section', { class: 'estado estado-bloqueado', 'aria-labelledby': 'titulo-estado' }, [
        icone('bloqueado'),
        no('h1', { id: 'titulo-estado' }, ['Bloqueado no PC']),
        no('p', {}, ['Abra o app no computador para desbloquear.'])
      ])
    ]);
  }

  function telaErro() {
    return no('main', {
      id: 'tela',
      class: 'tela tela-erro',
      'data-estado': 'erro',
      'data-anuncio': 'Sem conexão.'
    }, [
      topo(null),
      no('section', { class: 'estado estado-erro', 'aria-labelledby': 'titulo-estado' }, [
        icone('semconexao'),
        no('h1', { id: 'titulo-estado' }, ['Sem conexão']),
        no('p', {}, ['Não foi possível atualizar agora. Verifique se o PC está ligado e tente de novo.']),
        no('button', { class: 'botao', type: 'button', 'data-acao': 'tentar' }, ['Tentar de novo'])
      ])
    ]);
  }

  function telaVazia() {
    return no('main', {
      id: 'tela',
      class: 'tela tela-vazio',
      'data-estado': 'vazio',
      'data-anuncio': 'Nenhuma conta habilitada.'
    }, [
      topo(null),
      no('section', { class: 'estado estado-vazio', 'aria-labelledby': 'titulo-estado' }, [
        icone('vazio'),
        no('h1', { id: 'titulo-estado' }, ['Nenhuma conta']),
        no('p', {}, ['Ative uma conta no PC para ver o resumo aqui.'])
      ])
    ]);
  }

  function anuncioContas(contas) {
    const contagem = { online: 0, offline: 0, unknown: 0, inactive: 0 };
    for (const conta of contas) {
      const chave = deMapa(PRESENCA, conta.presence) ? conta.presence : 'unknown';
      contagem[chave]++;
    }
    const rotulos = [
      ['online', 'online', 'online'],
      ['offline', 'offline', 'offline'],
      ['unknown', 'desconhecida', 'desconhecidas'],
      ['inactive', 'inativa', 'inativas']
    ];
    const partes = [];
    for (const [chave, singular, plural] of rotulos) {
      const n = contagem[chave];
      if (n > 0) partes.push(n + ' ' + (n === 1 ? singular : plural));
    }
    const total = contas.length;
    return total + (total === 1 ? ' conta atualizada: ' : ' contas atualizadas: ') + partes.join(', ') + '.';
  }

  function telaContas(contas, eventos, asOf, agora) {
    const idade = Math.max(0, agora - asOf);
    return no('main', {
      id: 'tela',
      class: 'tela tela-contas',
      'data-estado': 'contas',
      'data-anuncio': anuncioContas(contas)
    }, [
      topo(atualizadoTexto(idade)),
      no('h1', { class: 'sr-only' }, ['Resumo das contas']),
      no('section', { class: 'cartoes', 'aria-label': 'Contas' }, contas.map(noConta)),
      no('section', { class: 'avisos', 'aria-label': 'Avisos recentes' }, [
        no('h2', { class: 'avisos-titulo' }, ['Avisos recentes'])
      ].concat(function () {
        const itens = itensAvisos(eventos, asOf, contas);
        if (!itens.length) return [no('p', { class: 'vazio-avisos' }, ['Nenhum aviso recente.'])];
        return [no('ul', { class: 'avisos-lista' }, itens)];
      }()))
    ]);
  }

  function render(snapshot, agora) {
    const estado = classificar(snapshot, agora);
    if (estado === 'bloqueado') return telaBloqueado();
    if (estado === 'erro') return telaErro();
    const contas = contasValidas(snapshot.accounts);
    if (!contas.length) return telaVazia();
    return telaContas(contas, snapshot.events, snapshot.asOf, agora);
  }

  function renderCarregando() {
    return no('main', {
      id: 'tela',
      class: 'tela tela-carregando',
      'data-estado': 'carregando',
      'data-anuncio': 'Carregando.',
      'aria-busy': 'true'
    }, [
      topo(null),
      no('section', { class: 'estado estado-carregando', 'aria-labelledby': 'titulo-estado' }, [
        no('span', { class: 'girando', 'aria-hidden': 'true' }),
        no('h1', { id: 'titulo-estado' }, ['Carregando…']),
        no('p', {}, ['Buscando o resumo no PC.'])
      ])
    ]);
  }

  const PASSOS_PAREAMENTO = mapa({
    codigo: true,
    aguardando: true,
    aprovado: true,
    negado: true
  });
  const MOTIVOS_NEGADO = mapa({
    expirado: 'O pedido expirou. Gere um novo código no PC e tente de novo.',
    negado: 'O pareamento foi negado no PC. Gere um novo código e tente de novo.',
    cancelado: 'Você cancelou o pareamento. Gere um novo código no PC para tentar de novo.',
    despareado: 'Este aparelho foi despareado. Gere um novo código no PC para parear de novo.',
    origem: 'Endereço inválido. Abra o app pelo endereço HTTPS do PC.'
  });
  const ERROS_PAREAMENTO = mapa({
    'codigo-invalido': 'Digite os 8 dígitos do código que aparece no PC.',
    'negado': 'Código incorreto ou expirado. Gere um novo código no PC.',
    'limite': 'Muitas tentativas. Aguarde um pouco antes de tentar de novo.',
    'origem': 'Endereço inválido. Abra o app pelo endereço HTTPS do PC.',
    'rede': 'Sem conexão com o PC. Verifique se ele está ligado.',
    'formato': 'O PC não aceitou os dados. Tente de novo.',
    'resposta': 'Resposta inesperada do PC. Tente de novo.',
    'chave': 'Não foi possível gerar a chave deste aparelho.',
    'ja-pareado': 'Este aparelho já está pareado.'
  });
  const IMPRESSAO_RE = /^[0-9A-F]{4}(?:-[0-9A-F]{4}){3}$/;
  const IMPRESSAO_VAZIA = '————-————-————-————';

  function renderPareamentoLegado() {
    return no('main', {
      id: 'tela',
      class: 'tela tela-pareamento',
      'data-estado': 'pareamento',
      'data-anuncio': 'Parear celular. Digite o código de 8 dígitos mostrado no PC.'
    }, [
      topo(null),
      no('section', { class: 'pareamento', 'aria-labelledby': 'pareamento-titulo' }, [
        no('div', { class: 'pareamento-cabecalho' }, [
          icone('parear'),
          no('h1', { id: 'pareamento-titulo' }, ['Parear celular'])
        ]),
        no('p', { class: 'pareamento-desc' }, ['Digite o código de 8 dígitos que aparece no PC.']),
        no('div', { class: 'campo' }, [
          no('label', { for: 'codigo' }, ['Código de pareamento']),
          no('input', {
            id: 'codigo',
            name: 'codigo',
            type: 'text',
            inputmode: 'numeric',
            pattern: '[0-9]*',
            maxlength: '8',
            autocomplete: 'off',
            autocapitalize: 'off',
            spellcheck: 'false',
            placeholder: '00000000',
            'aria-describedby': 'codigo-ajuda'
          })
        ]),
        no('button', { class: 'botao', type: 'button', 'data-acao': 'parear' }, ['Parear']),
        no('p', { class: 'ajuda', id: 'codigo-ajuda' }, ['O pareamento ainda não está ativo nesta versão.'])
      ])
    ]);
  }

  function telaPareamentoBase(passo, anuncio, filhos) {
    return no('main', {
      id: 'tela',
      class: 'tela tela-pareamento',
      'data-estado': 'pareamento',
      'data-passo': passo,
      'data-anuncio': anuncio
    }, [
      topo(null),
      no('section', { class: 'pareamento', 'aria-labelledby': 'pareamento-titulo' }, filhos)
    ]);
  }

  function telaPareamentoCodigo(estado) {
    const erro = deMapa(ERROS_PAREAMENTO, estado.erro);
    return telaPareamentoBase('codigo', erro || 'Parear celular. Digite o código de 8 dígitos mostrado no PC.', [
      no('div', { class: 'pareamento-cabecalho' }, [
        icone('parear'),
        no('h1', { id: 'pareamento-titulo' }, ['Parear celular'])
      ]),
      no('p', { class: 'pareamento-desc' }, ['Digite o código de 8 dígitos que aparece no PC.']),
      no('div', { class: 'campo' }, [
        no('label', { for: 'codigo' }, ['Código de pareamento']),
        no('input', {
          id: 'codigo',
          name: 'codigo',
          type: 'text',
          inputmode: 'numeric',
          pattern: '[0-9]*',
          maxlength: '8',
          autocomplete: 'off',
          autocapitalize: 'off',
          spellcheck: 'false',
          placeholder: '00000000',
          'aria-describedby': 'codigo-ajuda'
        })
      ]),
      erro ? no('p', { class: 'aviso-erro', role: 'alert' }, [erro]) : null,
      no('button', { class: 'botao', type: 'button', 'data-acao': 'parear' }, ['Parear']),
      no('p', { class: 'ajuda', id: 'codigo-ajuda' }, [
        'O código vale por 90 segundos. Depois de digitar, compare a impressão da chave com a do PC.'
      ])
    ]);
  }

  function telaPareamentoAguardando(estado) {
    const impressao = typeof estado.impressao === 'string' && IMPRESSAO_RE.test(estado.impressao)
      ? estado.impressao
      : IMPRESSAO_VAZIA;
    return telaPareamentoBase('aguardando',
      'Aguardando aprovação no PC. Compare a impressão da chave.', [
        no('div', { class: 'pareamento-cabecalho' }, [
          icone('parear'),
          no('h1', { id: 'pareamento-titulo' }, ['Aguardando aprovação no PC'])
        ]),
        no('p', { class: 'pareamento-desc' }, [
          'Compare a impressão abaixo com a mostrada no PC antes de aprovar.'
        ]),
        no('div', { class: 'impressao-bloco' }, [
          no('span', { class: 'impressao-rotulo' }, ['Impressão da chave']),
          no('code', { class: 'impressao', 'aria-label': 'Impressão da chave ' + impressao }, [impressao])
        ]),
        no('p', { class: 'ajuda' }, [
          'Aprove no PC; verificando a cada ' + INTERVALO_APROVACAO_SEGUNDOS + ' s. O código expira em 90 segundos.'
        ]),
        no('button', { class: 'botao', type: 'button', 'data-acao': 'japrovei' }, ['Já aprovei']),
        no('button', { class: 'botao botao-secundario', type: 'button', 'data-acao': 'cancelar' }, ['Cancelar'])
      ]);
  }

  function telaPareamentoAprovado() {
    return telaPareamentoBase('aprovado', 'Aparelho pareado.', [
      no('div', { class: 'pareamento-cabecalho' }, [
        icone('check'),
        no('h1', { id: 'pareamento-titulo' }, ['Aparelho pareado'])
      ]),
      no('p', { class: 'pareamento-desc' }, [
        'O PC aprovou este celular. O resumo vai carregar sozinho.'
      ]),
      no('button', { class: 'botao', type: 'button', 'data-acao': 'continuar' }, ['Ver resumo'])
    ]);
  }

  function telaPareamentoNegado(estado) {
    const motivo = deMapa(MOTIVOS_NEGADO, estado.motivo) || MOTIVOS_NEGADO.expirado;
    return telaPareamentoBase('negado', 'Pareamento não aprovado.', [
      no('div', { class: 'pareamento-cabecalho' }, [
        icone('aviso'),
        no('h1', { id: 'pareamento-titulo' }, ['Pareamento não aprovado'])
      ]),
      no('p', { class: 'pareamento-desc' }, [motivo]),
      no('button', { class: 'botao', type: 'button', 'data-acao': 'novo' }, ['Tentar novamente'])
    ]);
  }

  function renderPareamento(estado) {
    if (estado === undefined || estado === null) return renderPareamentoLegado();
    const passo = estado && deMapa(PASSOS_PAREAMENTO, estado.passo) ? estado.passo : 'codigo';
    if (passo === 'aguardando') return telaPareamentoAguardando(estado);
    if (passo === 'aprovado') return telaPareamentoAprovado();
    if (passo === 'negado') return telaPareamentoNegado(estado);
    return telaPareamentoCodigo(estado || {});
  }

  function renderFalha(titulo, texto) {
    return no('main', {
      id: 'tela',
      class: 'tela tela-erro',
      'data-estado': 'erro',
      'data-anuncio': titulo + '.'
    }, [
      topo(null),
      no('section', { class: 'estado estado-erro', 'aria-labelledby': 'titulo-estado' }, [
        icone('semconexao'),
        no('h1', { id: 'titulo-estado' }, [titulo]),
        no('p', {}, [texto]),
        no('button', { class: 'botao', type: 'button', 'data-acao': 'tentar' }, ['Tentar de novo'])
      ])
    ]);
  }

  // ---- DOM: monta a árvore pura sem HTML cru ----

  function criarNo(doc, especificacao) {
    if (typeof especificacao === 'string' || typeof especificacao === 'number') {
      return doc.createTextNode(String(especificacao));
    }
    const elemento = especificacao.ns
      ? doc.createElementNS(especificacao.ns, especificacao.tag)
      : doc.createElement(especificacao.tag);
    const attrs = especificacao.attrs || {};
    for (const nome of Object.keys(attrs)) {
      const valor = attrs[nome];
      if (valor === false || valor === null || valor === undefined) continue;
      elemento.setAttribute(nome, String(valor));
    }
    for (const filho of especificacao.children || []) elemento.appendChild(criarNo(doc, filho));
    return elemento;
  }

  function aplicar(raiz, arvore) {
    if (!raiz || !arvore) return;
    const doc = raiz.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc) return;
    const attrs = arvore.attrs || {};
    if (typeof raiz.getAttributeNames === 'function') {
      for (const nome of raiz.getAttributeNames()) {
        if (!Object.prototype.hasOwnProperty.call(attrs, nome)) raiz.removeAttribute(nome);
      }
    }
    for (const nome of Object.keys(attrs)) {
      const valor = attrs[nome];
      if (valor === false || valor === null || valor === undefined) continue;
      raiz.setAttribute(nome, String(valor));
    }
    while (raiz.firstChild) raiz.removeChild(raiz.firstChild);
    for (const filho of arvore.children || []) raiz.appendChild(criarNo(doc, filho));
  }

  // ---- Controlador: 10 s visível, sem sobreposição, descarta resposta tardia ----

  function iniciarAtualizacao(opcoes) {
    const doc = opcoes.documento;
    const janela = opcoes.janela;
    const ler = opcoes.ler;
    const mostrar = opcoes.mostrar;
    const agora = opcoes.agora || function () { return Date.now(); };
    const intervaloMs = typeof opcoes.intervaloMs === 'number' ? opcoes.intervaloMs : INTERVALO_MS;
    const validadeMs = typeof opcoes.validadeMs === 'number' ? opcoes.validadeMs : LIMITE_MS;
    const definirIntervalo = opcoes.definirIntervalo || function (fn, ms) { return setInterval(fn, ms); };
    const cancelarIntervalo = opcoes.cancelarIntervalo || function (id) { clearInterval(id); };
    const definirTempo = opcoes.definirTempo || function (fn, ms) { return setTimeout(fn, ms); };
    const cancelarTempo = opcoes.cancelarTempo || function (id) { clearTimeout(id); };

    let ativo = false;
    let emVoo = false;
    let geracao = 0;
    let idIntervalo = null;
    let idValidade = null;

    function visivel() {
      return doc.hidden !== true && doc.visibilityState !== 'hidden';
    }
    function pararValidade() {
      if (idValidade !== null) {
        cancelarTempo(idValidade);
        idValidade = null;
      }
    }
    function pararIntervalo() {
      if (idIntervalo !== null) {
        cancelarIntervalo(idIntervalo);
        idIntervalo = null;
      }
    }
    function limparTela() {
      geracao++;
      emVoo = false;
      pararValidade();
      mostrar(renderCarregando());
    }
    function falhar(erro) {
      pararValidade();
      emVoo = false;
      const arvore = typeof opcoes.renderErro === 'function'
        ? opcoes.renderErro(erro, agora())
        : render(null, agora());
      mostrar(arvore);
      if (typeof opcoes.aoErro === 'function') {
        try { opcoes.aoErro(erro); } catch (ignorado) { /* ignora */ }
      }
    }
    function buscar() {
      if (!ativo || !visivel() || emVoo) return;
      const minha = ++geracao;
      emVoo = true;
      const inicio = agora();
      if (idValidade === null) {
        idValidade = definirTempo(function () {
          if (!ativo) return;
          idValidade = null;
          geracao++;
          falhar();
        }, validadeMs);
      }
      let promessa;
      try {
        promessa = Promise.resolve(ler());
      } catch (erro) {
        promessa = Promise.reject(erro);
      }
      promessa.then(function (resposta) {
        if (!ativo || minha !== geracao || !visivel()) return;
        emVoo = false;
        const decorrido = Math.max(0, agora() - inicio);
        const quando = objetoOuNulo(resposta) && inteiro(resposta.asOf) ? resposta.asOf + decorrido : agora();
        mostrar(render(resposta, quando));
        pararValidade();
        idValidade = definirTempo(function () {
          if (!ativo) return;
          idValidade = null;
          geracao++;
          falhar();
        }, validadeMs);
      }, function (erro) {
        if (!ativo || minha !== geracao || !visivel()) return;
        falhar(erro);
      });
    }
    function iniciarIntervalo() {
      pararIntervalo();
      idIntervalo = definirIntervalo(function () { buscar(); }, intervaloMs);
    }
    function aoMudarVisibilidade() {
      if (!ativo) return;
      if (visivel()) {
        iniciarIntervalo();
        buscar();
      } else {
        pararIntervalo();
        limparTela();
      }
    }
    function aoPageHide() {
      if (!ativo) return;
      pararIntervalo();
      limparTela();
    }
    function aoPageShow() {
      if (!ativo) return;
      if (visivel()) {
        iniciarIntervalo();
        buscar();
      }
    }
    function iniciar() {
      if (ativo) return;
      ativo = true;
      doc.addEventListener('visibilitychange', aoMudarVisibilidade);
      janela.addEventListener('pagehide', aoPageHide);
      janela.addEventListener('pageshow', aoPageShow);
      limparTela();
      if (visivel()) {
        iniciarIntervalo();
        buscar();
      }
    }
    function parar() {
      if (!ativo) return;
      ativo = false;
      geracao++;
      emVoo = false;
      pararIntervalo();
      pararValidade();
      doc.removeEventListener('visibilitychange', aoMudarVisibilidade);
      janela.removeEventListener('pagehide', aoPageHide);
      janela.removeEventListener('pageshow', aoPageShow);
    }
    function tentar() {
      buscar();
    }
    return { iniciar: iniciar, parar: parar, tentar: tentar, buscar: buscar };
  }

  // ---- main pequeno: lê só de fetchSnapshot injetável ----

  function acaoDoAlvo(alvo) {
    let atual = alvo;
    while (atual && typeof atual === 'object') {
      if (typeof atual.getAttribute === 'function') {
        const acao = atual.getAttribute('data-acao');
        if (acao) return acao;
      }
      atual = atual.parentNode || atual.parentElement || null;
    }
    return null;
  }

  function acharEntrada(raiz) {
    const pilha = [raiz];
    while (pilha.length) {
      const no = pilha.shift();
      if (!no || typeof no !== 'object') continue;
      if (no.tagName === 'INPUT' && no.getAttribute && no.getAttribute('id') === 'codigo') return no;
      for (const filho of no.childNodes || []) pilha.push(filho);
    }
    return null;
  }

  function iniciarNaPagina(win, doc, opcoes) {
    win = win || (typeof window !== 'undefined' ? window : null);
    doc = doc || (typeof document !== 'undefined' ? document : null);
    if (!win || !doc) return null;
    const tela = doc.getElementById('tela');
    if (!tela) return null;
    const anuncio = doc.getElementById('anuncio');
    let ultimoAnuncio = '';

    function mostrar(arvore) {
      aplicar(tela, arvore);
      const texto = (arvore && arvore.attrs && arvore.attrs['data-anuncio']) || '';
      if (anuncio && texto && texto !== ultimoAnuncio) {
        ultimoAnuncio = texto;
        anuncio.textContent = texto;
      }
    }

    const ler = typeof win.fetchSnapshot === 'function' ? win.fetchSnapshot : null;
    const clienteInjetado = opcoes && opcoes.cliente ? opcoes.cliente : null;
    const temCliente = !!clienteInjetado ||
      (!ler && win.MobileClient && typeof win.MobileClient.criarCliente === 'function');

    if (!ler && !temCliente) {
      // Sem cliente assinado: tela de pareamento apenas visual (sem login).
      mostrar(renderPareamento());
      return null;
    }

    if (ler) {
      const controlador = iniciarAtualizacao({
        janela: win,
        documento: doc,
        ler: function () { return win.fetchSnapshot(); },
        mostrar: mostrar
      });
      tela.addEventListener('click', function (evento) {
        const alvo = evento.target;
        if (alvo && typeof alvo.closest === 'function' && alvo.closest('[data-acao="tentar"]')) controlador.tentar();
      });
      controlador.iniciar();
      return controlador;
    }

    // ---- cliente assinado: pareamento + leitura ----
    const cliente = clienteInjetado || win.MobileClient.criarCliente({
      janela: win,
      global: win,
      origem: win.location && win.location.origin
    });
    const botaoDesparear = doc.getElementById('desparear');
    let controlador = null;
    let controladorEspera = null;
    let timerAprovado = null;
    let emPareamento = false;

    function mostrarDesparear(visivel) {
      if (!botaoDesparear) return;
      botaoDesparear.hidden = !visivel;
      if (visivel) {
        if (typeof botaoDesparear.removeAttribute === 'function') botaoDesparear.removeAttribute('hidden');
      } else if (typeof botaoDesparear.setAttribute === 'function') {
        botaoDesparear.setAttribute('hidden', '');
      }
    }

    function mostrarCodigo(erro) {
      mostrar(renderPareamento({ passo: 'codigo', erro: erro || null }));
    }

    function mostrarAguardando(impressao) {
      mostrar(renderPareamento({ passo: 'aguardando', impressao: impressao }));
    }

    function mostrarNegado(motivo) {
      mostrar(renderPareamento({ passo: 'negado', motivo: motivo }));
    }

    function mostrarAprovado() {
      if (timerAprovado || controlador) return;
      mostrar(renderPareamento({ passo: 'aprovado' }));
      mostrarDesparear(true);
      timerAprovado = setTimeout(function () {
        timerAprovado = null;
        if (!controlador) iniciarLeitura();
      }, 900);
    }

    function arvoreDeErro(erro, agoraLocal) {
      const codigo = erro && erro.code;
      if (codigo === 'nao-autorizado' || codigo === 'nao-pareado') {
        return renderPareamento({ passo: 'negado', motivo: 'expirado' });
      }
      if (codigo === 'limite') return renderFalha('Muitas tentativas', 'Aguarde um pouco antes de tentar de novo.');
      if (codigo === 'origem') return renderFalha('Endereço não permitido', 'Abra o app pelo endereço HTTPS do PC.');
      if (codigo === 'resposta' || codigo === 'formato' || codigo === 'chave') {
        return renderFalha('Resposta inválida', 'O PC respondeu de um jeito inesperado. Tente de novo.');
      }
      return render(null, agoraLocal);
    }

    function iniciarLeitura() {
      if (controlador) {
        controlador.parar();
        controlador = null;
      }
      mostrarDesparear(true);
      const novo = iniciarAtualizacao({
        janela: win,
        documento: doc,
        ler: function () { return cliente.lerSnapshot(); },
        mostrar: mostrar,
        renderErro: arvoreDeErro,
        aoErro: function (erro) {
          const codigo = erro && erro.code;
          if (codigo !== 'nao-autorizado' && codigo !== 'nao-pareado') return;
          if (controlador) {
            controlador.parar();
            controlador = null;
          }
          if (timerAprovado) { clearTimeout(timerAprovado); timerAprovado = null; }
          mostrarDesparear(false);
          mostrarNegado('expirado');
        }
      });
      controlador = novo;
      novo.iniciar();
    }

    function cancelarEspera() {
      if (controladorEspera && typeof controladorEspera.abort === 'function') {
        try { controladorEspera.abort(); } catch (erro) { /* ignora */ }
      }
    }

    async function parear(codigo) {
      if (emPareamento) return;
      emPareamento = true;
      cancelarEspera();
      if (typeof AbortController === 'function') controladorEspera = new AbortController();
      const sinal = controladorEspera ? controladorEspera.signal : null;
      try {
        const inicio = await cliente.criarPareamento(codigo, {
          aoGerarChave: function (info) {
            if (sinal && sinal.aborted) return;
            mostrarAguardando(info && info.impressao);
          }
        });
        if (sinal && sinal.aborted) {
          try { await cliente.desparear(); } catch (erro) { /* ignora */ }
          mostrarNegado('cancelado');
          return;
        }
        mostrarAguardando(inicio && inicio.impressao);
        const resultado = await cliente.aguardarAprovacao({ sinal: sinal });
        if (resultado && resultado.estado === 'aprovado') {
          mostrarAprovado();
        } else if (resultado && resultado.estado === 'cancelado') {
          mostrarNegado('cancelado');
        } else if (resultado && resultado.estado === 'expirado') {
          mostrarNegado('expirado');
        } else if (resultado && resultado.estado === 'erro') {
          mostrarNegado(resultado.code === 'origem' ? 'origem' : 'expirado');
        } else {
          mostrarCodigo('nao-pareado');
        }
      } catch (erro) {
        const codigo = erro && erro.code;
        if (sinal && sinal.aborted && (codigo === 'nao-autorizado' || codigo === 'rede')) {
          mostrarNegado('cancelado');
        } else if (codigo && Object.prototype.hasOwnProperty.call(ERROS_PAREAMENTO, codigo)) {
          mostrarCodigo(codigo);
        } else {
          mostrarCodigo('resposta');
        }
      } finally {
        emPareamento = false;
      }
    }

    let verificandoAgora = false;

    async function verificarAprovacaoAgora() {
      if (verificandoAgora) return;
      verificandoAgora = true;
      try {
        const resultado = await cliente.verificarAprovacao();
        if (resultado && resultado.estado === 'aprovado') {
          mostrarAprovado();
          cancelarEspera();
        }
      } catch (erro) {
        /* a espera automática continua */
      } finally {
        verificandoAgora = false;
      }
    }

    async function desparearAparelho() {
      cancelarEspera();
      if (timerAprovado) { clearTimeout(timerAprovado); timerAprovado = null; }
      if (controlador) {
        controlador.parar();
        controlador = null;
      }
      try { await cliente.desparear(); } catch (erro) { /* ignora */ }
      mostrarDesparear(false);
      mostrarNegado('despareado');
    }

    function aoClicar(evento) {
      const acao = acaoDoAlvo(evento && evento.target);
      if (!acao) return;
      if (acao === 'parear') {
        const entrada = acharEntrada(tela);
        const codigo = entrada && typeof entrada.value === 'string' ? entrada.value.trim() : '';
        parear(codigo);
      } else if (acao === 'cancelar') {
        cancelarEspera();
      } else if (acao === 'japrovei') {
        verificarAprovacaoAgora();
      } else if (acao === 'continuar') {
        if (timerAprovado) { clearTimeout(timerAprovado); timerAprovado = null; }
        iniciarLeitura();
      } else if (acao === 'novo') {
        mostrarCodigo(null);
      } else if (acao === 'tentar') {
        if (controlador) controlador.tentar();
      } else if (acao === 'desparear') {
        desparearAparelho();
      }
    }

    tela.addEventListener('click', aoClicar);
    if (botaoDesparear && typeof botaoDesparear.addEventListener === 'function') {
      botaoDesparear.addEventListener('click', aoClicar);
    }
    mostrarDesparear(false);

    async function iniciarFluxo() {
      let pareado = false;
      try { pareado = await cliente.iniciar(); } catch (erro) { pareado = false; }
      if (pareado) {
        iniciarLeitura();
      } else {
        mostrarCodigo(null);
      }
      return pareado;
    }

    const pronto = iniciarFluxo();
    return {
      cliente: cliente,
      pronto: pronto,
      parar: function () {
        cancelarEspera();
        if (timerAprovado) { clearTimeout(timerAprovado); timerAprovado = null; }
        if (controlador) { controlador.parar(); controlador = null; }
      }
    };
  }

  return {
    LIMITE_MS: LIMITE_MS,
    INTERVALO_MS: INTERVALO_MS,
    render: render,
    renderCarregando: renderCarregando,
    renderPareamento: renderPareamento,
    aplicar: aplicar,
    iniciarAtualizacao: iniciarAtualizacao,
    iniciarNaPagina: iniciarNaPagina
  };
});

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  (function () {
    function arrancar() {
      if (window.MobileApp && typeof window.MobileApp.iniciarNaPagina === 'function') {
        window.MobileApp.iniciarNaPagina(window, document);
      }
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arrancar);
    else arrancar();
  })();
}
