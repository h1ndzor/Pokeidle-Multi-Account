# PokeIdle Multi em Rust (etapas 1 a 4 e as lives no app)

Janela com as telas atuais, 4 contas do jogo separadas, preferências, leitura do jogo, avisos, senha do app, perfis e as primeiras opções do Windows (manter
acordado, bandeja, início com o Windows, modo econômico e ocultar jogos). **Não tem automações do jogo, Rotom Sniper nem ações pelo celular; a única extensão é a /hunt, só para consulta.**
O que falta aparece como "Ainda não disponível nesta versão em Rust"; a ordem das próximas etapas está em `../montagem-plano.md`.

| Arquivo | O que faz |
| --- | --- |
| `build.rs` | Copia as telas de `src/` sem alterar e declara o único comando |
| `ponte.js` | Cria o `window.poke` das telas, marca o que ainda não existe e esconde os painéis do vigia no navegador e do celular |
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

**Só a /hunt, para consulta:** o WebView2 das contas só nasce com `browser_extensions_enabled(true)` se, ao abrir, a /hunt for PokeIdle já estava importada e conferida (`ponte::extensoes`); aí as telas e o relatório vão para um navegador só deles (`navegador-telas`), sempre sem extensões, e as lives continuam no delas, também sem. Importar (só do navegador, da pasta do ID da loja `mhnplloljgchpfpcpbhmcokmnefodjnh`; a pasta escolhida à mão saiu e `hunt-folder` é recusado), ligar por conta, desligar e remover usam a conferência de `suporte` e de `ponte::extensoes` (nome exato, ID, nenhuma permissão, scripts só em `https://pokeidle.io/*`, endereço de atualização da loja, nada do Rotom Sniper, árvore e impressão SHA-256 antes de cada carga). A escolha de cada conta só vale com a impressão da cópia (`hunt.impressao`): sem ela, nada carrega, e uma versão nova volta desligada. A assinatura da loja (`_metadata/verified_contents.json`) não é conferida. Não há atualização sozinha (`hunt-auto-update` é recusado), e nada lê a /hunt. Os pedidos `sniper-*` são recusados pelo catálogo, e a cópia do Rotom Sniper que uma versão antiga deixou é apagada antes de o navegador nascer.

**Lives no app (experimental):** as lives oficiais da Twitch e da Kick abrem em janelas escondidas e sem som, num navegador só delas (pasta `navegador-lives`). Quem decide é `ponte/src/live.rs`, em cima do modelo de `crates/lives`; `src/app.rs` só executa. A janela nasce vazia e o endereço só abre depois de o WebView2 confirmar as travas e o silêncio; página, quadros e pedidos seguem as listas de `regras::lives_policy`. O saldo vem desligado e só lê (`ponte/src/recompensas.js`). O baú e o Daily da Kick estão indisponíveis: não há script que clique. O bloqueio fecha todas, e sair da Twitch e da Kick só confirma com as janelas fechadas e o perfil apagado. A ordem com seguidas primeiro, o favorito manual, o fechamento manual, o modo de troca e os avisos com botão ficam em `ponte/src/lives_app.rs` e `crates/lives/src/lives_troca.rs`; favoritos e modo de troca persistem em `lives-app.json` e a leitura automática do botão Seguir foi removida (`ponte/src/seguir.js` só devolve `desconhecido`). As diferenças e o que não tem prova estão em `../montagem-plano.md`.

Site bloqueado e conta sem proteção aparecem no título da janela e numa mensagem (`ponte/src/avisos.rs`). O `.status` da
barra só tem 1 pixel: serve ao leitor de tela, não prova que alguém viu.

## Conferir no Linux

```sh
cd rust && cargo test -p ponte
cargo clippy --target x86_64-pc-windows-msvc -- -D warnings            # em rust/app; precisa de um llvm-rc no PATH
PWSH=<pwsh> node --test app/ci/conferir.test.cjs
TELAS_FERRAMENTAS=<pasta com navegador.js> node --test app/ci/telas.test.cjs   # telas reais num Chromium
TELAS_FERRAMENTAS=<pasta com navegador.js> node --test app/ci/recompensas.test.cjs   # o saldo, e nenhum clique, em páginas falsas
```
