# monitor — partes puras de game-watch e monitor

Porta em Rust de `src/game-watch.js` (lógica do estado do jogo, sem Electron) e
das funções puras de `src/monitor.js`. Sem DOM, rede, timers ou estado de
conta: relógio entra por parâmetro e as entradas/saídas são JSON
(`serde_json::Value`).

| Módulo Rust | JS original | Fixture |
| --- | --- | --- |
| `game_watch` | `src/game-watch.js` | `tests/fixtures/game_watch.json` |
| `monitor` | `src/monitor.js` (só `nextDaily`, `memoryLimit`, `PLACE_NAMES` e a regra interna `isSlow`) | `tests/fixtures/monitor.json` |
| `js` | apoio interno (semântica de texto/número/verdade do JS) | testes unitários no próprio arquivo |

## O que a porta expõe

### `game_watch`

- `EstadoJogo::novo()`: o objeto devolvido por `createGameState`. O relógio é
  passado em cada chamada: `agora` (ms, como `now()`) e `mono` (ms, como
  `performance.now()`). Os callbacks `discarded` e `record` do original viram
  os registros `descartes()` e `gravacoes()`. `tomar_gravacoes()` entrega e esvazia as listas: no app
  elas cresceriam sem parar.
- `on_frame(&Value, agora, mono) -> Vec<Value>`: processa um quadro do
  WebSocket (`welcome`, `estado`, `torre`, `batalha`, `drop.raro`,
  `lendario.captura`) e devolve os eventos de aviso.
- Todas as consultas do objeto original: `place`, `place_for`, `hunt`,
  `choice_window`, `choice_clock`, `choice_clock_issue`, `choice_handshake`,
  `choice_policy_issue`, `choice_policy_input`, `choice_fields`,
  `choice_blocks_swap`, `socket_opened`, `socket_closed`, `reset`,
  `set_probe`, `pace`, `idle_for`, `safe_to_hibernate`, `safe_to_reload`,
  `auto_hunt_snapshot`, `nick`, `entrada_estoque`, `app_lives`,
  `live_signals`, `lives`, `kick`, `problem`, `problem_com`,
  `mobile_reading`, `summary`, `vote`, `stats`, `tower`, `in_center`,
  `active_id`, `trainer_level`, `team`, `type_chart`, `amplification`,
  `probe_age`, `connection_id`.
- `purchase_text(&Value) -> Option<String>`: `purchaseText`; devolve `None`
  onde o JS lança `TypeError` (entrada `null`).
- Constantes `RARE_DROPS` e `SESSION_DROPS` (o `RARE_DROPS` do JS é um `Map`).

### `monitor`

- `next_daily(hour, from)`: `nextDaily(hour, from)` no fuso padrão do monitor
  (`America/Sao_Paulo`).
- `memory_limit(limit_mb, baseline)`: `memoryLimit`.
- `place_names()` / `place_name(place)`: `PLACE_NAMES`.
- `is_slow(pace)`: `isSlow(pace)` (expressão interna do original, lida e
  congelada na fixture).

## Fixture e prova

As fixtures são geradas rodando o JS original com entradas sintéticas e
ficam congeladas no repositório:

```sh
node rust/crates/monitor/tests/gerar-game-watch.cjs
node rust/crates/monitor/tests/gerar-monitor.cjs
. /home/node/.openclaw/workspace/ferramentas-rust.sh
cd rust && cargo test --locked -p monitor
```

- `gerar-game-watch.cjs`: 80 roteiros escritos à mão + 20 roteiros aleatórios
  determinísticos (semente fixa, 110 passos cada), totalizando 3.601 passos
  com relógio (`now` e `performance.now`) e `Symbol` controlados, mais 25
  casos de `purchaseText` e 5 diferenciais de parser com strings brutas
  (`1.000000000000000110`, `1e400`, `"\ud800"`, 130 arrays aninhados e o
  controle `0`), comparando `choiceBlocksSwap`, `safeToHibernate`,
  `safeToReload` e `place` com o JS original. Cada passo grava o retorno,
  `stats`, as gravações e os descartes novos.
- `gerar-monitor.cjs`: 1.107 casos de `nextDaily` (horas inteiras e
  fracionárias, viradas de dia/ano/bissexto, foras de faixa, guarda de 1 s),
  29 de `memoryLimit`, o objeto `PLACE_NAMES` e 26 de `isSlow`. O `isSlow`
  não é exportado; o gerador lê a expressão original de `src/monitor.js`,
  avalia e guarda também o texto da expressão, que o teste Rust confere.

Os testes Rust leem só `tests/fixtures/*.json` via `include_str!`; não usam
`git show` nem histórico. O gerador cobre zero x ausente, tipos errados,
limites, datas, texto com acento/emoji/controle, entrada malformada e
exceções do JS (registradas como `erro`).

## O que NÃO é igual

### Geral

- **Relógio**: o JS chama `now()` e `performance.now()` várias vezes dentro
  de uma mesma chamada; a porta recebe um `agora` e um `mono` por chamada.
  Com relógio congelado por passo (como na fixture) é idêntico. Com relógio
  real a diferença é de microssegundos e não muda nenhuma decisão.
- **Símbolos**: `connection`, `sessaoEstoque` (e `connectionId`) são `Symbol()`
  no JS. A porta usa inteiros crescentes na mesma ordem de criação
  (`socketOpened`/welcome); a fixture converte cada símbolo para o seu número.
  A identidade ("é a mesma sessão/conexão?") é preservada.
- **Sets**: `liveSignals().online/offline` são `Set` no JS; `JSON.stringify`
  os transformaria em `{}`. A fixture os converte para listas ordenadas (ordem
  de inserção) e a porta devolve listas.
- **JSON**: não carrega `undefined`, `NaN`, `Infinity`, funções, getters,
  `BigInt` nem símbolos. `JSON.stringify` normaliza `NaN`/`Infinity` para
  `null` e omite `undefined`; a porta faz o mesmo ao montar `Value`
  (`numero_json`). O parse de decimais usa `float_roundtrip` do `serde_json`
  para bater com o `JSON.parse` (ex.: `1.000000000000000110` → `1`, e não
  `1.0000000000000002`). Ainda há incompatibilidades de parser: o `JSON.parse`
  aceita `1e400` como `Infinity`, surrogate solto (`"\ud800"`) e aninhamento
  profundo (130 arrays); `serde_json` rejeita esses quadros. Para não manter
  autorização antiga, qualquer falha de parse do `serde_json` marca uma
  ressincronização pendente: `safeToHibernate` e `safeToReload` ficam falsos,
  `choiceBlocksSwap` fica verdadeiro e a política de escolha é negada até um
  welcome (com `estado` objeto/lista) ou um estado `cheio` ser aplicado, ou
  `reset()`. Quando o Node também rejeita o quadro, a porta apenas fica mais
  restritiva; nunca libera o que o Node recusaria.
- **Igualdade**: a paridade é semântica (JSON parseado). A ordem das chaves
  no JSON bruto segue o `Map` do `serde_json`; listas preservam a ordem.
  Inteiros seguros saem como inteiros e o resto como fração, como no
  `JSON.stringify`.
- **Texto**: `text()` reproduz `String(value ?? '')`, troca U+0000–U+001F por
  espaço, `trim` do ECMAScript (sem U+0085, com U+FEFF) e corte em unidades
  UTF-16. Se o corte cair no meio de um emoji, o JS devolve um surrogate
  solto (que JSON não representa); a porta para antes do par. `toLowerCase`/
  `toUpperCase` usam o mapeamento Unicode padrão (os padrões de canal/nome
  aceitam só ASCII).
- **`purchaseText`**: com `p` `null`/ausente o JS lança `TypeError`; a porta
  devolve `None`. Com primitivos (`5`, `"x"`, `true`) e listas o JS não lança
  e a porta devolve o mesmo texto. `toLocaleString('pt-BR')` foi reproduzido
  para inteiros (agrupamento com `.`), incluindo `1e21`.
- **`PROBE`**: o script que roda dentro da página (DOM, `localStorage`) não
  foi portado; é código de página, não lógica pura. `RARE_DROPS`/`SESSION_DROPS`
  estão expostos como constantes.
- **Callbacks**: `discarded(stats, expected)` e `record(key)` viram
  `descartes()` (com `{ignored, expected}`) e `gravacoes()` (0 captura brilhante,
  1 lendário, 2 abate). O JS passa o objeto `stats` vivo; a porta registra o
  contador de ignorados no momento do descarte.

### `game_watch`

- Regras estranhas do original preservadas de propósito: welcome/estado com
  `estado` inválido chama `discard()` mas continua (marca `welcomed`, tenta
  calibrar); `rewardFloor` é gravado sempre que `fields.torre.escolha` é
  verdadeiro e `andar` é inteiro seguro, mesmo com prazo inválido;
  `reset()` não limpa `connection`, `sessaoEstoque`, `probeAt`, `typeChart`,
  `amplification`, `towerRotation`, `estoqueCamposEm`, `estadoLidoEm` nem
  `stats`; `merge` com lista (`estado: []`) atualiza campos numéricos e não
  `estadoLidoEm`.
- `appLives`/`liveSignals` embutem as poucas regras de `lives-policy.js` que
  o game-watch usa (`channel` e `officialRows`). O crate `regras` de outro
  lote não é dependência deste crate (branches separadas); a lógica copiada
  é a mínima: Twitch `[A-Za-z0-9_]{3,25}` em minúsculas, Kick `[a-z0-9_-]{2,25}`
  em minúsculas, `aoVivo`/`ativo` estritos e `viewers` inteiro seguro > 0.
- `choicePolicyInput` recebe `principalId` como `Value`; no JS o argumento
  pode ser qualquer valor (o `Map.has` é estrito).
- `problem_com` recebe as opções já numéricas (`OpcoesProblema`); o JS aceita
  qualquer valor destruturável (`problem({stuckMs: ...})`). A fixture cobre
  objetos com e sem cada campo.

### `monitor`

- **`nextDaily`**: só o fuso padrão (`America/Sao_Paulo`), com offset fixo
  UTC-3. O Brasil não tem horário de verão desde 2019; para datas anteriores
  (ex.: 2018, UTC-2) o `Intl` do JS diverge. Outros fusos passados por
  parâmetro não são atendidos. Para `from` fora do intervalo representável
  (`|from| > 8.64e15` ou não finito) o JS lança `RangeError`; a porta devolve
  `NaN`. `hour` fracionário é truncado como em `Date.UTC`.
- **`memoryLimit`**: `limitMb`/`baseline` são `Value`; a coerção é a de
  `Math.max`/`Math.round` do JS (`null` → 0, texto numérico → número, texto
  inválido → `NaN` → `null`). Ausente vira `undefined` → `NaN`.
- **`isSlow`**: recebe `Option<&Value>` (ausente = `undefined`).
- **`createMonitor` não foi portado**: timers, depurador do Chromium,
  notificações, `executeJavaScript`, recarga de memória, votos, listas de
  avisos e "últimos avisos" dependem de Electron/relógio/rede e ficam fora das
  partes puras. A regra `isSlow` foi portada à parte.

## Testes

- `cargo test --locked --offline -p monitor`: 16 testes (4 unitários de `js`,
  7 de `game_watch`, 5 de `monitor`).
- `tests/game_watch.rs`: replay dos 100 roteiros (3.601 passos), 25 compras,
  diferenciais de parser com strings brutas, invalidação/ressincronização de
  permissões, entradas inválidas que nunca autorizam, limite de quadro em
  UTF-16 e entrada que não é alterada.
- `tests/monitor.rs`: `nextDaily` (1.107), `memoryLimit` (29), `PLACE_NAMES`,
  `isSlow` (26) e viradas/limites de `nextDaily`.
