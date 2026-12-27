# Celular · API de leitura v1

Contrato estendido: [detalhe por conta v1.1](MOBILE-API-V1-1.md).

Contrato congelado para o cliente. Esta rodada não abre porta, não instala PWA
nem implementa autenticação, IPC ou polling. Futuro POST /api/v1/snapshot
com {deviceId,nonce,signature}, após autorização e desafio único; JSON abaixo
só no 200 autorizado. Nunca usar campos da resposta como HTML.

## Exemplos sem backend

Importar em testes os JSON de `tests/fixtures/mobile/` e passar direto à
função de renderização, usando o asOf de cada exemplo como relógio simulado:

- `four.json`: quatro cartões, uma sessão, quatro presenças, dois avisos;
- `private.json`: uma conta e aviso genérico;
- `empty.json`: nenhuma conta habilitada (não é falha de rede);
- `locked.json`: apagar a tela anterior e mostrar apenas “Bloqueado”.

Usar por exemplo `require('./tests/fixtures/mobile/four.json')` no Node a
partir da raiz. Não empacotar mocks na PWA. Simular rede indisponível rejeitando
a leitura, **não** com presença offline. Não guardar a última resposta. Limpar
também ao ocultar, pagehide, erro ou após 15 s sem renovação pelo relógio
local; só atualizar visível, a cada 10 s, sem sobreposição ou respostas tardias.

## Formas exatas

Todas as chaves de cada objeto são obrigatórias, sem extensões. Números são
inteiros seguros não negativos; datas em ms Unix do PC. Desconhecido = null
(exceto a presença categórica unknown); zero não é ausência.

- Bloqueado: somente `{"locked":true}`.
- Aberto: `{locked:false,asOf,accounts,events}`. asOf é o instante da leitura.
- accounts: 0–4 objetos `{id,presence,place,ageMs,session,daily,stock}`,
  ordenados por id (posição 1–4, sem renumerar lacunas). Só posições habilitadas
  abaixo de accountCount. Nunca usar nome, nick ou ID de jogo.
- presence: `inactive` sem view; `offline` com probe recente e evidência
  de login, desconexão ou sessão tomada; `online` só com view/documento
  atuais, online explícito, frame e probe ambos com menos de 60 000 ms;
  `unknown` nos outros casos (inclusive troca/navegação).
- ageMs: maior idade entre frame e probe, ou null sem ambos válidos. Pode
  atingir ou ultrapassar 60 000. Só online admite place, session ou stock
  não nulos. place: hunt, centro, casa, arena, torre, mistico, safari, outro
  ou null (login é evidência offline, portanto não é mostrado).
- session: null ou `{minutes,xpH,goldH,kills,shinies,drops}`, cada valor
  número ou null. Resumo da sessão do jogo: minutos arredondados; XP e ouro
  por hora com divisor mínimo de 1 min; abates, shinies e soma das categorias
  conhecidas de drops. Não são estatísticas do vigia.
- daily: sempre `{vote,passe,torre}`. vote: pendente, feito (estimativa
  local de 24 h) ou null; passe: pendente, feito, fora ou null; torre:
  andamento, feita ou null (livre, sem-tokens e fechada deixaram de existir na 1.5). Independem da idade
  da sessão, mas ficam nulos sem view atual.
- stock: **null hoje** (sem leitores confirmados). Com painel confirmado,
  `{bolas,pocoes,revives}`; cada grupo é null se indisponível ou
  `{ativo,duracaoMs,aviso}` (booleano ou null, ms ou null, baixo/zerado/desligado
  ou null). Sem grupo disponível, stock é null, não estoque zero.
- events: 0–20 objetos `{at,id,type}`, último recebido primeiro. at é a
  data do evento, até asOf. id pertence a accounts; type: shiny (inclui
  lendário), drop, quedas ou estoque. Em modo privado ambos id e type são
  null: mostrar “Aviso de uma conta”, sem inferir origem. A preferência
  de privacidade de avisos não oculta os cartões.

## Adaptador local futuro (não expor ao cliente)

`buildMobileSnapshot({enabled,locked,now,config,viewState,gameStates,monitor,dailyOf,estoque,events})`
é síncrono. Sem enabled estritamente true ou com relógio inválido retorna null
(não servir); sem locked estritamente false devolve só o bloqueio. now() em
ms Unix. config é a configuração local atual. Índices internos começam em 0.
viewState(i,game) retorna 'absent' sem view viva, 'current' só se confirmar
a conta, a view e o documento da amostra atual, sem troca nem navegação;
qualquer outra resposta impede ler a amostra. Nunca deduzir de watching.
gameStates é o Map do principal; monitor.problemOf(i) só informa o tipo do
problema. dailyOf(i) lê as diárias. Omitir estoque(i) até haver painel
confirmado no formato de painelDe. Nada de sondagem ou JS na página.

events é o buffer de `createMobileEvents({config: () => config, now})`.
Inicia desligado. start(['shiny','drop']) exemplifica seleção local explícita,
sem depender de habilitar outro canal; start sempre limpa. Chamar push somente
no encaminhamento autorizado com `{account,type,at}` (índice interno e data
original no ponto de emissão, não importar recent). Nunca alimentar com
avisos locais ou silenciados. Filtra seleção, habilitação, accountAlerts.remote,
janela local de Não incomodar (shiny passa) e ativação. read(asOf) revalida
preferências; eventos recebidos privados nunca voltam a ter detalhes.
Chamar stop() ao bloquear, desativar, trocar identidade ou encerrar; iniciar
nova geração vazia após desbloqueio/alteração da seleção. O controlador futuro
deve validar autorização, geração e bloqueio novamente antes da entrega.
