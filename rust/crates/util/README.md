# util

Porta dos módulos utilitários de `src/` (Electron) para Rust, com o mesmo comportamento.
Um arquivo por módulo JS; a paridade fica em `tests/fixtures/<modulo>.json`, gerado pelo
script `tests/gerar-<modulo>.cjs` (que roda o JS original com entradas sintéticas,
inclusive casos de borda) e congelado no repositório. O teste Rust só lê o JSON.

Dependências: apenas `serde_json` (do workspace), com `float_roundtrip` para ler decimais
como o `JSON.parse` (sem dependência nova; mesmo recurso já usado em `monitor`).

## Convenções de paridade

- **Números**: inteiros exatos até 2^53 passam por aritmética exata; acima disso, o
  comportamento espelha o JS (dígitos curtos do double). Não-finito vira `null` no JSON,
  como `JSON.stringify` faz.
- **Datas**: os módulos que no JS recebem `Date` (schedule, quiet-hours) recebem os campos
  locais da data (`wd` = dia da semana 0=domingo, `h`, `m`). Os geradores de fixture fixam
  `TZ=America/Sao_Paulo` para determinismo.
- **Erros**: onde o JS lança, a porta devolve `Err`. A string é o nome do tipo do erro do JS
  (`TypeError`, `RangeError`) ou a mensagem quando o original lança `Error` com texto
  (`"Perfil inválido"`, `"Aparência inválida"`).
- **-`0`/NaN/Infinity** na fixture de format entram como marcadores de texto (`"-0"`,
  `"NaN"`...), porque o JSON não os representa.

## O que NÃO é igual (consciente)

- `format`: o `Intl.NumberFormat('pt-BR')` é reimplementado (tabela compacta do CLDR pt-BR:
  mil, mi, bi, tri; acima de 1e12 segue com "tri"; sem separador de milhar até 9999 no slot
  "tri"). Entradas fracionárias escolhidas nos testes não caem em empates indecidíveis de
  ponto flutuante; inteiros são exatos.
- `light-mode`: texto cortado em unidades UTF-16 como o JS; um corte no meio de um par de
  surrogate viraria U+FFFD (`String` do Rust não guarda surrogate solitário) — as fixtures
  não têm esse caso. `enabled` entra como lista de permitidos (no JS é um predicado).
- `shortcuts`: comprimento conta caracteres (no JS, unidades UTF-16; igual para as entradas
  ASCII dos testes). A checagem de protótipo do `valid` não tem equivalente via JSON
  (objetos de `JSON.parse` sempre têm `Object.prototype`).
- `hidden-economy`: o objeto `win` entra como os booleanos `visible`/`minimized`;
  `apply` devolve a visibilidade em vez de chamar `view.setVisible`.
- `schedule`/`quiet-hours`: objetos "hostis" com getters que lançam não existem em
  `serde_json`; os caminhos de `try/catch` desses casos viram comportamento normal.
- `performance-profiles`/`setup`: igualdade de `alerts`/`profile` é por valor (no JS, por
  referência); as fixtures usam primitivos justamente para isso valer a mesma coisa.
  A leitura segue a ordem do original: perfil desconhecido nem lê `memory`; `memory`
  número/texto/lista ou sem `enabled` NÃO lança (vira "sem dado"), só `c` nulo e
  `memory` nulo/ausente lançam `TypeError`. No `apply`/`restore`, gravar `enabled` em
  `memory` que não é objeto não faz nada (o módulo JS não é strict: `5.enabled = x`
  ignora; em lista, a propriedade não serializa) e `id` ausente apaga a chave
  `performanceProfile` do config (undefined no JS). No `restore`, config que não é
  objeto (número, texto, booleano, lista, nulo) lança `TypeError`: as três primeiras
  atribuições ignoram, mas `c.memory` é undefined e `undefined.enabled = ...` lança.
- `schedule.decision`: a guarda segue a ordem do JS (`+date` finito passa — `null` vira 0;
  `mono`/`until` depois) e o `TypeError` do original é replicado onde ele lança:
  `null.enabled`, `date.getDay()` com `enabled` verdadeiro e `ranges` ausente/não lista
  ou `days` ausente/número/nulo/objeto (na faixa avaliada — o `some` para no primeiro
  `true`). `days` em TEXTO não lança no JS ("0123456".includes(dia) por substring) e
  aqui também não. Fora desses caminhos, pref hostil não derruba (a porta devolve
  `false`/`None` onde o JS lançaria).
- `setup.changes`: as fixtures não exercem `names` faltando para o id (lançaria
  `TypeError` no JS; a porta devolve `Err("TypeError")` nesses caminhos).

## Sem fixture

- `autostart`: só as funções puras de `src/autostart.js` (`suportado`, `iniciado_pelo_windows`, `inicio_escondido`,
  `comando_de_inicio`); o objeto `app` do Electron e o registro do Windows ficam em `rust/app/src/sistema.rs`.
  Os testes ficam no próprio módulo.
- `performance_profiles` (`describe_sem_memoria`/`active_sem_memoria`): só existem na porta, sem contraparte no JS.
  No app em Rust a recarga por memória não existe, então elas tiram o rótulo dela das prévias e da comparação do
  perfil ativo; as funções originais (`describe`/`active`) continuam com paridade e fixture.
