# remoto: alertas remotos e acesso pelo celular

Porta das partes puras de:

| JS | Rust | O que ficou de fora |
|---|---|---|
| `src/remote-alerts.js` | `remote_alerts.rs` | o `fetch` e o `setTimeout` (ficam com quem integra) |
| `src/mobile-auth.js` | `mobile_auth.rs` + `cripto.rs` | nada da cripto: `CriptoReal` é a implementação de produção do trait `Cripto` |
| `parse()` de `src/mobile-server.js` | `mobile_auth::ler_corpo` | o resto do servidor HTTP |
| `validOp` de `src/mobile-actions.js` | `mobile_actions.rs` | a fila de ações |
| `src/mobile-snapshot.js` | `mobile_snapshot.rs` | `silences` de `quiet-hours.js` (entra pelo trait `Silencio`) |

Apoio: `js.rs` (comportamentos do JS), `jsjson` (leitor igual ao `JSON.parse`; vive no `registro` desde 25/12 e é reexportado aqui), `jsurl.rs` (o pedaço do `new URL` usado aqui).

## Regra de segurança

O Rust nunca aceita o que o JS recusa. Onde não dá para reproduzir igual, o Rust **recusa a mais** e está escrito abaixo.
Os testes conferem a direção: em toda divergência o JS aceitou e o Rust recusou, nunca o contrário.

- **Texto de fora** (corpo dos pedidos do celular, resposta do Telegram) passa por `jsjson`, que lê tudo o que o `JSON.parse` lê:
  `1e400` vira infinito, `"\ud800"` vira metade de par guardada em UTF-16, aninhamento fundo não estoura a pilha (leitura e
  descarte iterativos). Assim não existe texto que o JS leia e o Rust não, e nenhuma decisão antiga fica valendo por causa disso.
- Números das fixtures: `serde_json` com `float_roundtrip`.
- Cripto, rede, relógio e preferências entram por trait. Nada aqui abre conexão ou arquivo. O único acesso ao sistema é
  o sorteio da `CriptoReal`.

## Cripto real (`cripto.rs`)

`CriptoReal` implementa o trait `Cripto` só chamando bibliotecas; nenhuma primitiva é escrita aqui.

| `node:crypto` em `mobile-auth.js` | `CriptoReal` |
|---|---|
| `createPublicKey({ format: 'der', type: 'spki' })` + `ec`/`prime256v1` | `p256::ecdsa::VerifyingKey::from_public_key_der` (OID do algoritmo e da curva, ponto na curva) |
| `createHash('sha256')` | `sha2::Sha256` |
| `crypto.verify('sha256', …, { dsaEncoding: 'ieee-p1363' })` | `Signature::from_slice` + `Verifier::verify` (SHA-256); assinatura ilegível = `false` |
| `crypto.timingSafeEqual` (código de pareamento) | `subtle::ConstantTimeEq` |
| `crypto.randomInt(n)` | `rand::distr::Uniform` (sem viés) sobre `rand::rngs::SysRng` |
| `crypto.randomBytes(n)` | `SysRng::try_fill_bytes` (`getrandom`) |

### Bibliotecas (versão exata em `Cargo.toml`, árvore inteira no `Cargo.lock`)

| Crate | Versão | Licença | Por quê |
|---|---|---|---|
| `p256` | =0.14.0 | Apache-2.0 OR MIT | RustCrypto, Rust puro, a curva P-256 com ECDSA e SPKI; versão estável mais nova. Sem `default-features` (só `ecdsa` e `pkcs8`): nada de PEM, ECDH nem `std` |
| `sha2` | =0.11.3 | MIT OR Apache-2.0 | RustCrypto; a mesma versão que o `p256` já usa (uma cópia só na árvore) |
| `subtle` | =2.6.1 | BSD-3-Clause | comparação em tempo constante; já vinha na árvore do `p256` |
| `rand` | =0.10.5 | MIT OR Apache-2.0 | sorteio uniforme sem viés; só `sys_rng` (sem `thread_rng`, `log` nem `std_rng`) |

O resto da árvore vem dessas quatro e é quase todo RustCrypto (`ecdsa`, `elliptic-curve`, `crypto-bigint`, `der`, `spki`,
`pkcs8`, `sec1`, `digest`…), mais `getrandom`/`rand_core` (rust-random), `libc`, `typenum`, `num-traits`, `cfg-if`. Licenças:
MIT/Apache-2.0, `subtle` BSD-3-Clause, `memchr` Unlicense OR MIT, `unicode-ident` com Unicode-3.0 (só na compilação, via
`serde_derive`); o `r-efi` (só entra em UEFI, não é compilado aqui) tem LGPL como uma das três opções. Todas são permissivas;
ao distribuir binário, MIT, Apache-2.0 e BSD-3-Clause pedem o aviso de copyright junto (o `package.json` do app não declara
licença; **não confirmado** como o instalador junta esses avisos).

Avisos conhecidos:
- O README do `p256` avisa que a aritmética da curva **nunca passou por auditoria independente**. Aqui ela só verifica
  assinaturas com chave pública (nada secreto passa pela curva). O único segredo é o código de pareamento, comparado com o `subtle`.
- RustSec (advisory-db em 24/12/2026): há avisos antigos para `ecdsa`, `sha2`, `rand`, `rand_core`, `crypto-bigint`, `cmov`,
  `ctutils` e `serde_json`, todos corrigidos antes das versões fixadas (o do `ecdsa` 0.17.0 é só de P-521 e foi retirado).
  O do `rand` exige `thread_rng` + `log`, que não estão ligados.

### Onde a `CriptoReal` não é igual ao Node

Tudo comparado em `tests/cripto_real.rs` com vetores de `tests/gerar-cripto.cjs` (31 chaves, 15 hashes, 104 assinaturas,
31 fluxos inteiros no `createMobileAuth` original) e nos 23 roteiros de `mobile_auth.json` com a cripto real decidindo.
- **Chave: o Rust recusa a mais** cinco formas que o OpenSSL aceita: ponto no infinito, ponto híbrido (`06`/`07`), BIT STRING
  com bits não usados, byte sobrando depois do DER e comprimento DER não mínimo. Nenhuma chega à cripto: o `parseKey` só passa
  91 bytes com o prefixo fixo e ponto `04 x y` (o teste confere). Nunca o contrário.
- **Assinatura: igual.** `s` alto é aceito (o OpenSSL não normaliza); `r`/`s` zero ou ≥ n, tamanho diferente de 64 e DER
  dão `false`, como no Node, e nunca erro.
- **Sorteio que falha**: o Node lança no `randomBytes`/`randomInt`; o Rust entra em pânico (o trait não tem erro). Não há
  bytes fracos de reserva. Quem integrar o servidor deve tratar o pânico do pedido como erro 500. `randomInt(0)` também dá pânico.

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
  assinatura IEEE P1363), `inteiro_aleatorio`, `bytes_aleatorios`. A de produção é `cripto::CriptoReal` (acima). Nos testes,
  os roteiros rodam duas vezes: com as chamadas do Node gravadas e com a `CriptoReal` decidindo (só o sorteio vem gravado).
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
que faltar e avisa. `gerar-cripto.cjs` faz o mesmo em `fixtures/cripto_congelado.json` (assinaturas e as chaves de outros
tipos geradas na hora: secp256k1, P-384, Ed25519, X25519, RSA). Todas as chaves são de teste, de escalares inventados. Os testes Rust só leem os JSON (não precisam de Node nem do histórico do Git).
