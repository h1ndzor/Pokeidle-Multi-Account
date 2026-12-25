# preferencias

| Módulo | Original |
| --- | --- |
| `backup` | `src/backup.js` |
| `backup_session` | `src/backup-session.js` |
| `guarda` | `src/preferences-guard.js` |
| `gravacao` | `src/restricted-write.js` |
| `bloqueio` | política de `src/password-lock.js` |
| `validadores` | só as regras que o backup consulta em outros módulos |

Disco, relógio, sorteio, registro e derivação de senha entram por traits. Paridade:
`tests/fixtures/*.json`, gerados pelos `tests/gerar-*.cjs` rodando o JS original com dados
inventados. Conferência pesada (fora do repositório): os geradores de `backup`, `sessao` e
`bloqueio` aceitam `CASOS`, `SEMENTE` e `SAIDA`; depois, `BACKUP_CASOS`, `SESSAO_CASOS` ou
`BLOQUEIO_CASOS` apontando para o arquivo, com `cargo test -p preferencias arquivo_extra`.

## Onde o Rust recusa e o original aceitaria

- **Surrogate solitário** (`"\ud800"`): backup "corrompido"; preferências suspensas e preservadas;
  bloqueio travado. O original aceita (o `JSON.parse` guarda a metade de par), mas a `String` do
  Rust não representa surrogate — divergência consciente registrada.
  Toda a outra leitura segue o leitor do `registro` (`jsjson`, reutilizado na revisão do
  diferencial de 25/12): número que estoura (`1e400`) vira `±Infinity` e o pick descarta o
  não-finito, como no JS; aninhamento fundo não estoura a pilha. ANTES desta data, `1e400` e mais
  de 127 níveis eram recusados aqui por decisão registrada nesta seção; o diferencial contra o
  original mostrou que o Node aceita os dois (o pick é quem limita, em `MAX_DEPTH`), então a
  decisão antiga foi revertida para seguir o original. Quem coordena deve estar ciente.
- **Bytes que não são UTF-8** (o Node os troca por U+FFFD): prévia recusada, exportação e
  aplicação falham sem alterar nada, abertura suspensa.
- **Endereço do jogo**: só `https://servidor[:443][/…|?…|#…]` com servidor ASCII sob
  `pokeidle.io`. Ficam de fora formas que o `new URL` aceitaria: espaços nas pontas, `\`, `%2E`,
  `:0443` ou porta vazia, `@` sem usuário, rótulo vazio ou `xn--`, caracteres Unicode no servidor.
- **Guarda**: desde 25/12, `suspend` aceita também os nomes herdados de `Object.prototype`
  (`constructor`, `toString`, …), porque no JS a consulta `REASONS[next]` os encontra e guarda o
  nome como motivo. Era listado aqui como divergência; agora é paridade.
- **Arquivo local muito fundo** (mais de `LIMITE_NIVEIS` = 1000 níveis, no `lib.rs`): na sessão de
  backup conta como ilegível ("Nada foi alterado"), na abertura suspende e preserva o original,
  no bloqueio trava — recusa segura ANTES dos consumidores recursivos (clone, comparação e
  gravação indentada nunca veem o valor fundo; o processo não pode abortar ao aplicar um backup
  válido). O original aceita (o `JSON.parse` não tem limite e o `cloneOf` do Node estoura com
  RangeError tratado) — divergência consciente de profundidade, na direção "o Rust recusa a
  mais", registrada na revisão de 25/12. Decisão própria de profundidade, separada da de números
  (que segue o `JSON.parse` do Node).

## Outras diferenças

- `pin` com memória que não é objeto devolve a própria memória (no JS, uma lista viraria objeto).
- A prévia não sorteia token: o original o guarda e nunca o confere.
- Objetos hostis (`Proxy`, getters, funções) não existem em JSON.

## O que este crate NÃO faz

- **Não calcula `scrypt`** (`Cofre::derivar` é do chamador): antes de usar de verdade é preciso
  escolher a dependência e provar o vetor Node → Rust com N=32768, r=8, p=1. Os testes usam uma
  derivação de brinquedo. A comparação evita atalho no primeiro byte, sem garantia do compilador.
- **Não tem disco real**: a exclusão (`create_new`) e o 0600 ficam a cargo de quem implementar os
  traits.
- `validadores` repete regras já portadas em `crates/util` (outro branch); trocar na junção.

## Comportamentos do original mantidos (para decidir depois)

- Bloqueio: se gravar a contagem de tentativas falha, o erro sai e o atraso não avança; o
  temporário do `password-lock.json` não é apagado.
- Sessão de backup: a recusa de exportar por cima das preferências compara o texto do caminho
  (sem diferenciar maiúsculas), sem normalizá-lo.
