# PokeIdle Multi em Rust (etapas 1 a 3, boa parte da 4 e a primeira parte das lives)

Janela com as telas atuais, 4 contas do jogo separadas, preferências, leitura do jogo, avisos, senha do app, perfis e as primeiras opções do Windows (manter
acordado, bandeja, início com o Windows, modo econômico e ocultar jogos). **Não tem automação.** O que falta aparece como
"Ainda não disponível nesta versão em Rust"; a ordem das próximas etapas está em `../montagem-plano.md`.

| Arquivo | O que faz |
| --- | --- |
| `build.rs` | Copia as telas de `src/` sem alterar e declara o único comando |
| `ponte.js` | Cria o `window.poke` das telas e marca o que ainda não existe |
| `capabilities/telas.json` | Só as telas podem chamar o comando. **Nunca citar a janela** |
| `src/app.rs` | Janela, webviews e a fila de pedidos |
| `src/navegador.rs` | Travas do WebView2, trazidas do app de teste revisado |
| `src/sistema.rs` | Mensagens do Windows, abertura única, relógio, rede ligada ou não, o cofre (DPAPI), manter acordado e o registro de início com o Windows |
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
nasceu antes de travar perde a validade (`ponte/src/trava.rs`). Bandeja, segunda abertura e clique em aviso pedem a janela por
`Nucleo::pedir_janela`, que só a mostra com as contas já escondidas; `Nucleo::mostrar_jogos` impede a economia de trazê-las de volta. O bloqueio não protege os arquivos de quem
entra no Windows com o app fechado: apagar o `password-lock.json` tira a senha, como no app atual.

**Fora da pasta de dados:** a chave `HKCU\Software\Classes\AppUserModelId\PokeIdleMultiRust`, só com o nome do programa. Sem ela
o Windows não mostra as notificações. Com "Iniciar com o Windows" ligado no app instalado, também fica o valor `PokeIdleMultiRust` em
`HKCU\Software\Microsoft\Windows\CurrentVersion\Run` (caminho do `.exe` e `--iniciado-pelo-windows`), tirado ao desligar a opção.

**Modo econômico:** os argumentos do WebView2 são fixados na abertura; a opção é gravada na hora e passa a valer ao reabrir o programa.

**Lives no app (experimental):** as lives oficiais da Twitch e da Kick abrem em janelas escondidas e mudas (`Efeito::AbrirLive`), num perfil do WebView2 só delas, separado das contas do jogo. O destino é fechado: a janela só carrega a página de assistir (ou de entrada), e os pedidos da página saem só para as listas de `regras::lives_policy`; "poupar dados" recusa imagens. Nada clica na página nesta versão: baú, saldo e Daily ficam desligados, e a tela diz isso. O bloqueio fecha todas (como o `enterLock` do app atual), e "sair da Twitch e da Kick" pergunta antes e apaga cookies, armazenamento e cache do perfil das Lives por cima da webview da sessão. O vigia de memória usa a medição do navegador; a janela que não responde na abertura é fechada pelo núcleo (o prazo de 30 s do app atual). A conferência automática não abre lives: a parte do Windows depende do teste do Yuri.

**Lives no app (experimental):** as lives oficiais da Twitch e da Kick abrem em janelas escondidas e mudas (`Efeito::AbrirLive`), num perfil do WebView2 só delas, separado das contas do jogo. O destino é fechado: a janela só carrega a página de assistir (ou de entrada), e os pedidos da página saem só para as listas de `regras::lives_policy`; "poupar dados" recusa imagens. Nada clica na página nesta versão: baú, saldo e Daily ficam desligados, e a tela diz isso. O bloqueio fecha todas (como o `enterLock` do app atual), e "sair da Twitch e da Kick" pergunta antes e apaga cookies, armazenamento e cache do perfil das Lives por cima da webview da sessão. O vigia de memória usa a medição do navegador; a janela que não responde na abertura é fechada pelo núcleo (o prazo de 30 s do app atual). A conferência automática não abre lives: a parte do Windows depende do teste do Yuri.

Site bloqueado e conta sem proteção aparecem no título da janela e numa mensagem (`ponte/src/avisos.rs`). O `.status` da
barra só tem 1 pixel: serve ao leitor de tela, não prova que alguém viu.

## Conferir no Linux

```sh
cd rust && cargo test -p ponte
cargo clippy --target x86_64-pc-windows-msvc -- -D warnings            # em rust/app; precisa de um llvm-rc no PATH
PWSH=<pwsh> node --test app/ci/conferir.test.cjs
TELAS_FERRAMENTAS=<pasta com navegador.js> node --test app/ci/telas.test.cjs   # telas reais num Chromium
```
