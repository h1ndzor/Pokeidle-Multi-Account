# Celular · leitura por conta v1.1

Extensão de [v1](MOBILE-API-V1.md): POST /api/v1/snapshot assinado, **sem**
outra operação, parâmetro, permissão, cota ou alteração da mensagem. A autorização
já cobre o mesmo conjunto (até quatro contas habilitadas). Poupa uma ida e volta
e elimina o risco de trocar um id fora da assinatura. Custo: o aparelho autorizado
recebe o detalhe das outras contas habilitadas mesmo ao mostrar uma só. Não usar
este desenho se futuramente houver autorização parcial por aparelho.

A única chave nova é **accounts[i].detail** (obrigatória, nullable; aceitar
ausência como null ao falar com v1). Sem mudança no bloqueio. Selecionar
localmente por **id** (posição 1–4, pode haver lacunas); não por índice do
array. Revalidar seleção a cada resposta. Não conservar dados anteriores na
troca, ausência, bloqueio, erro, ocultação ou após 15 s sem renovação.
Manter polling visível de 10 s; botões não disparam requests. Só texto, sem HTML.

- Conexão = presence e ageMs. Local geral = place. Tempo em minutos, XP/h do
  treinador, ouro/h, abates, shinies e total de drops = session, conforme v1.
  Com leitura detalhada, contadores ausentes não viram zero e o total soma
  categorias válidas conhecidas (null se nenhuma ou soma insegura).
- Situação diária = daily.vote, daily.passe, daily.torre. Manter stock da v1.
- Avisos recentes daquela conta, inclusive raros: **events.filter(e => e.id === conta.id)**
  (20 no total, não 20 por conta). Não tentar atribuir genéricos id=null. Não
  exibir texto ou nome de item; 'drop' é o tipo já autorizado. Sem segundo histórico.
- detail é null sem online confirmado, sem fonte válida ou quando o último
  estado mesclado está no futuro ou tem 60 s ou mais, mesmo com tráfego no socket.
  Não usar detail=null para inferir offline. Forma exata, sem outras chaves:

```text
{ lastFrameAt, stateAt, problem, hunt, team, activeIndex, captures,
  shiniesSeen, drops, tower, twitchPoints, kickPoints }
```

Inteiros seguros não negativos, desconhecido = null; zero é válido salvo indicação.
- lastFrameAt, stateAt: ms Unix do PC, últimos frame recebido (inclusive ignorado)
  e atualização de estado, respectivamente. Não indicam último clique ou abate.
  problem: alert, stuck, semAbates ou null; nunca a mensagem da página.
- hunt: somente em hunt, padrão rota-1 a rota-999 (sem zeros iniciais), ou null.
  Não imprimir slugs arbitrários. Sem catálogo confirmado dos demais mapas.
- team: null se não confirmada, incoerente ou maior que seis; [] se vazia
  confirmada; senão até seis objetos por ordem de slot, sem expor slots ou IDs.
  activeIndex: índice **base zero** em team, null sem correspondência única.
  Cada membro: {species,level,hpPct,xpH}. species é nome canônico local de até
  12 caracteres (catálogo nacional 1–1025, pokemon@3.3.1 data/en.json, MIT,
  src/mobile-species.LICENSE), nunca o nome recebido. level positivo;
  hpPct inteiro arredondado 0–100 apenas se HP e máximo coerentes. xpH null
  (sem contador individual confirmado; não dividir XP do treinador).
- captures e shiniesSeen: capturas e shinies vistos na sessão. drops: null sem
  sessão ou objeto com **todas** as chaves a seguir, cada uma inteiro ou null:
  bossTokens, fragChave, fragShiny, fragBicicleta, ossoSacrificio, fragMega,
  fragMegaShiny, tmPeca, tmPecaAoe, ticketMistico, ticketSafari, fragOvoShiny.
- tower: só em torre, {floor,goal} (andar e alvo positivos ou null); senão null.
- twitchPoints e kickPoints: null, sem atribuição segura à conta do jogo.

Limites estruturais: 4 × 6 membros, 4 × 12 categorias, 20 eventos, sem texto
livre, JSON compacto abaixo de 16 KiB (teste de carga máxima). Exemplos
sintéticos: tests/fixtures/mobile/detail.json e four.json (sem detalhe).
