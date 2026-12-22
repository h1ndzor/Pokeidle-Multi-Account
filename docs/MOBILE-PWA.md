# Celular · PWA somente leitura (rodada R3 — cliente assinado)

Arquivos estáticos em `src/mobile-web/`, sem frameworks, sem CDN, sem service
worker e sem cache de respostas. O contrato de dados é `docs/MOBILE-API-V1.md`
e o de autenticação é `docs/MOBILE-AUTH-V1.md`. Esta rodada entrega o cliente
que pareia o aparelho, assina as leituras com P-256 e pluga
`window.fetchSnapshot`; o servidor HTTP ainda é desenvolvido em paralelo
(`mobile-server.js`).

## Arquivos

- `src/mobile-web/index.html`: documento único; carrega `client.js` e depois
  `app.js` com `defer`; inclui o botão `#desparear` ("Desparear este aparelho"),
  oculto até o aparelho estar pareado.
- `src/mobile-web/client.js`: `MobileClient` (também `module.exports` no Node):
  - `criarCliente({origem, subtle, transporte, armazenamento, janela, agora, ...})`
    com transporte (`fetch`) e armazenamento **injetáveis**;
  - `criarArmazenamentoIndexedDB({nome, fabrica})`: adaptador padrão para o
    IndexedDB da origem, uma única loja `identidade` e a chave `atual`;
  - gera o par ECDSA P-256 com `subtle.generateKey({name:'ECDSA',
    namedCurve:'P-256'}, false, ['sign','verify'])`; a chave privada tem
    `extractable === false` e nunca é exportada nem enviada;
  - exporta só a chave pública SPKI (91 bytes, base64url de 122 caracteres) e
    calcula a impressão curta (8 primeiros bytes de SHA-256 do DER em hex
    maiúsculo, quatro grupos de quatro caracteres);
  - `criarPareamento(codigo)` → `POST /api/v1/pair {code, publicKey}` (202
    `{deviceId}`; 401 = código errado/negado; 429 = espera; 403/421 = origem);
  - `aguardarAprovacao({sinal, intervaloMs, limiteMs})`: o contrato não tem
    rota de consulta de status; após confirmar a impressão no PC, o cliente
    tenta uma leitura completa (novo desafio + snapshot) a cada 6 s, até o
    limite de 60 s, e para ao cancelar (`AbortController`). 401 durante a
    pendência é esperado; o sucesso grava a identidade na hora. O cliente
    aplica a mesma cota do servidor/auth (24 requisições por aparelho em
    60 s, contando desafio e snapshot): com 6 s são ~20 req/min e nenhuma
    tentativa passa da cota. Em 429, respeita o `Retry-After` sem insistir
    e sem gastar tentativa; ao aprovar ou negar, não faz tentativa extra;
  - `verificarAprovacao()`: usada pelo botão "Já aprovei". Faz UMA tentativa
    imediata (desafio + snapshot), também limitada pela cota local de 24/min
    e pelo `Retry-After`. Devolve `aguardando` (ainda pendente ou em espera),
    `aprovado` (com snapshot, grava a identidade) ou `erro`; depois de
    aprovado não fala mais com o servidor;
  - `lerSnapshot()`: `POST /api/v1/challenge {deviceId, op:"snapshot"}` →
    `POST /api/v1/snapshot {deviceId, nonce, signature}`. A mensagem assinada
    é exatamente `['pokeidle-mobile-v1', location.origin, deviceId, 'snapshot',
    nonce].join('\n')` em UTF-8, ECDSA/SHA-256, saída IEEE P1363 (64 bytes,
    base64url de 86 caracteres);
  - trata 401 apagando a identidade local e removendo `window.fetchSnapshot`,
    429 com espera (usa `Retry-After`, sem insistir), 403/421 com erro de
    origem, 400/413/415/outros com erro genérico e falha de transporte como
    `rede`;
  - `locked:true` devolve só o bloqueio (não guarda resposta nem snapshot);
    `desparear()` limpa a identidade local sem chamar o servidor. Só a
    identidade `{deviceId, privateKey, publicKey}` vai para o IndexedDB; o
    código, nonce, assinatura e respostas nunca são guardados, nem aparecem em
    URL, cookies ou `localStorage`.
- `src/mobile-web/app.js`: `render(snapshot, agora, ui)` puro (árvore de nós;
  `ui = { conta, dropsTodos }` ou o id numérico como atalho), `renderCarregando()`,
  `renderPareamento(estado)` (código, aguardando com
  impressão, "Já aprovei" e "Cancelar", aprovado, negado/expirado),
  `aplicar(raiz, arvore)` (DOM via
  `createElement`/`createTextNode`/`setAttribute`), `iniciarAtualizacao(...)`
  (que guarda a conta selecionada só em memória, com `selecionar(id)` e
  `alternarDrops()`) e `iniciarNaPagina(win, doc, opcoes)`. Sem `MobileClient`,
  mantém a tela legada de pareamento visual; com `MobileClient`, cria o cliente,
  mostra o fluxo de pareamento, inicia a leitura pelo `window.fetchSnapshot`
  plugado e liga o botão "Desparear este aparelho".
- `src/mobile-web/styles.css`: tema escuro na paleta Gelo do app; mobile-first
  (320–430 px), alvos ≥ 44 px, foco visível, `prefers-reduced-motion`.
- `src/mobile-web/manifest.webmanifest`: `display: standalone`, ícones locais;
  `start_url`, `scope` e `id` são `./` (a raiz é o único caminho do documento
  servido pelo `mobile-server.js`; `/index.html` responde 404).
- `src/mobile-web/icon.svg`, `icon-192.png`, `icon-512.png`: ícone próprio
  (barras de atividade em Gelo), gerado localmente a partir do SVG.
- `tests/mobile-web.test.js`: renderização/controlador/segurança, abas por
  conta, seleção por id com lacunas, detalhe (equipe, HP acessível, drops),
  detalhe nulo, privacidade/canário, ausência de armazenamento, foco
  preservado na atualização e rolagem ao topo na troca de conta.
- `tests/mobile-manifest.test.js`: sobe o `mobile-server.js` real com
  dependências falsas, resolve `start_url`, `scope`, `id` e cada ícone do
  manifesto e confere que todos respondem 200 com o Content-Type certo
  (`start_url` devolve o HTML).
- `tests/mobile-client.test.js`: cliente contra um servidor falso que usa
  `src/mobile-auth.js` real (assinaturas verificadas de verdade), replay,
  401/429/403/421, locked, chave não exportável, IndexedDB falso, index-only
  no armazenamento, cota de 24 req/min com relógio falso, `Retry-After` na
  espera e no botão manual, tentativa única, cancelamento, telas de
  pareamento e integração com o `main`.

Fontes do sistema: a CSP do estudo não lista `font-src`, então `default-src
'none'` bloquearia arquivos de fonte; por isso a tela usa a pilha do sistema.

## CSP (cabeçalho previsto)

O servidor local futuro deve enviar, em todas as respostas da PWA:

```
Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; manifest-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'
```

Complementos recomendados: `X-Content-Type-Options: nosniff`,
`Referrer-Policy: no-referrer`, `Cache-Control: no-store`. A página não usa
estilo, script nem handler inline, não carrega nada externo e não usa
`frame-ancestors` via `<meta>` (fica só no cabeçalho). As capturas desta rodada
foram feitas por HTTP local em `127.0.0.1` com esse cabeçalho exato, sem erro de
console nem violação de CSP.

`connect-src 'self'` cobre `POST /api/v1/pair`, `/api/v1/challenge` e
`/api/v1/snapshot`; o `fetch` injetado usa a mesma origem.

## Como o cliente assina e pluga no `app.js`

`index.html` carrega `client.js` antes de `app.js`. O `iniciarNaPagina` cria o
cliente com `criarCliente({janela, origem: location.origin, ...})`; o cliente
lê a identidade do IndexedDB e, quando pareado (ou logo após a aprovação),
define:

```js
window.fetchSnapshot = () => cliente.lerSnapshot();
```

Sem identidade, `app.js` mostra a tela de pareamento e chama o cliente nos
cliques. Em erro 401, o cliente apaga a identidade local, remove
`window.fetchSnapshot` e o `app.js` volta à tela de pareamento com
"Pareamento não aprovado". "Desparear este aparelho" chama `cliente.desparear()`
e volta ao pareamento, sem falar com o servidor.

- Privacidade local do código: ao clicar em "Parear" o campo `#codigo` é
  esvaziado na hora. `pagehide`, `visibilitychange` para oculta, expiração,
  negação e "Desparear" descartam o valor digitado, a impressão e o
  `aria-live`; a espera é abortada, a identidade pendente é esquecida
  (`cancelarPareamento`) e operações assíncronas antigas são invalidadas por
  geração, para não repintar a tela depois. Ao voltar (`pageshow`), a tela de
  pareamento é revalidada no passo inicial com o campo vazio.

- `fetchSnapshot()` devolve uma Promise com o JSON do contrato v1:
  `{locked:true}` ou `{locked:false,asOf,accounts,events}`. Rejeita com
  `erro.code` em `nao-pareado`, `nao-autorizado`, `limite`, `origem`, `rede`,
  `formato`, `resposta` ou `chave`.
- `app.js` não guarda respostas, não lê `localStorage`/cookies e não escreve em
  disco. O controlador registra só o instante local de recebimento para o corte
  de 15 s.
- A chave privada fica em `CryptoKey` não exportável; no IndexedDB vai só
  `{deviceId, privateKey, publicKey}`. Na dúvida do contrato: `locked:true`
  mantém o pareamento (o contrato só exige novo pareamento em revogação, troca
  de senha, desligamento/ reinício) e apaga apenas a tela/dados; não há resposta
  em cache.

## Espera de aprovação e cota (24 req/min por aparelho)

- `mobile-auth.js` cobra no máximo 24 requisições por aparelho em 60 s; cada
  tentativa de leitura gasta um `challenge` e um `snapshot` (2 requisições).
- A espera padrão é de 6 s entre tentativas (20 req/min) e 60 s no total,
  cancelável pelo botão "Cancelar" ou por `AbortController`.
- O cliente controla a mesma janela deslizante de 24 requisições por 60 s;
  ao encher a cota, não chama a rede e informa `retryAfterMs`.
- "Já aprovei" faz uma única tentativa imediata, sem esperar o próximo ciclo
  de 6 s, respeitando a cota e o `Retry-After`. Se ainda não houver aprovação,
  a tela continua aguardando.
- Em 429 (ou cota local), o cliente espera o `Retry-After` inteiro, sem
  insistir e sem gastar tentativa extra. Depois de aprovado ou negado, não
  faz nova tentativa.

## Comportamento do controlador

- Busca imediata ao ficar visível e a cada 10 s com a aba visível.
- Sem sobreposição: um pedido em voo bloqueia novos pedidos até resolver/rejeitar.
- Resposta tardia (aba oculta, `pagehide`, troca de geração, corte de 15 s) é
  descartada; nunca reaparece na tela.
- Esconde a aba ou `pagehide`: limpa a tela (volta a "Carregando…") e para o
  intervalo; ao voltar, busca de novo.
- Sem renovação em 15 s pelo relógio local: limpa os dados e mostra
  "Sem conexão" com "Tentar de novo" (`data-acao="tentar"`).
- O `asOf` do PC pode diferir do relógio do celular; o controlador passa a
  `render` um `agora` deslocado pelo tempo local desde a resposta, de modo que
  o corte de 15 s use o relógio local.
- Erros de leitura viram telas fixas: `nao-autorizado` → pareamento; `limite` →
  "Muitas tentativas"; `origem` → "Endereço não permitido"; `rede`/desconhecido
  → "Sem conexão".

## Regras de tela e segurança

- Toda string do snapshot passa por listas permitidas (presença, local, diárias,
  tipo de aviso, aviso de estoque) e toda string do pareamento passa por
  listas/formatação fixas (passo, motivo, código de erro, impressão
  `XXXX-XXXX-XXXX-XXXX`). Valor desconhecido cai em "Desconhecida", "—" ou
  genérico; nunca é ecoado.
- Nada de `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `eval`, `new
  Function`, `document.write`, `document.cookie`, `localStorage`,
  `sessionStorage`, `XMLHttpRequest`, `WebSocket`, `serviceWorker`,
  `sendBeacon` ou chamada direta de `fetch` em `src/mobile-web` (o teste
  falha se aparecer). O IndexedDB é acessado pelo adaptador injetável.
- Manifesto e ícones são locais; nenhuma arte de terceiros.

## Estados

| Estado | `data-estado` | Conteúdo |
| --- | --- | --- |
| Carregando | `carregando` | spinner e "Carregando…" |
| Bloqueado | `bloqueado` | só "Bloqueado no PC"; sem cartões, avisos ou topo |
| Vazio | `vazio` | "Nenhuma conta" + orientação para ativar no PC |
| Contas | `contas` + `data-vista="resumo"` | 1–4 cartões + avisos recentes + abas fixas |
| Detalhe | `contas` + `data-vista="detalhe"` | conta selecionada (cabeçalho, Local, Sessão, Equipe, Drops, Torre, Diárias, Estoque, Avisos) + abas fixas |
| Erro/rede/obsoleto | `erro` | "Sem conexão" + "Tentar de novo", sem dados |
| Pareamento (código) | `pareamento` + `data-passo="codigo"` | campo de 8 dígitos + "Parear" |
| Pareamento (aguardando) | `pareamento` + `data-passo="aguardando"` | impressão da chave + "Aprove no PC; verificando a cada 6 s" + "Já aprovei" + "Cancelar" |
| Pareamento (aprovado) | `pareamento` + `data-passo="aprovado"` | "Aparelho pareado" + "Ver resumo" |
| Pareamento (negado/expirado) | `pareamento` + `data-passo="negado"` | motivo fixo + "Tentar novamente" |

Cartões mostram presença com ícone + texto (Online, Offline, Desconhecida,
Inativa), Local (só quando online), Sessão, XP/h, Gold/h, Abates, Shinies,
Drops, Diárias (Voto/Passe/Torre) e "Estoque: ainda não disponível" quando
`stock` é null. Avisos em modo privado viram "Aviso de uma conta".

Acessibilidade: `<main>` com título por estado, `<h1>` por tela, `<h3>` por
cartão, `dl` para números e diárias, alvos ≥ 44 px, foco visível, link
"pular para o resumo", região `aria-live="polite"` (`#anuncio`) só muda quando
o anúncio muda, `prefers-reduced-motion` desliga pulso e giro.

## Abas por conta e detalhe (contrato v1.1)

- `render(snapshot, agora, ui)` aceita `ui = { conta, dropsTodos }` (ou o id
  numérico como atalho). Sem seleção, a tela é o Resumo; com um id presente em
  `accounts`, abre `Conta N`. A seleção é sempre por `id` (1–4, pode haver
  lacunas), nunca pelo índice do array.
- Barra de abas fixa no rodapé (`.abas`), com `role="tablist"` e um
  `button role="tab"` para "Resumo" e para cada conta presente no snapshot
  (no máximo 4). Cada aba de conta traz `aria-selected`,
  `aria-controls="painel"`, `tabindex` rotativo e o indicador de presença com
  **ícone + texto** (Online, Offline, Inativa ou Desconhecida). O painel é
  `section#painel role="tabpanel"` com `aria-labelledby` da aba ativa.
- O cartão do Resumo tem o botão "Ver detalhe" e o próprio `article` responde
  ao toque; a barra é HTML normal (sem swipe obrigatório). Teclado: Tab alcança
  a aba ativa, setas esquerda/direita, Home e End trocam de aba (o foco vai
  para a nova aba), Enter/Espaço acionam o botão nativo, `:focus-visible` em
  todos os alvos e `prefers-reduced-motion` desliga as animações.
- A seleção vive só na memória da página (`iniciarAtualizacao` guarda o id, a
  última resposta e o instante local). Nada de storage, cookie, URL ou cache.
  Trocar de aba, abrir o cartão e tocar em "Ver todos" não chamam a rede; o
  polling visível de 10 s continua igual.
- A cada resposta o id é revalidado: se a conta sumiu do snapshot (ou o
  snapshot ficou bloqueado/obsoleto/erro/oculto), volta ao Resumo e limpa a
  seleção. Bloqueio, erro, `visibilitychange` para oculta, `pagehide` e o corte
  de 15 s limpam também a última resposta e o estado de "Ver todos". Quando a
  conta reaparece, a tela abre no Resumo (não restaura a seleção).
- Foco e rolagem: ao redesenhar, o `iniciarNaPagina` guarda a identidade do
  elemento focado dentro de `#tela` (`id` ou `data-acao`/`data-conta`) e foca o
  equivalente novo, se ainda existir — aba, botão "Ver todos"/"Ver menos" etc.
  continuam focados após a atualização de 10 s; em bloqueio, ocultação ou erro
  o equivalente some e nada é refocado. Trocar de conta/aba (ou voltar ao
  Resumo) reposiciona a rolagem no topo; a atualização periódica da mesma vista
  e o "Ver todos" não mexem na rolagem. Com `prefers-reduced-motion: reduce` a
  volta é imediata, sem animação.
- Detalhe: cabeçalho com "Conta N", presença, "Atualizado há X s" (relógio
  local, mesma regra do topo) e "Problema: Alerta/Travada/Sem abates" quando
  `detail.problem` é um desses valores; Local (`Hunt · rota-N` ou o local
  geral, só online); Sessão (Tempo, XP/h, Gold/h, Abates, Shinies, Capturas,
  Shinies vistos); Equipe (até 6 cartões com espécie da lista canônica local
  embutida, nível, barra de HP em `<progress role="progressbar">` com
  `aria-valuenow`/`aria-valuetext` e texto "HP N%", destaque do ativo com
  selo "Ativo" e borda, XP/h individual "—" quando null); Drops por categoria
  (12 rótulos em português; por padrão só > 0; botão "Ver todos"/"Ver menos"
  com `aria-expanded` mostra todas, com 0 e "—"); Torre (Andar/Alvo; "—" sem
  torre); Diárias; Estoque ("Estoque: ainda não disponível" quando `stock` é
  null, ou o formato v1 quando disponível); Avisos recentes só daquela conta
  (`events.filter(e => e.id === conta.id)`, no máximo os 20 do contrato).
- `detail === null` mostra "O detalhe desta conta ainda não está disponível." e
  mantém as seções com "—" (os campos de `session` da v1 continuam visíveis;
  a conta offline mostra Local "—"). Campos null/ausentes/inválidos nunca
  viram zero; `problem`, `hunt` (`/^rota-[1-9][0-9]{0,2}$/`), `species`,
  `drops` e `tower` passam por listas/validação próprias (a lista de espécies
  é a mesma de `src/mobile-species.json`, embutida em `app.js`) e qualquer
  valor fora da lista cai em "—" ou some. O teste canário injeta strings em
  todos os campos de `detail`, `session`, `daily` e `events` e confere texto e
  atributos.

## Testes e capturas

```bash
node --test tests/mobile-client.test.js
node --test tests/mobile-web.test.js
node --test tests/*.test.js
```

As capturas de abas/detalhe ficam em
`/home/node/.openclaw/workspace/capturas-v13/pwa2-{resumo-abas,detalhe-equipe,detalhe-nulo,conta-offline,privado,bloqueado,detalhe-todos,detalhe-torre}-{360x800,430x900}.png`.
As demais telas seguem em `pwa-*-{360x800,430x900}.png` (e as de pareamento em
`pwa-pareamento-*-{...}.png`).

## O que não faz parte desta rodada

- Servidor HTTP (`mobile-server.js`), Tailscale Serve e instalação da PWA.
- Service worker/cache offline (não há nesta versão; recarregar exige rede).
- Dados de estoque (contrato ainda entrega `stock: null`).
- Preferência de privacidade dos cartões: o contrato só anonimiza avisos.
