# lives: Twitch e Kick

Porta da lógica das lives. Nada aqui abre janela, rede ou arquivo: relógio, janelas, sessão e avisos entram por trait ou parâmetro.

| JS | Rust | O que fica com quem integra |
|---|---|---|
| `src/twitch-farm.js` | `twitch_farm.rs` | `READ_SCRIPT` e `CLAIM_SCRIPT` |
| `src/twitch-runner.js` | `twitch_runner.rs` | janela, cookie e temporizador (trait `Ambiente`) |
| `src/twitch-view.js` | `twitch_view.rs` | a tela |
| `src/lives-recompensas.js` | `lives_recompensas.rs` | os scripts que clicam e leem o saldo |
| `src/lives-memory.js` | `lives_memory.rs` | leitura da memória (trait `AmbienteMemoria`) |
| `src/lives-runner.js` | `lives_runner.rs` | janelas, sessão e temporizador (trait `Ambiente`) |
| `src/lives-view.js` | `lives_view.rs` (só o modelo) | a janela de verdade, a sessão isolada e os prazos |
| `src/kick-watch.js` | `kick_watch.rs` | registrar e notificar os avisos |
| `src/kick-bridge.js` | `kick_bridge.rs` (só a validação dos pedidos) | o servidor em `127.0.0.1` |

Reaproveitado, sem copiar: `regras` (`lives_policy`, `twitch_farm_rules`, `jsval`, `jsurl`), `kick` (`priority`), `monitor::js`,
`registro::tempo`, `util::format`. Apoio próprio: `js.rs` (`String(valor)` que lança) e `endereco.rs` (`pathname` e `href` do `new URL`).

## Scripts da página: continuam em JavaScript

O Rust só diz **qual** script rodar, e nenhum teste daqui os executa. Quem integra guarda o texto: os de `lives_view` e do saldo estão em
`ponte/src/live.rs` e `ponte/src/recompensas.js`, com teste de que são iguais aos do app atual. Os que clicam (`Bau` e `Daily`) não existem no app em Rust.

Diferença de propósito em `lives_recompensas::finish`: no Daily, só pegar o prêmio zera as falhas, e um painel aberto sem o botão conta como uma.
`gerar-lives-runner.cjs` aplica a mesma regra ao gerar os roteiros.

| Rust | Script no JS original |
|---|---|
| `twitch_farm::Script::Leitura` / `Resgate` | `READ_SCRIPT` / `CLAIM_SCRIPT` de `twitch-farm.js` |
| `lives_view::Script::Estado` | `playerStatus` de `lives-view.js` |
| `lives_view::Script::Qualidade { ligada }` | `qualityPreference(ligada)` de `lives-view.js` |
| `ScriptRecompensa::Saldo { kick }` | `parsePoints` da Twitch, ou `screenPoints` + `parsePoints` de `kick-userscript.js` |
| `ScriptRecompensa::Bau { kick }` | `chest`, com `safeButton` e `clickable` |
| `ScriptRecompensa::Daily { follow }` | `daily`, com `safeButton`, `clickable` e `dailyPick` de `kick-userscript.js` |
| `kick_bridge::Decisao::Script` | o userscript inteiro (`kick-userscript.js`) |

Os de `lives_view` rodam no mundo isolado e **começam por** `if (location.href !== <Janela::url()>) throw Error();`.

## Contrato para quem integra

- Onde o JS espera uma promessa, o Rust entrega um **pedido numerado** e quem integra devolve a resposta com o mesmo número.
  Resposta atrasada, repetida ou de uma janela já fechada é ignorada, como no original.
- `lives_view::Janela` devolve uma lista de `Comando`: executar **na ordem**. Comando com `prazo_ms` precisa de temporizador;
  se vencer, chamar `venceu(op)`.
- Antes de `navegou`, `ler` e `recompensa`, informar o endereço atual com `definir_url`.
- A sessão das lives deve negar permissões, captura de tela, downloads e janelas novas, e a live nasce sem som. São chamadas
  diretas ao Electron em `lives-view.js`, sem decisão a portar: a integração precisa repeti-las.
- `same_token` recebe a comparação em tempo constante de fora (`subtle`, já usado no crate `remoto`). Não usar `==` em produção.
- O servidor da ponte escuta só em `127.0.0.1`, com os prazos `REQUEST_TIMEOUT_MS` e `HEADERS_TIMEOUT_MS`.

## O que NÃO é igual

Em entrada de fora, o Rust é feito para recusar a mais do que o JS. Isso não é uma promessa de paridade
exaustiva: a paridade medida é a dos roteiros e fixtures deste crate, não uma prova para qualquer entrada.
Os casos conhecidos em que o Rust aceitava algo que o JS recusa (autoridade com `@` e host vazio fora da
web, como `foo://:@/...`, e host `.playback.live-video.net` sem rótulo, nas regras) foram corrigidos e
têm teste dirigido.

1. **Corpo da ponte da Kick:** `1e400`, metade de par (`"\ud800"`) e mais de 128 níveis são lidos pelo `JSON.parse` e recusados aqui com 400.
   Aquele relatório se perde e a aba manda outro em 30 s. O leitor completo existe (`remoto::jsjson`), mas traria a cripto para este crate.
2. **Endereço com host internacionalizado** (`bücher.kick.com`, `xn--`) ou `file:` é recusado. No relatório da Kick, a `url` fica vazia.
3. **Corte de texto no meio de um emoji:** o JS deixa meia letra; o Rust corta antes dela.
4. **Fuso:** `twitch_view::view_of` recebe o fuso em minutos; o JS usa o do sistema.
5. **Estado `null` em `view_of`:** o JS lança; aqui vale como estado vazio.
6. **Comando sem valor** (`config`, `close`, `reload`): o `TypeError` do JS vira `Err`, depois dos mesmos efeitos.
7. **Relógio inválido ao resgatar:** o JS lança no `toISOString`; aqui falta só a hora do resgate.
8. **Tipos fechados:** `kick_watch::Ajustes` e os nomes das lives oficiais já chegam com o tipo certo; o JS converteria na hora.

## Fixtures e prova

Geradas rodando o JS original com entradas inventadas e congeladas em `tests/fixtures/`. O teste só lê o JSON.
O que tem estado usa roteiros em sequência (dirigidos e sorteados com semente fixa), comparando efeitos e estado a cada passo.

```sh
for g in rust/crates/lives/tests/gerar-*.cjs; do node "$g"; done   # não muda nenhum byte
cd rust && cargo test --locked --offline -p lives
```
