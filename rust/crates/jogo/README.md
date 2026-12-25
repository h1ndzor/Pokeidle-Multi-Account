# jogo: orquestração da caça, do Passe e do ULTRA

Portas em Rust dos módulos que **agem** no jogo. São máquinas de estado: relógio, disco, avisos,
temporizadores e páginas entram por um `trait`, e cada `await` do JS vira um pedido numerado que a
casca do app responde depois. O crate não navega, não clica e não lê nada por conta própria, e ainda
não está ligado a nenhum app: o app em uso continua sendo o Electron.

| Módulo Rust | JS original | Fixture |
| --- | --- | --- |
| `hunt_executor` | `src/hunt-executor.js` | `tests/fixtures/hunt_executor.json` |
| `hunt_leitor` | `src/hunt-leitor.js` | `tests/fixtures/hunt_leitor.json` |
| `hunt_v2` | `src/hunt-v2.js` | `tests/fixtures/hunt_v2.json` (com executor e leitor originais juntos) |
| `passe` | `src/passe.js` | `tests/fixtures/passe.json` |
| `ultra` | `src/ultra.js` | `tests/fixtures/ultra.json` |

As regras puras (ranking, evento, cotas, intervalo, decisão, auto-hunt) vêm do crate `hunt`, e o
leitor de endereço (`gameURL`, origem) vem do crate `regras`. Dependência direta de fora: só
`serde_json`. O crate `url`, que o `regras` já usava, entra de forma indireta.

## Como a paridade é provada

`tests/gerar-*.cjs` roda o **JS original** num mundo simulado (relógio, disco, páginas e contas
inventados), passo a passo, e congela em JSON o que aconteceu em cada passo: retorno, registro em
ordem (gravações, navegações, scripts pedidos, avisos, alarmes), quantas vezes a conta foi lida e o
estado final. O teste em Rust repete os mesmos passos e exige tudo igual. Há roteiros escritos à mão
e sequências sorteadas com semente fixa. O teste só lê o JSON; não precisa de Node nem de Git.

```sh
node rust/crates/jogo/tests/gerar-hunt-executor.cjs
node rust/crates/jogo/tests/gerar-hunt-leitor.cjs
node rust/crates/jogo/tests/gerar-hunt-v2.cjs
node rust/crates/jogo/tests/gerar-passe.cjs
node rust/crates/jogo/tests/gerar-ultra.cjs
cd rust && cargo test --locked --offline -p jogo
```

## `mundo`: o contrato com a casca

- `wc`, `document` e `connection` são textos opacos e **novos** a cada página, documento e conexão.
  Reaproveitar um deles tira a proteção contra conta trocada.
- `ler` recebe a conta dona da reserva porque o `huntSample` do app só conta "carregando" como
  ocupada quando a conta não é a dona.
- `gravar_*` só pode responder `Ok` depois de estar no disco.
- `navegar` e `executar` respondem **depois** de retornar, uma única vez. Resposta desconhecida ou
  repetida é ignorada.
- `agendar` não tem cancelamento: alarme velho é reconhecido e ignorado.
- No JS, um aviso podia chamar o executor de volta no meio da operação. Aqui o empréstimo impede: quem
  implementa guarda e observa depois.

## Scripts de página (continuam em JavaScript)

O Rust diz qual script e com quais dados; o texto continua no JS.

| `Roteiro` | Onde está | Mundo | Resposta | Mexe na página? |
| --- | --- | --- | --- | --- |
| `Coletar` | `hunt-leitor.js`, `coletar(CAMPOS)` | isolado 1 | `{evento, ranking}` ou nulo | não: só lê |
| `Marcar` | `hunt-executor.js`, `clean` | isolado 1 | ignorada (só importa não falhar) | grava `__huntDoc` no mundo isolado |
| `Limpar` | `hunt-executor.js`, `clean` + `STRIP_HUNT_PARAM` de `torre-auto.js` | isolado 1 | `true` só se tirou o `?hunt=` | `history.replaceState`, e só se carimbo e `href` conferirem |
| `RoteiroPasse::Consultar` | `passe.js`, `QUERY` | da página, com gesto | 'pronto', 'nada' ou 'fora' | não: só lê |
| `RoteiroPasse::Pegar` | `passe.js`, `(${pageClaim})()` | da página, com gesto | `{status: ok, nada, fora, ocupada ou falhou, title, prizes, note}` | sim: abre o Passe, clica em Resgatar (até 2 vezes) e fecha o que abriu |
| `RoteiroUltra::Consultar` | `ultra.js`, `QUERY` | da página, com gesto | `{on, saved}` | não: só lê |
| `RoteiroUltra::Aplicar` | `ultra.js`, `(${pageAction})(true)` ou `(false)` | da página, com gesto | 'on', 'saved' ou 'off' | sim: usa o interruptor do próprio jogo ou só salva a escolha |

O carimbo e o `href` precisam entrar no texto do script por `JSON.stringify`, como hoje, e a
conferência `__huntDoc === carimbo && location.href === href` tem de ficar **dentro** do script.

## `hunt_executor`

Reserva única de navegação, gravação da tentativa antes de navegar, nova conferência depois de
gravar, limpeza do endereço, confirmação de chegada em 60 s e vigia de XP por 5 min.

Diferenças, todas para o lado de recusar:

- Endereço com host internacionalizado (`xn--`, acento) é recusado, como já documentado em `regras`.
- `Limpar` só confirma com `true`; o JS aceitava qualquer valor verdadeiro (o script nunca manda outro).
- Horário ou XP que não sejam números finitos contam como "sem dado"; o JS converteria texto ou nulo.
- Se o sorteio do carimbo falhar, nada é reservado nem gravado e `observar` devolve erro.
- `documento_trocado` numa página já destruída, durante a recarga protegida: o JS lança erro, aqui segue
  como documento comum. Sem efeito prático, porque página destruída não navega.

## `hunt_leitor`

Pede uma leitura por documento, espera 10 s e só aceita a resposta se página, quadro, endereço e
origem forem os mesmos do pedido. `interpretar` separa **legível** (dá para sugerir) de **confiável**
(dá para trocar): bônus negativo, truncado ou repetido, "id" no lugar do slug, slug repetido, campo
em dobro ou número de Outland que não bate derrubam a confiança. Os seletores e campos de `coletar`
continuam sendo hipótese no original; esta porta não os confirma.

Diferenças, para o lado de recusar: `texto` do evento e número de Outland só valem como texto ou
número. O JS converteria uma lista (`["sem evento"]`) em texto; `coletar` nunca manda lista ali.

## `hunt_v2`

O motor do Auto-hunt V2: lê a `/hunt` (a casca chama `tique` a cada 30 s, como o `main.js`), sugere e,
com consentimento, troca. Só troca depois de duas leituras coerentes, com 15 a 45 s entre elas, mesmo
destino, mesmo evento e relógio do evento andando; o executor confere tudo de novo antes de navegar.

**Diferença de segurança (versão que recusa):** no JS, `configurar` aceita `modo: "trocar"` de quem
chamar; a pergunta à pessoa fica só no `main.js`. Aqui `configurar` exige um `Consentimento` daquela
conta, usado uma vez só. Sem ele nada muda e nada é gravado. O caminho é `abrir_caixa(id)` ao mostrar o
aviso e `Caixa::permitir` depois do clique. Se a preferência mudou ou a troca foi retirada com a caixa
aberta, o consentimento não vale mais. Ele também só vale no motor que abriu a caixa: recriar o `Motor`,
mesmo com as linhas do anterior, invalida toda caixa e todo consentimento de antes.
Ao recriar, a casca também descarta as respostas e os alarmes de leitura do motor anterior: os números dos
pedidos recomeçam. Isso não dá consentimento, mas uma leitura velha poderia ser tomada por nova.

Isso protege contra quem chama esquecer a caixa; não prova que ela apareceu. O motor também não sabe se a
conta trocou de página, se o Auto-hunt dela foi desligado sem `revogar_troca`, se o app está bloqueado ou
fechando, nem há quanto tempo a caixa está aberta: a casca confere isso antes de `permitir`, como o
`main.js` faz hoje.

Outras recusas do mesmo tipo:

- **Linhas cruas.** `Motor::novo` passa tudo por `carregar`. O arquivo gravado guarda "trocar", mas entregue
  direto ao motor ele volta como "sugerir".
- **Desligar com o disco falhando.** O JS devolve a preferência antiga e segue trocando de hunt (prova em
  `divergencias` da fixture). Aqui o que a pessoa desligou vale já, na memória, e o erro continua sendo
  devolvido. Ligar ou mudar outro campo continua exigindo a gravação. Ao reabrir, a troca vem sempre
  desligada; as sugestões voltam como estavam no disco.
- **Desligar as sugestões com o modo ainda em "trocar".** É o que a tela manda ao desmarcar a caixa. O
  `main.js` recusa com erro e a troca continua ligada. Aqui isso desliga as duas, sem pedir consentimento.

`revogar_troca` é o que o `main.js` faz por fora ao desligar o Auto-hunt da conta. Conta inexistente
devolve erro ou nulo; o JS lançaria `TypeError`.

## `passe`

Pega o prêmio do dia em todas as contas, em uma, ou sozinho nas contas que pediram (uma por vez, nova
tentativa só depois de 5 min), e lembra às 21h de Brasília. O prêmio é grátis: nenhum caminho aqui
compra nada. Mesmo assim o clique acontece na conta da pessoa, por isso a porta recusa em dois casos em
que o original seguia:

1. **Clique sozinho sem reconferir.** O JS monta a fila uma vez e só depois atende as contas, uma a uma,
   e cada uma pode levar dezenas de segundos. Se nesse meio-tempo a pessoa ampliasse a conta, desligasse
   a opção ou a conta trocasse de página, o clique saía do mesmo jeito. Aqui cada conta é conferida de
   novo na vez dela. A conta pulada não gasta a espera de 5 min.
2. **Resultado de conta trocada.** O JS gravava estado, aviso e histórico pelo número da conta, mesmo se
   a página já fosse outra. Aqui a resposta é descartada e, no "pegar", volta como `erro`.

A seção `divergencias` da fixture guarda a prova de que o original fazia isso; o teste exige que a porta
não faça. Estranhezas mantidas iguais: sem nenhuma conta aberta, o lembrete das 21h já conta como dado
naquele dia.

Mais duas estranhezas iguais ao original: se outra leitura disser "nada" enquanto a conta espera na fila,
ela ainda recebe o script de pegar (o próprio script confere o prêmio antes de clicar); e o bloqueio do
app não veta o Passe.

O que a casca precisa garantir:

- **Fechamento:** com o app fechando, `pular` responde `true` e `abertas` vem vazia. O original não olha o
  fechamento.
- **Conta fechada ou trocada:** tirar de `abertas` e **depois** chamar `esquecer`. Ele encerra os pedidos da
  página antiga e a fila segue. No original, sem essa resposta o Passe ficaria ocupado para todas.
- **Resposta sempre:** toda consulta de página ainda aberta precisa voltar, inclusive com erro. Não há prazo
  aqui, como no original: sem resposta, o Passe fica ocupado.

## `ultra`

Liga ou desliga o ULTRA do jogo em todas as contas, uma de cada vez, só quando a pessoa usa o botão, e
relê tudo no fim. Depois de uma página carregar, relê em 8 s e em 25 s.

Diferença, para o lado de recusar: o JS montava a lista uma vez e só conferia se a página ainda estava
viva. Aqui, se a conta fechou ou trocou de página enquanto as anteriores eram atendidas, a página antiga
não recebe clique, e a resposta de uma página antiga não vira estado da conta nova. A prova de que o
original fazia isso está em `divergencias` e `trocadas` da fixture.

Valem as três garantias do Passe. O ULTRA não tem `pular`: com o app fechando, `abertas` vazia é o que para
uma aplicação já começada. O bloqueio do app não para, como no original; se deve parar, é decisão de produto.

## O que esta porta não prova

- Os scripts de página não foram portados nem executados aqui: a resposta deles é simulada.
- Nada foi testado com o jogo de verdade, com rede ou dentro de um app em Rust.
- A trava que impede Passe e ULTRA durante a navegação da caça fica hoje no `main.js`
  (`huntExecutor.busy()`); a casca em Rust precisa refazê-la com `Executor::ocupado` e `pular`.
- O bloqueio do aplicativo chega à caça pela amostra (`locked`). O Passe sozinho e o ULTRA não o
  consultam, como no original.
