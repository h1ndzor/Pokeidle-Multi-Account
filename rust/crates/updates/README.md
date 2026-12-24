# updates — atualizações, marca de versão e novidades

Portas das partes puras de `src/app-updates.js` (máquina de estados do atualizador),
`src/update-marker.js` e `src/release-notes.js`, com paridade congelada: cada
`tests/fixtures/*.json` é gerado rodando o JS original (`tests/gerar-*.cjs`) e o teste
Rust só lê o JSON.

- `update_channel` é a porta de `src/update-channel.js` (copiada do lote A, crate util),
  porque o app-updates depende dela e o crate precisa ser autossuficiente nesta branch.
- `js.rs` traz a semântica do JavaScript que as portas usam (valor JSON com a ordem do
  `Object.keys`, `String(n)`, `trim`, cortes em UTF-16); copiado do lote de dados.

## Divergências conhecidas (documentadas, nenhuma aceita onde o JS recusa)

- **JSON na leitura da marca e das preferências:** `JSON.parse` aceita números fora do
  alcance do `serde_json` (como `1e999`, que vira `Infinity`). Conteúdo assim é lido como
  "sem marca" na porta, onde o JS devolveria o objeto. É o mesmo recorte do lote de dados.
- **`clip` com texto fora do BMP:** o `slice` do JS em unidades UTF-16 pode partir um par
  substituto ao meio; a porta descarta o par partido (`js::cortar`). Os fixtures não
  geram esse caso (o JSON do JS sairia com substituto solto, que o `serde_json` recusa).
- **update-marker e o modo 0o600:** a porta recebe a E/S por um trait (`Fs`); o modo do
  arquivo é do disco real e fica por conta de quem implementa o trait.
- **app-updates é sequencial:** eventos emitidos durante uma chamada do updater chegam
  antes da continuação dela, como o `emit` síncrono dentro da promessa do mock. A
  concorrência real de promessas não existe na porta: `transfer` só vive dentro de
  `action('download')`, então o cancelamento pela trava em chamada pendente e o retomar
  em fase `available`/`downloading` do `setLocked(false)` são inalcançáveis (os ramos
  continuam implementados). O cancelamento é coberto pelo mock que cancela o token por
  dentro da chamada, como no JS.
- **Erros de runtime do JS:** a mensagem de `TypeError` para `info.version.split` com
  versão ausente/nula é reproduzida à mão (mensagens do V8); os eventos do updater, no
  contrato do app, carregam versão textual.
- **`undefined` no snapshot:** `getState` do JS devolve `nextVersion: undefined` quando um
  manifesto sem versão chega num canal beta; o registro do teste passa por `JSON.stringify`,
  que derruba a chave — o snapshot da porta omite a chave nula pelo mesmo motivo.
- **Timers:** o `clearTimeout` do original não alcança os mocks (funções agendadas continuam
  disparáveis); a porta segue o contrato do mock — disparar o prazo executa o corpo, e o
  corpo confere `quitting` e a fase, como no JS.
