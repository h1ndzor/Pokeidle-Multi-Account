# PokeIdle Multi em Rust (etapas 1 a 3 e a senha da 4)

Janela com as telas atuais, 4 contas do jogo separadas, preferências, leitura do jogo e avisos. **Não tem automação.** O que falta aparece como
"Ainda não disponível nesta versão em Rust"; a ordem das próximas etapas está em `../montagem-plano.md`.

| Arquivo | O que faz |
| --- | --- |
| `build.rs` | Copia as telas de `src/` sem alterar e declara o único comando |
| `ponte.js` | Cria o `window.poke` das telas e marca o que ainda não existe |
| `capabilities/telas.json` | Só as telas podem chamar o comando. **Nunca citar a janela** |
| `src/app.rs` | Janela, webviews e a fila de pedidos |
| `src/navegador.rs` | Travas do WebView2, trazidas do app de teste revisado |
| `src/sistema.rs` | Mensagens do Windows, abertura única, relógio, rede ligada ou não, e o cofre (DPAPI) que cifra o link dos avisos |
| `src/notificacoes.rs` | Notificações do Windows. O texto vem pronto e escapado de `ponte/src/avisador.rs` |
| `src/internet.rs` | Envio dos avisos no celular pelo WinHTTP: só conexão segura, sem redirecionamento, sem cookies, 10 s no máximo. Modo assíncrono: a ordem das chamadas e a desistência são de `ponte/src/envio.rs`, testado sem Windows |
| `src/autoteste.rs`, `ci/` | Conferência da CI com páginas sintéticas |
| `ci/passos.json` | Lista completa do que o autoteste relata. A CI exige cada passo **uma vez**: faltou, repetiu ou sobrou, reprova |
| `LEIA-ME.md` | Guia de quem testa. A CI o publica junto do `.exe`, só se todas as conferências passarem |

Dados em `%LOCALAPPDATA%\PokeIdleMultiRust`. A pasta do app atual (`%APPDATA%\PokeIdleMulti`) nunca é lida nem escrita.

**Link ou token dos avisos:** só existe aberto na memória e no pedido que sai. No arquivo fica cifrado para este usuário do
Windows (`enc:`). O `Debug` do pedido esconde endereço e corpo; `tests/celular.rs` procura o valor em tela, registro, arquivo e
mensagem de erro. Na conferência automática todo envio vai para um servidor falso no próprio computador.

**Senha do app:** no arquivo só vão o sal e o hash (`password-lock.json`, o formato do app atual). Travado, `ponte` só atende a
`tela-bloqueio`; as contas e as outras telas são escondidas e desligadas no Windows (`app.rs`, `esconder`), e o que
nasceu antes de travar perde a validade (`ponte/src/trava.rs`). O bloqueio não protege os arquivos de quem
entra no Windows com o app fechado: apagar o `password-lock.json` tira a senha, como no app atual.

**Fora da pasta de dados:** a chave `HKCU\Software\Classes\AppUserModelId\PokeIdleMultiRust`, só com o nome do programa. Sem ela
o Windows não mostra as notificações.

Site bloqueado e conta sem proteção aparecem no título da janela e numa mensagem (`ponte/src/avisos.rs`). O `.status` da
barra só tem 1 pixel: serve ao leitor de tela, não prova que alguém viu.

## Conferir no Linux

```sh
cd rust && cargo test -p ponte
cargo clippy --target x86_64-pc-windows-msvc -- -D warnings            # em rust/app; precisa de um llvm-rc no PATH
PWSH=<pwsh> node --test app/ci/conferir.test.cjs
TELAS_FERRAMENTAS=<pasta com navegador.js> node --test app/ci/telas.test.cjs   # telas reais num Chromium
```
