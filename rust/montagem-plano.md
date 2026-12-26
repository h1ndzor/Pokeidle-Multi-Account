# Plano da montagem do app em Rust

O que as telas de hoje pedem ao processo principal (`src/main.js`), quem atende em Rust e em que ordem montar.
Levantado em 25/12 no commit `3ae68a8` (versão 1.4.0-beta.1). As telas não são reescritas: são os mesmos arquivos de `src/`.

## Em linguagem simples

- As telas fazem **131 pedidos** diferentes. Hoje **50** funcionam; os outros **81** respondem "ainda não disponível".
- A maior parte das regras já está pronta nos crates. O que falta é a "cola": janelas, rede, disco e página do jogo.
- Nada que clica, gasta, troca de caça ou entra na Torre existe até aqui.

## Como uma tela fala com o Rust

| Peça | Hoje (Electron) | Em Rust |
| --- | --- | --- |
| Telas | `rail`, `status`, `index`, `toggle`, `grid-shortcut`, `cards` (4), `report`, `unlock` | As mesmas, menos `unlock` (etapa 4) |
| Ponte | `preload.js` cria `window.poke` com 4 funções | `rust/app/ponte.js` cria o mesmo `window.poke` |
| Pedido | `ipcMain.handle('command')`, com conferência de quem pediu | Comando `comando` do Tauri, liberado só para as telas, com a mesma conferência |
| Estado | `webContents.send('state')` | O Rust entrega o mesmo formato à função registrada em `onState` |
| Regras | Módulos de `src/` | `rust/crates/ponte` chama os crates; `rust/app` só faz janela e WebView2 |

**Cuidado que vale para sempre:** no Tauri, a permissão casa pela webview **ou pela janela**. As contas moram na mesma
janela das telas, então a permissão cita as telas pelo nome e nunca a janela. Se alguém puser `"windows"` em
`rust/app/capabilities/telas.json`, a página do jogo passa a alcançar o comando. Há teste para isso.

## Pedidos que já funcionam

| Pedido | O que faz | Crate |
| --- | --- | --- |
| `state` | Estado completo da tela | `ponte`, com todos abaixo |
| `open-section`, `close-panels`, `address`, `account-menu`, `command-overlay`, `rail-indicators` | Abrir e fechar painéis | `regras` (guarda) |
| `toggle-header`, `back-grid`, `grid`, `view-mode`, `focus`, `focus-switch`, `report-focus` | Mostrar contas, grade, colunas e foco | `util` (`ui_layout`) |
| `rail-collapse`, `focus-collapse` | Recolher o trilho e a coluna | `util` |
| `light-mode`, `light-pin`, `light-focus` | Modo leve, com cartões | `util` (`light_mode`) |
| `set-palette`, `set-density`, `set-text`, `set-motion` | Aparência | `util` (`appearance`) |
| `identity`, `order`, `account-count`, `enabled` | Nome, lugar, quantidade e contas ligadas | `ponte` |
| `url`, `refresh`, `refresh-active`, `mute`, `zoom` | Endereço, recarga, som e zoom | `regras` (`url_policy`) e WebView2 |
| `objective-add`, `objective-toggle`, `objective-remove` | Objetivos escritos pela pessoa | `regras` (`objectives`) |
| `setup-open`, `setup-finish` | Assistente inicial | `util` (`setup`) |
| `shortcut-capture`, `shortcuts-save` | Atalhos com o foco nas telas do app; o atalho global fica para a etapa 4 | `util` (`shortcuts`) |
| `log-read`, `log-clear`, `log-open-folder` | Registro de erros | `registro` |
| `history-read`, `rare-reset` (etapa 2) | Histórico por dia e contadores de raros | `dados`, `regras` (`rare_tracker`) |
| `history-export` (etapa 2) | Exportar o histórico em CSV, no arquivo que a pessoa escolher | `dados` (`history_command`) |
| `recovery-refresh`, `recovery-browser` (etapa 2) | Botões Recarregar e Abrir no navegador do cartão de página ou conexão caída. O navegador é o padrão do computador | `ponte` |
| `report-toggle`, `report-mini`, `report-open` (etapa 2) | Relatório flutuante, normal e em faixa mini | `ponte` (`relatorio`), `util` (`light_mode`) |

Preferências: leitura com guarda, cópia do arquivo quebrado e gravação de uma vez vêm de `preferencias`
(`guarda`, `gravacao`). A validação campo a campo de `main.js` está em `ponte/src/config.rs`, chamando o crate de cada campo.

## Pedidos que ainda não funcionam

"Falta" é o que não existe em Rust. "Pronto" é regra já portada, só esperando a cola.

| Etapa | Pedidos | Pronto | Falta |
| --- | --- | --- | --- |
| 3. Avisos | `health-options`, `notify-options`, `notify-test`, `quiet-options`, `alert-rules`, `period-options`, `period-test`, `remote-options`, `remote-test`, `remote-discover`, `account-alerts` | `remoto` (`remote_alerts`), `util` (`quiet_hours`), `regras` (`alert_rules`), `dados` (`period_summary`) | Notificação do Windows; envio pela internet; cifrar o token no Windows |
| 4. App no Windows | `keep-awake`, `tray-mode`, `start-with-windows`, `economy`, `hidden-economy`, `memory-options`, `profile-apply`, `profile-undo`, `backup-export`, `backup-preview`, `backup-apply`, `backup-restart`, `problem-report-copy`, `browsers`, `estrito-sites`, `open-live`, `close-popups`, `schedule-save`, `password-save`, `password-remove`, `password-now`, `password-unlock`, `release-notes-dismiss` | `preferencias` (backup e bloqueio), `util` (perfis, agenda), `updates` (novidades), `suporte`* (relatório) | Bandeja, abrir navegador, janelas de votação, atalhos dentro do jogo e global, diálogos de arquivo, **cálculo da senha** |
| 5. Extensões | `sniper-import`, `sniper-folder`, `sniper-auto-update`, `sniper-remove`, `sniper-enabled`, `sniper-cockpit`, `sniper-copy`, `hunt-import`, `hunt-folder`, `hunt-auto-update`, `hunt-remove`, `hunt-enabled` | `suporte`* (conferência); instalação já provada no app de teste | Juntar os dois e a cópia de regras |
| 6. Lives | `lives-app-config`, `lives-app-login`, `lives-app-logout`, `lives-app-open`, `lives-app-close`, `lives-app-reload`, `twitch-config`, `twitch-login`, `twitch-logout`, `twitch-watch`, `kick-options`, `kick-install`, `kick-violentmonkey`, `kick-copy` | `lives`, `kick`, `regras` (`lives_policy`) | Janelas das lives; servidor local da Kick; `kick-userscript.js` |
| 7. Automações | `ultra`, `passe`, `daily`, `passe-auto`, `auto-hunt`, `auto-hunt-v2-config`, `torre-swap`, `torre-escolha`, `torre-auto` | `jogo`, `hunt`, `torre` (`torre2`* refeita) | Executar na página, uma automação por vez; `torre-swap.js` |
| 8. Celular | `mobile-status`, `mobile-serve-check`, `mobile-start`, `mobile-stop`, `mobile-set-origin`, `mobile-actions-opt-in`, `mobile-pair-open`, `mobile-pair-approve`, `mobile-revoke`, `mobile-revoke-all` | `remoto` (autenticação e cripto), `suporte`* | Servidor; tratar falha do sorteio do sistema sem derrubar o app |
| 9. Trocar de app | `update`, `update-channel` | `updates` | Instalador, atualizador e trazer as preferências do app atual |

\* Aprovado ou em revisão em outra branch; ainda não está na base `3ae68a8`.

## Ordem e motivo

1. **Janela, telas, 4 contas e preferências** (feita).
2. **Ler o jogo, sem agir** (feita: leitura, relatório flutuante, CPU e memória, exportar e abrir no navegador). Tudo que vem depois depende dessa leitura. Dá para comparar os números com o app atual.
3. **Avisos.** Usam só leitura e já dão utilidade diária.
4. **App no Windows.** Fecha o que a pessoa espera de um programa: bandeja, backup, senha.
5. **Extensões.** O caminho está provado no app de teste.
6. **Lives.** Independente das contas do jogo.
7. **Automações**, da mais segura para a mais arriscada: ULTRA, Passe, voltar à hunt, troca de hunt, Torre.
   Entrada paga da Torre só depois de conferida no jogo real.
8. **Celular.** Expõe um servidor; precisa de tudo acima estável.
9. **Atualização e troca de app.**

## Decisões que vão precisar do dono

| Etapa | Pergunta | Por quê |
| --- | --- | --- |
| 3 | Qual biblioteca de internet usar para mandar avisos? | O projeto não tem nenhuma. Alternativa sem dependência nova: a do próprio Windows, pelo crate `windows` que já usamos |
| 4 | Pode entrar a biblioteca `scrypt` da família RustCrypto? | É a conta da senha do app. Sem ela, o bloqueio por senha não abre a senha de hoje |
| 4 | O modo estrito de sites continua sempre ligado? | Na etapa 1 fica ligado, como no app de teste. Votação e outros sites ficam bloqueados |
| 9 | Os logins serão refeitos na troca de app? | O WebView2 não lê os cookies do Electron. O provável é entrar de novo em cada conta |

## Diferenças da etapa 1 para o app atual

- Todas as permissões negadas, inclusive a de copiar texto do jogo, que o app atual libera. O WebView2 não separa esse pedido.
- Desligar uma conta fecha a página do jogo, mas deixa uma página vazia aberta. No Electron a página some.
- Opções que ainda não funcionam aparecem **desligadas**, mesmo que o arquivo diga "ligada". O valor do arquivo é preservado.
- As chaves de `preferences.json` são gravadas em ordem alfabética. O conteúdo é o mesmo.
