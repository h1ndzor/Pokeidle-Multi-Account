# Plano da montagem do app em Rust

O que as telas de hoje pedem ao processo principal (`src/main.js`), quem atende em Rust e em que ordem montar.
Levantado em 25/12 no commit `3ae68a8` (versão 1.4.0-beta.1). As telas não são reescritas: são os mesmos arquivos de `src/`.

## Em linguagem simples

- As telas fazem **131 pedidos** diferentes. Hoje **65** funcionam; os outros **66** respondem "ainda não disponível".
- A maior parte das regras já está pronta nos crates. O que falta é a "cola": janelas, rede, disco e página do jogo.
- Nada que clica, gasta, troca de caça ou entra na Torre existe até aqui. A única ação automática é recarregar a página que falhou, desligada de fábrica.

## Como uma tela fala com o Rust

| Peça | Hoje (Electron) | Em Rust |
| --- | --- | --- |
| Telas | `rail`, `status`, `index`, `toggle`, `grid-shortcut`, `cards` (4), `report`, `unlock` | As mesmas |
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
| `health-options` (etapa 3) | Liga os avisos do Windows e a recarga da página que falhou (até 3, desligada de fábrica) | `regras` (`account_health`) |
| `notify-options`, `notify-test`, `account-alerts` (etapa 3) | O que avisa, em quais contas, e o teste. A notificação é a do Windows | `ponte` (`avisador`) |
| `quiet-options`, `alert-rules` (etapa 3) | Não incomodar, avisos privados e as regras da pessoa | `util` (`quiet_hours`), `regras` (`alert_rules`) |
| `remote-options`, `remote-test`, `remote-discover` (etapa 3) | Discord, Telegram e ntfy, pela internet do Windows (WinHTTP). O link ou token fica cifrado (DPAPI) | `remoto` (`remote_alerts`), `ponte` (`celular`) |
| `period-options`, `period-test` (etapa 3) | Resumo por dia e por semana no celular | `dados` (`period_summary`) |
| `password-save`, `password-remove`, `password-now`, `password-unlock` (etapa 4) | Senha do app, bloqueio na hora, por inatividade e ao abrir. O `password-lock.json` é o mesmo do app atual | `preferencias` (`bloqueio`, `senha`), `ponte` (`bloqueio`) |

Preferências: leitura com guarda, cópia do arquivo quebrado e gravação de uma vez vêm de `preferencias`
(`guarda`, `gravacao`). A validação campo a campo de `main.js` está em `ponte/src/config.rs`, chamando o crate de cada campo.

## Pedidos que ainda não funcionam

"Falta" é o que não existe em Rust. "Pronto" é regra já portada, só esperando a cola.

| Etapa | Pedidos | Pronto | Falta |
| --- | --- | --- | --- |
| 4. App no Windows | `keep-awake`, `tray-mode`, `start-with-windows`, `economy`, `hidden-economy`, `memory-options`, `profile-apply`, `profile-undo`, `backup-export`, `backup-preview`, `backup-apply`, `backup-restart`, `problem-report-copy`, `browsers`, `estrito-sites`, `open-live`, `close-popups`, `schedule-save`, `release-notes-dismiss` | `preferencias` (backup), `util` (perfis, agenda), `updates` (novidades), `suporte`* (relatório) | Bandeja, abrir navegador, janelas de votação, atalhos dentro do jogo e global, diálogos de arquivo |
| 5. Extensões | `sniper-import`, `sniper-folder`, `sniper-auto-update`, `sniper-remove`, `sniper-enabled`, `sniper-cockpit`, `sniper-copy`, `hunt-import`, `hunt-folder`, `hunt-auto-update`, `hunt-remove`, `hunt-enabled` | `suporte`* (conferência); instalação já provada no app de teste | Juntar os dois e a cópia de regras |
| 6. Lives | `lives-app-config`, `lives-app-login`, `lives-app-logout`, `lives-app-open`, `lives-app-close`, `lives-app-reload`, `twitch-config`, `twitch-login`, `twitch-logout`, `twitch-watch`, `kick-options`, `kick-install`, `kick-violentmonkey`, `kick-copy` | `lives`, `kick`, `regras` (`lives_policy`) | Janelas das lives; servidor local da Kick; `kick-userscript.js` |
| 7. Automações | `ultra`, `passe`, `daily`, `passe-auto`, `auto-hunt`, `auto-hunt-v2-config`, `torre-swap`, `torre-escolha`, `torre-auto` | `jogo`, `hunt`, `torre` (`torre2`* refeita) | Executar na página, uma automação por vez; `torre-swap.js` |
| 8. Celular | `mobile-status`, `mobile-serve-check`, `mobile-start`, `mobile-stop`, `mobile-set-origin`, `mobile-actions-opt-in`, `mobile-pair-open`, `mobile-pair-approve`, `mobile-revoke`, `mobile-revoke-all` | `remoto` (autenticação e cripto), `suporte`* | Servidor; tratar falha do sorteio do sistema sem derrubar o app |
| 9. Trocar de app | `update`, `update-channel` | `updates` | Instalador, atualizador e trazer as preferências do app atual |

\* Aprovado ou em revisão em outra branch; ainda não está na base `3ae68a8`.

## Ordem e motivo

1. **Janela, telas, 4 contas e preferências** (feita).
2. **Ler o jogo, sem agir** (feita: leitura, relatório flutuante, CPU e memória, exportar e abrir no navegador). Tudo que vem depois depende dessa leitura. Dá para comparar os números com o app atual.
3. **Avisos** (feita). Usam só leitura e já dão utilidade diária. Os do Sniper, da Kick, do Passe e da Torre chegam com as etapas deles.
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
| 4 | O modo estrito de sites continua sempre ligado? | Na etapa 1 fica ligado, como no app de teste. Votação e outros sites ficam bloqueados |
| 9 | Os logins serão refeitos na troca de app? | O WebView2 não lê os cookies do Electron. O provável é entrar de novo em cada conta |

Já decidido: a biblioteca `scrypt` da RustCrypto pode entrar (26/12). Porquê e lista em `crates/preferencias/README.md`.

## Diferenças da etapa 4 para o app atual

- **Travado, as contas continuam abertas e jogando**, sem som, como no app atual. O app esconde e desliga o quadro do Windows que contém cada página (nem teclado nem mouse chegam nela), sem avisar o WebView2, para o jogo continuar rodando.
- **Ordem ao travar:** no mesmo instante caem a autorização dos envios ao celular e a dos avisos com detalhe. Depois: esperar a chamada de envio que já estava dentro do Windows (no máximo 2 s, para as contas não ficarem na tela), esconder as contas, mostrar a tela da senha, fechar o resto, recolher as notificações e, por último, o som.
- **Bloqueio só conta como feito quando a janela confirma** que escondeu tudo e que nenhuma mensagem ou janela de salvar de antes continua aberta. Sem confirmação em 3 s, a janela é minimizada, o título diz "BLOQUEIO INCOMPLETO", o registro anota e o pedido se repete a cada segundo. Mesmo assim, nenhum pedido das telas é atendido.
- **Notificações:** as de antes do bloqueio que ainda esperavam a vez não saem mais, nem depois de destravar. As que já saíram são recolhidas ao travar, ao abrir travado e ao fechar com senha, com novas tentativas se o Windows recusar. Limites: a que estava sendo entregue no instante de travar pode aparecer até o Windows devolver a chamada; se o app cair, ou o Windows não responder ao fechar, elas ficam na central até vencer (10 min) ou até o app abrir de novo.
- **Tempo sem mexer:** conta também o tempo com o computador dormindo. Quem o acorda depois do limite encontra o app travado em até 1 s, antes de qualquer pedido das telas. Dormir menos que o limite, ou bloquear o Windows (Win+L), não trava por si só, como no app atual sem o acesso pelo celular. Com o tempo desligado, dormir não trava. Se o Windows não disser quando foi o último toque, vale o último conhecido.
- **Respostas de antes do bloqueio** (janela de salvar, busca do chat, testes, pergunta das preferências) não valem depois dele, nem com o app já destravado.
- **Mensagens e janela de salvar:** travar fecha as que estiverem abertas. As mensagens novas esperam a senha.
- **Preferências ilegíveis:** a pergunta "começar com os padrões?" aparece depois da senha. No app atual, com senha, ela não aparece.
- **Temporário:** se a gravação da senha falhar, o arquivo temporário é apagado. No app atual ele fica, com o hash dentro.
- **Toda parte nova precisa respeitar a trava.** Os pedidos das telas já são recusados em `Nucleo::comando`. O que não passa por ali (bandeja, atalho global, janela nova, aviso novo) precisa perguntar a `Nucleo::bloqueado()`; fora da fila do app, a `ponte::trava`. Janela do Windows nova: só com `Trava::prometer`. Notificação com detalhe: sempre com a `geracao`.

## Diferenças da etapa 3 para o app atual

- **Envio:** não segue redirecionamento. Um servidor de ntfy próprio que redirecione aparece como "recusou (301)".
- **Desistir de um envio** (10 s sem resposta, ou destino ou privacidade trocados) cancela o envio em andamento e derruba a conexão, como no app atual. Desligar os avisos de uma conta ou de um tipo é diferente, também como no app atual: só tira da fila os que ainda não começaram, e o que já está saindo termina. Trocar de destino ou privacidade só segue adiante quando nenhum passo do envio antigo pode mais começar. Se a thread dele já estava autorizada a chamar o Windows, o app espera essa chamada voltar (ela só inicia o passo, não espera a rede) e depois fecha a conexão. O fim do prazo de 10 s faz a mesma espera. Ela não tem limite próprio: se o Windows prendesse a chamada, os comandos do app ficariam parados até ela voltar, em vez de seguir com um envio antigo por começar. A exceção é o bloqueio por senha, que espera no máximo 2 s. Limite: o que já foi entregue ao Windows antes disso ainda pode sair até a conexão cair, e o que já saiu não volta. Se o serviço recebeu o resumo de estoque e a resposta se perdeu, ele pode chegar de novo 10 min depois.
- **Rede do computador:** quando ela volta e a página responde, o cartão de queda sai sozinho. No app atual, só recarregando. Se a página não tinha aberto, o cartão fica até ela abrir: a página de erro do navegador também responde.
- **Página travada:** o app pergunta a ela na hora, e a resposta cancela a recarga automática. Limite: nas páginas de login nada roda na página, então o app não sabe se ela destravou, e o cartão fica até outra página abrir ou alguém recarregar. Com a recuperação automática ligada, ela é recarregada depois de 15 s mesmo já tendo voltado.
- **Link que não abre** (arquivo trazido de outro Windows): a tela pede outro, em vez de dizer "Salvo". O valor do arquivo fica.
- **Link antigo em claro no arquivo:** passa a cifrado na próxima gravação. Se o Windows não cifrar, ele continua em claro, como no app atual, e o registro avisa sem mostrar o valor. Link novo que não cifra não é salvo.
- **Falha ao mostrar uma notificação** aparece para quem clicou em Testar e no registro, uma linha por motivo a cada hora.
- A tela ainda não mostra a lista de lives no ar (etapa 6), mas o aviso de que uma começou ou acabou já sai.

## Diferenças da etapa 2 para o app atual

- **Relatório em dois monitores:** trocar entre normal e mini mantém a janela no monitor em que ela estava. No app atual, perto da borda, ela pode pular para o vizinho.
- **CPU que o Windows não informou** aparece como "—" ou "indisponível", e o total também. Zero é só zero medido.

## Diferenças da etapa 1 para o app atual

- Todas as permissões negadas, inclusive a de copiar texto do jogo, que o app atual libera. O WebView2 não separa esse pedido.
- Desligar uma conta fecha a página do jogo, mas deixa uma página vazia aberta. No Electron a página some.
- Opções que ainda não funcionam aparecem **desligadas**, mesmo que o arquivo diga "ligada". O valor do arquivo é preservado.
- As chaves de `preferences.json` são gravadas em ordem alfabética. O conteúdo é o mesmo.
