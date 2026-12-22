# Celular · PWA somente leitura (rodada R2)

Arquivos estáticos em `src/mobile-web/`, sem frameworks, sem CDN, sem service
worker e sem armazenamento local. O contrato de dados é
`docs/MOBILE-API-V1.md` (v1 congelado). Esta rodada entrega só a tela e o
controlador de atualização; não há autenticação, pareamento real nem servidor.

## Arquivos

- `src/mobile-web/index.html`: documento único, script `app.js` com `defer`.
- `src/mobile-web/app.js`: `render(snapshot, agora)` puro (árvore de nós),
  `renderCarregando()`, `renderPareamento()`, `aplicar(raiz, arvore)` (DOM via
  `createElement`/`createTextNode`/`setAttribute`), `iniciarAtualizacao(...)`
  e o pequeno `iniciarNaPagina()`.
- `src/mobile-web/styles.css`: tema escuro na paleta Gelo do app; mobile-first
  (320–430 px), alvos ≥ 44 px, foco visível, `prefers-reduced-motion`.
- `src/mobile-web/manifest.webmanifest`: `display: standalone`, ícones locais.
- `src/mobile-web/icon.svg`, `icon-192.png`, `icon-512.png`: ícone próprio
  (barras de atividade em Gelo), gerado localmente a partir do SVG.
- `tests/mobile-web.test.js`: 22 testes com DOM simulado, controlador com
  relógio falso e varredura de APIs proibidas.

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

`connect-src 'self'` cobre o `POST /api/v1/snapshot` futuro; o `fetchSnapshot`
injetado deve usar a mesma origem.

## Como o cliente assinado vai plugar

`app.js` só lê dados de `window.fetchSnapshot`, uma função injetada antes de o
script rodar:

```html
<script>
  // cliente assinado (rodada seguinte) define antes de app.js
  window.fetchSnapshot = () => clienteMobile.lerSnapshot();
</script>
<script src="app.js" defer></script>
```

- Sem `window.fetchSnapshot`, a tela mostrada é a de pareamento (campo de 8
  dígitos e botão, só visual).
- `fetchSnapshot()` deve devolver uma Promise com o JSON do contrato v1:
  `{locked:true}` ou `{locked:false,asOf,accounts,events}`. Rejeitar em erro de
  rede, falta de autorização ou resposta inválida.
- O cliente assinado cuida de `deviceId`, `nonce`, `signature`, do desafio único
  e do cabeçalho; nada disso está nesta pasta.
- `app.js` não guarda respostas, não lê `localStorage`/cookies e não escreve em
  disco. O controlador registra só o instante local de recebimento para o corte
  de 15 s.
- Ao parear de verdade, troque a tela de pareamento por uma ação que chame o
  cliente; o botão atual tem `data-acao="parear"` e não tem handler.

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
  o corte de 15 s use o relógio local. O teste do relógio cobre essa diferença.
  Se o cliente assinado puder normalizar relógios (hora do servidor na
  assinatura), melhor ainda.

## Regras de tela e segurança

- Toda string do snapshot passa por listas permitidas (presença, local, diárias,
  tipo de aviso, aviso de estoque). Valor desconhecido cai em "Desconhecida" ou
  "—"/genérico; nunca é ecoado. O teste canário injeta strings em todos os
  campos/branches e confirma que nada aparece no DOM ou nos atributos.
- Nada de `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `eval`, `new Function`,
  `document.write`, `document.cookie`, `localStorage`, `sessionStorage`,
  `indexedDB`, `XMLHttpRequest`, `WebSocket`, `serviceWorker`, `sendBeacon` ou
  `fetch(` em `src/mobile-web` (o teste falha se aparecer).
- Manifesto e ícones são locais; nenhuma arte de terceiros.

## Estados

| Estado | `data-estado` | Conteúdo |
| --- | --- | --- |
| Carregando | `carregando` | spinner e "Carregando…" |
| Bloqueado | `bloqueado` | só "Bloqueado no PC"; sem cartões, avisos ou topo |
| Vazio | `vazio` | "Nenhuma conta" + orientação para ativar no PC |
| Contas | `contas` | 1–4 cartões + avisos recentes |
| Erro/rede/obsoleto | `erro` | "Sem conexão" + "Tentar de novo", sem dados |
| Não pareado | `pareamento` | campo de código de 8 dígitos + "Parear" (visual) |

Cartões mostram presença com ícone + texto (Online, Offline, Desconhecida,
Inativa), Local (só quando online), Sessão, XP/h, Gold/h, Abates, Shinies,
Drops, Diárias (Voto/Passe/Torre) e "Estoque: ainda não disponível" quando
`stock` é null. Avisos em modo privado viram "Aviso de uma conta".

Acessibilidade: `<main>` com título por estado, `<h1>` por tela, `<h3>` por
cartão, `dl` para números e diárias, alvos ≥ 44 px, foco visível, link
"pular para o resumo", região `aria-live="polite"` (`#anuncio`) só muda quando
o resumo muda, `prefers-reduced-motion` desliga pulso e giro.

## Testes e capturas

```bash
node --test tests/mobile-web.test.js
node --test tests/*.test.js
```

As capturas 360×800 e 430×900 de cada estado ficam em
`/home/node/.openclaw/workspace/capturas-v13/pwa-*-{360x800,430x900}.png`
(página inteira nos estados com cartões, para mostrar todos).

## O que não faz parte desta rodada

- Pareamento real, assinatura, servidor, Tailscale Serve e instalação da PWA.
- Service worker/cache offline (não há nesta versão; recarregar exige rede).
- Dados de estoque (contrato ainda entrega `stock: null`).
- Preferência de privacidade dos cartões: o contrato só anonimiza avisos.
