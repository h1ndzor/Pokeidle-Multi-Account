# PokeIdle Multi em Rust (etapas 1 a 4 e as lives no app)

Janela com as telas atuais, 4 contas do jogo separadas, preferências, leitura do jogo, avisos, perfis e as primeiras opções do Windows (manter
acordado, bandeja, início com o Windows, modo econômico e ocultar jogos). **Não tem extensões, automações do jogo nem ações pelo celular.**
O que falta aparece como "Ainda não disponível nesta versão em Rust"; a ordem das próximas etapas está em `../montagem-plano.md`.

| Arquivo | O que faz |
| --- | --- |
| `build.rs` | Copia as telas de `src/` tirando o que promete senha (esta versão não tem) e declara o único comando |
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

**Senha do app:** retirada a pedido do dono (29/12), com a tela de desbloqueio, o bloqueio por inatividade e os pedidos `password-*` (viram
comandos desconhecidos). O `scrypt` e os pacotes que só ele puxava saíram do `Cargo.toml` e do `Cargo.lock`, e um `password-lock.json` antigo na
pasta de dados não é mais lido. Com a janela fora da vista (bandeja ou minimizada), as páginas do jogo deixam de ser renderizadas e seguem rodando
(`app.rs`, `organizar`); bandeja, segunda abertura e clique em aviso pedem a janela por `Nucleo::pedir_janela`. Não está provado no Windows.

**Fora da pasta de dados:** a chave `HKCU\Software\Classes\AppUserModelId\PokeIdleMultiRust`, só com o nome do programa. Sem ela
o Windows não mostra as notificações. Com "Iniciar com o Windows" ligado no app instalado, também fica o valor `PokeIdleMultiRust` em
`HKCU\Software\Microsoft\Windows\CurrentVersion\Run` (caminho do `.exe` e `--iniciado-pelo-windows`), tirado ao desligar a opção.

**Modo econômico:** os argumentos do WebView2 são fixados na abertura; a opção é gravada na hora e passa a valer ao reabrir o programa.

**Sem extensões:** o WebView2 das contas e o das lives nascem com `browser_extensions_enabled(false)`. Nenhuma extensão é importada, copiada, conferida ou carregada, e os pedidos antigos (`sniper-*`, `hunt-*`) são recusados pelo catálogo. As pastas `extensoes` deixadas por versões antigas não são lidas.

**Lives no app (experimental):** as lives oficiais da Twitch e da Kick abrem em janelas escondidas e sem som, num navegador só delas (pasta `navegador-lives`). Quem decide é `ponte/src/live.rs`, em cima do modelo de `crates/lives`; `src/app.rs` só executa. A janela nasce vazia e o endereço só abre depois de o WebView2 confirmar as travas e o silêncio; página, quadros e pedidos seguem as listas de `regras::lives_policy`. O saldo vem desligado e só lê (`ponte/src/recompensas.js`). O baú e o Daily da Kick estão indisponíveis: não há script que clique. Sair da Twitch e da Kick só confirma com as janelas fechadas e o perfil apagado. A ordem com seguidas primeiro, o favorito manual, o fechamento manual, o modo de troca e os avisos com botão ficam em `ponte/src/lives_app.rs` e `crates/lives/src/lives_troca.rs`; favoritos e modo de troca persistem em `lives-app.json` e a leitura automática do botão Seguir foi removida (`ponte/src/seguir.js` só devolve `desconhecido`). As diferenças e o que não tem prova estão em `../montagem-plano.md`.

Site bloqueado e conta sem proteção aparecem no título da janela e numa mensagem (`ponte/src/avisos.rs`). O `.status` da
barra só tem 1 pixel: serve ao leitor de tela, não prova que alguém viu.

## Conferir no Linux

```sh
cd rust && cargo test -p ponte
cargo clippy --target x86_64-pc-windows-msvc -- -D warnings            # em rust/app; precisa de um llvm-rc no PATH
PWSH=<pwsh> node --test app/ci/conferir.test.cjs
node --test app/ci/js-gerado.test.cjs   # GATE: node --check em todo JS gerado em app/telas/ (rode depois de um build do app; não pula)
TELAS_FERRAMENTAS=<pasta com navegador.js> node --test app/ci/telas.test.cjs   # telas reais, no produto GERADO, num Chromium (TELAS_GATE=1: faltar o Chromium é falha, não pulo; sem app/telas/ falha sempre)
TELAS_FERRAMENTAS=<pasta com navegador.js> node --test app/ci/recompensas.test.cjs   # o saldo, e nenhum clique, em páginas falsas
```
