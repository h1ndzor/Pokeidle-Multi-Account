# hunt — portas puras da caça e do auto hunt

Portas em Rust dos módulos puros do jogo. Cada arquivo em `src/` corresponde a
um módulo JS; o relógio entra por parâmetro e os estados são JSON puro
(`serde_json::Value`), sem tocar em tela, processo principal ou disco.

| Módulo Rust | JS original | Fixture |
| --- | --- | --- |
| `ranking` | `src/hunt-ranking.js` | `tests/fixtures/hunt_ranking.json` |
| `evento` | `src/hunt-evento.js` | `tests/fixtures/hunt_evento.json` |
| `cotas` | `src/hunt-cotas.js` | `tests/fixtures/hunt_cotas.json` |
| `intervalo` | `src/hunt-intervalo.js` | `tests/fixtures/hunt_intervalo.json` |
| `decisao` | `src/hunt-decisao.js` | `tests/fixtures/hunt_decisao.json` |
| `auto_hunt` | `src/auto-hunt.js` | `tests/fixtures/hunt_auto_hunt.json` |

As fixtures são geradas rodando o JS original com entradas sintéticas:

```sh
node rust/crates/hunt/tests/gerar-ranking.cjs
node rust/crates/hunt/tests/gerar-evento.cjs
node rust/crates/hunt/tests/gerar-cotas.cjs
node rust/crates/hunt/tests/gerar-intervalo.cjs
node rust/crates/hunt/tests/gerar-decisao.cjs
node rust/crates/hunt/tests/gerar-auto-hunt.cjs
cd rust && cargo test -p hunt
```

`js.rs` é só um apoio interno (texto, números, datas e comparações do
JavaScript), não porta nenhum módulo do app.

## O que NÃO é igual

- Entradas com getters que lançam exceção (testadas no JS) não existem em JSON;
  no Rust o valor simplesmente não está no objeto. Para os módulos que já
  capturam exceções (`ranking`, `evento`, `cotas`, `intervalo`, `decisao`) o
  resultado é o mesmo de um valor ausente/inválido.
- Um objeto JSON com chave `toString` própria (valor não chamável) é
  representável e faz o JS lançar `TypeError` ao coagir (`now - t`, `a >= b`).
  Em `auto_hunt::decide` isso vira `Err(CoercaoInvalida)`; objetos sem
  `toString` próprio continuam virando `"[object Object]"`/`NaN`, como no JS.
- Cortes de texto usam unidades UTF-16 como o `slice` do JS. Se o corte cair no
  meio de um par substituto (emoji), o Rust para antes do par; o JS poderia
  devolver um surrogate solto, que JSON não consegue representar.
- `NaN`/`Infinity` diretos não são representáveis em JSON; para os valores
  JSON que o app grava, os resultados são os das fixtures. Strings como
  `"1e999"` continuam virando infinito e são rejeitadas onde o JS rejeita.
- `auto_hunt::decide` devolve `Result`, porque o `decide` original lança
  `TypeError` em estado nulo/ausente, `memory.attempts` que não seja lista ou
  coerção de objeto com `toString` próprio não chamável; o relógio é `f64` (o
  JS aceita coerção de outros tipos) e `history` exige o `now` explícito (o JS
  usa `Date.now()` quando omitido).

## Módulos

### `ranking`

Porta de `src/hunt-ranking.js`. `normalizar_ranking` devolve `Vec<Value>`;
`melhor_por`, `melhor_outland` e `eh_outland` reproduzem os apelidos, o corte
de 500 linhas, a deduplicação por slug, os limites de número e o desempate.
`campos()` expõe o mapa de apelidos `CAMPOS` como JSON.

### `evento`

Porta de `src/hunt-evento.js`. As duas expressões regulares de bônus (número
antes do `%` ou tipo antes do número), o marcador `evento\s*!`, o limite de 500
unidades do texto e o relógio `H:MM:SS`/`MM:SS` (máximo 32 caracteres, teto de
7 dias) são feitos à mão, sem crate de regex. Retorna sempre o objeto
`{ ativo, bonusXp, bonusFarm, bonusShiny, restaSegundos }`.

### `cotas`

Porta de `src/hunt-cotas.js`. O estado continua JSON puro; `estado_inicial`,
`registrar`, `restante`, `escolher_objetivo`, `serializar`, `desserializar` e
`sanear` recebem/entregam `serde_json::Value`. A virada padrão é 18:00 em
UTC-3, com `viradaHora`/`viradaMinuto`/`fusoMinutos` limitados como no JS.
`serializar` reproduz a ordem de chaves e a formatação de números do
`JSON.stringify`. A fixture tem roteiros gravados (`inicial`, `registrar`,
`restante`, `escolher`, `serializar`, `desserializar`) que encadeiam os
estados, além dos casos diretos.

### `intervalo`

Porta de `src/hunt-intervalo.js`. `pode` só consulta e nunca grava carimbo;
`registrar_aceite` grava depois do aceite. O estado `{ versao, aceitas }` é
JSON puro (até 2000 carimbos, saneados antes e depois do corte), com teto
padrão de 3 por hora e 12 por dia, intervalo padrão de 600 s (120 s a 24 h) e
relógio para trás sem recuar carimbo. `serializar` reproduz o JSON compacto
e os roteiros gravados cobrem intervalo, teto por hora, teto por dia,
relógio para trás e roundtrip.

### `decisao`

Porta de `src/hunt-decisao.js`. `decidir` recebe o objeto de entrada do app e
devolve sempre `{ acao, destino, motivo }` com as mesmas mensagens em
português e a mesma ordem de recusas (configuração, estado/vetos, relógio,
última troca, evento, ranking, hunt atual, carência). Usa a porta `ranking`
duas vezes como o original (normaliza e consulta `melhor_por`/`melhor_outland`).

### `auto_hunt`

Porta de `src/auto-hunt.js`: `decide`, `valid_slug`, `valid_prefs`, `history` e
`FRESH`. `decide` devolve `Result<Value, ErroDecidir>`: os casos em que o JS
lança `TypeError` viram `EstadoInvalido` (estado nulo), `TentativasInvalidas`
(`memory.attempts` não-lista) ou `CoercaoInvalida` (objeto com `toString`
próprio não chamável em `memory.attempts`, em `enteredAt` ou em `prev.since`
na comparação de continuidade); o resto devolve o objeto
`{ action, reason, memory, slug? }`. A fixture tem casos diretos com memória
explícita e cinco roteiros com memória encadeada (cinco minutos no Centro,
troca autorizada, falha/pausa do celular/desligar, limite por hora e troca
não autorizada).
