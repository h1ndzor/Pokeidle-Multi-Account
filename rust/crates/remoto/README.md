# remoto: alertas remotos e acesso pelo celular

Porta das partes puras de:

| JS | Rust | O que ficou de fora |
|---|---|---|
| `src/remote-alerts.js` | `remote_alerts.rs` | o `fetch` e o `setTimeout` (ficam com quem integra) |
| `src/mobile-auth.js` | `mobile_auth.rs` | `node:crypto` (entra pelo trait `Cripto`) |
| `parse()` de `src/mobile-server.js` | `mobile_auth::ler_corpo` | o resto do servidor HTTP |
| `validOp` de `src/mobile-actions.js` | `mobile_actions.rs` | a fila de ações |
| `src/mobile-snapshot.js` | `mobile_snapshot.rs` | `silences` de `quiet-hours.js` (entra pelo trait `Silencio`) |

Apoio: `js.rs` (comportamentos do JS), `jsjson.rs` (leitor igual ao `JSON.parse`), `jsurl.rs` (o pedaço do `new URL` usado aqui).

## Regra de segurança

O Rust nunca aceita o que o JS recusa. Onde não dá para reproduzir igual, o Rust **recusa a mais** e está escrito abaixo.
Os testes conferem a direção: em toda divergência o JS aceitou e o Rust recusou, nunca o contrário.

- **Texto de fora** (corpo dos pedidos do celular, resposta do Telegram) passa por `jsjson`, que lê tudo o que o `JSON.parse` lê:
  `1e400` vira infinito, `"\ud800"` vira metade de par guardada em UTF-16, aninhamento fundo não estoura a pilha (leitura e
  descarte iterativos). Assim não existe texto que o JS leia e o Rust não, e nenhuma decisão antiga fica valendo por causa disso.
- Números das fixtures: `serde_json` com `float_roundtrip`.
- Cripto, rede, relógio e preferências entram por trait. Nada aqui abre conexão ou arquivo.

## O que não é igual ao original

### Alertas remotos
- **Fila síncrona.** O JS chama `pump()` dentro do `forward`; aqui `encaminhar` só põe na fila e quem integra chama `despachar`,
  envia o pedido devolvido, e chama `concluir` com a resposta e `fim_do_intervalo` depois de `GAP_MS`. O prazo de 10 s
  (`TIMEOUT_MS`) e o cancelamento de `pausar` também ficam com quem integra: `pausar` devolve as fichas em envio para cancelar.
  A ordem dos efeitos (tela, confirmações, espera, pedidos) é a mesma do JS nos 30 roteiros gravados. Só a hora relativa entre
  `done` de um resumo/teste e o `changed` de outro envio cancelado junto não é comparada (no JS depende das microtarefas).
- **Destino.** O JS junta `canal|chat` em texto; o Rust compara as partes. Valores que a concatenação confunde
  (`123` e `"123"`, objetos diferentes que viram `[object Object]`) contam como destino trocado: o Rust não envia.
  `destination` objeto ou lista nunca é igual (no JS seria comparação por referência).
- **ntfy.** Endereço com rótulo vazio (`a..b`, ponto no fim), rótulo `xn--` ou IPv4 fora da forma canônica de quatro partes
  decimais (`0x7f.0.0.1`, `127.1`, `01.2.3.4`, `4294967295`) é recusado, mesmo o Node aceitando: evita IDNA e a reescrita de
  IPv4 do `new URL`, que mudariam o host do pedido. 119 dos 4.188 segredos da fixture caem aqui.
- `buildRequest` só monta com preferências prontas (`ready`); o JS montaria com qualquer coisa.
- `configured()` com preferências que lançam: o JS lança, o Rust devolve `false`. `discoverChat()` com preferências que
  lançam devolve a mensagem de "Cole o token...". Resposta do Telegram que não é JSON: o JS devolve a mensagem do
  `SyntaxError`; o Rust, `ERRO_ILEGIVEL`.
- Nome e id do chat terminados em metade de par (corte em 40 unidades UTF-16) saem com U+FFFD: `String` não guarda a metade.
  O id não muda de validade com isso: `validChat` recusa os dois.
- Entradas que o JS aceitaria de outros tipos (título número, tipo número) não existem no Rust (`Option<String>`).

### Autenticação do celular
- **Cripto pelo trait `Cripto`**: `chave_p256` (SPKI DER já conferido como EC P-256), `sha256`, `verificar` (ECDSA P-256,
  assinatura IEEE P1363), `inteiro_aleatorio`, `bytes_aleatorios`. Nos testes, uma implementação repete as chamadas reais do
  Node gravadas pelo gerador; **a implementação real para produção não está neste crate** (precisa de uma biblioteca de
  curvas, fora da regra "só serde").
- **Origem.** Só `https://host[:porta]` já canônico, host de letras minúsculas, dígitos, hífen e ponto. IPv6, rótulo vazio,
  ponto no fim, `xn--` e sublinhado são recusados (o Node aceita). A origem real do app (`*.ts.net`) passa.
- `timingSafeEqual` com tamanhos diferentes (código sorteado fora da faixa) lança no JS; o Rust devolve 400, que é o que o
  servidor responde ao erro. Idem `crypto.verify` que lança.
- O `current()` do JS é a função `MobileAuth::atual(&concessao)`; a identidade do registro (`===` do objeto) é um número de série.
- Auditoria e `onDeviceLost` não lançam no Rust (no JS uma auditoria que lança interromperia a operação no meio).
  `onDeviceLost` não pode chamar a instância de volta (o JS permitiria reentrar).
- O corpo (`Corpo`) é sempre o resultado de `ler_corpo`: objeto plano só de texto. Corpos com outros tipos, que o JS recusa
  em `exact`/`typeof`, nem existem no Rust.

### Snapshot do celular
- `silences` entra pelo trait `Silencio` (depende do fuso local); nos testes, as chamadas reais do JS (fuso de São Paulo)
  são repetidas. Chamada a mais ou a menos que o JS: o teste falha.
- A lista de espécies é lida de `src/mobile-species.json` na compilação (o mesmo arquivo do app, licença MIT ao lado).
- Getters que lançam, objetos com protótipo próprio e funções não existem em JSON: as fontes devolvem `serde_json::Value`.
- A ordem das chaves da saída não é a do JS (o conteúdo é igual).

## Fixtures

`tests/gerar-*.cjs` rodam o JS original com entradas sintéticas e gravam `tests/fixtures/*.json`. Rodar de novo não muda nada.
As assinaturas ECDSA (o Node sorteia o `k`) ficam congeladas em `fixtures/mobile_auth_assinaturas.json`; o gerador só assina o
que faltar e avisa. Os testes Rust só leem os JSON (não precisam de Node nem do histórico do Git).
