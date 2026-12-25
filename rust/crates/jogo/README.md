# jogo: orquestração da caça, do Passe e do ULTRA

Portas em Rust dos módulos que **agem** no jogo. São máquinas de estado: relógio, disco, avisos,
temporizadores e páginas entram por um `trait`, e cada `await` do JS vira um pedido numerado que a
casca do app responde depois. O crate não navega, não clica e não lê nada por conta própria, e ainda
não está ligado a nenhum app: o app em uso continua sendo o Electron.

| Módulo Rust | JS original | Fixture |
| --- | --- | --- |
| `hunt_executor` | `src/hunt-executor.js` | `tests/fixtures/hunt_executor.json` |
| `hunt_leitor` | `src/hunt-leitor.js` | `tests/fixtures/hunt_leitor.json` |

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

## `hunt_leitor`

Pede uma leitura por documento, espera 10 s e só aceita a resposta se página, quadro, endereço e
origem forem os mesmos do pedido. `interpretar` separa **legível** (dá para sugerir) de **confiável**
(dá para trocar): bônus negativo, truncado ou repetido, "id" no lugar do slug, slug repetido, campo
em dobro ou número de Outland que não bate derrubam a confiança. Os seletores e campos de `coletar`
continuam sendo hipótese no original; esta porta não os confirma.

Diferenças, para o lado de recusar: `texto` do evento e número de Outland só valem como texto ou
número. O JS converteria uma lista (`["sem evento"]`) em texto; `coletar` nunca manda lista ali.
