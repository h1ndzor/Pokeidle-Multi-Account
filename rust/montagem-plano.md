# Plano da montagem do app em Rust

O que as telas de hoje pedem ao processo principal (`src/main.js`), quem atende em Rust e em que ordem montar.
Levantado em 25/12 no commit `3ae68a8` (versão 1.4.0-beta.1). As telas não são reescritas: são os mesmos arquivos de `src/`.

## Em linguagem simples

- As telas fazem **131 pedidos** diferentes. Hoje **67** funcionam; os outros **64** respondem "ainda não disponível".
- A maior parte das regras já está pronta nos crates. O que falta é a "cola": janelas, rede, disco e página do jogo.
- Nada que clica, gasta, troca de caça ou entra na Torre existe até aqui. As ações automáticas são recarregar a página que falhou e, se a pessoa ligar, recarregar uma conta por memória; as duas vêm desligadas de fábrica.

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
| `health-options` (etapa 3) | Liga os avisos do Windows e a recarga da página que falhou (até 3, desligada de fábrica) | `regras` (`account_health`) |
| `notify-options`, `notify-test`, `account-alerts` (etapa 3) | O que avisa, em quais contas, e o teste. A notificação é a do Windows | `ponte` (`avisador`) |
| `quiet-options`, `alert-rules` (etapa 3) | Não incomodar, avisos privados e as regras da pessoa | `util` (`quiet_hours`), `regras` (`alert_rules`) |
| `remote-options`, `remote-test`, `remote-discover` (etapa 3) | Discord, Telegram e ntfy, pela internet do Windows (WinHTTP). O link ou token fica cifrado (DPAPI) | `remoto` (`remote_alerts`), `ponte` (`celular`) |
| `period-options`, `period-test` (etapa 3) | Resumo por dia e por semana no celular | `dados` (`period_summary`) |
| `keep-awake` (etapa 4) | Impede a suspensão do Windows com o app aberto; a tela ainda pode apagar | `app` (Windows) |
| `tray-mode` (etapa 4) | Ícone perto do relógio: fechar esconde, "Abrir janela" mostra e "Sair" fecha. Com "Iniciar com o Windows", abre escondido | `app` (Windows) |
| `start-with-windows` (etapa 4) | Liga/desliga o início com o Windows (registro do usuário); desligado de fábrica e só no app instalado | `app` (Windows), `util` (`autostart`) |
| `economy` (etapa 4) | Modo econômico: grava a opção; o navegador passa a poder frear as páginas ao reabrir o programa | `ponte`, `app` |
| `hidden-economy` (etapa 4) | Esconde os jogos quando a janela é minimizada ou escondida | `util` (`hidden_economy`), `app` |
| `memory-options` (etapa 4) | Limites da recarga por memória e a recarga automática, uma conta por vez, desligada de fábrica; só na caça, no Centro ou em casa, com leitura atual e válida, e avisa se a conta não voltar | `ponte`, `monitor` (`memory_limit`) |

Preferências: leitura com guarda, cópia do arquivo quebrado e gravação de uma vez vêm de `preferencias`
(`guarda`, `gravacao`). A validação campo a campo de `main.js` está em `ponte/src/config.rs`, chamando o crate de cada campo.

## Pedidos que ainda não funcionam

"Falta" é o que não existe em Rust. "Pronto" é regra já portada, só esperando a cola.

| Etapa | Pedidos | Pronto | Falta |
| --- | --- | --- | --- |
| 4. App no Windows | `profile-apply`, `profile-undo`, `backup-export`, `backup-preview`, `backup-apply`, `backup-restart`, `problem-report-copy`, `browsers`, `estrito-sites`, `open-live`, `close-popups`, `schedule-save`, `password-save`, `password-remove`, `password-now`, `password-unlock`, `release-notes-dismiss` | `preferencias` (backup e bloqueio), `util` (perfis, agenda), `updates` (novidades), `suporte`* (relatório) | abrir navegador, janelas de votação, atalhos dentro do jogo e global, diálogos de arquivo, **cálculo da senha** |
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
| 4 | Pode entrar a biblioteca `scrypt` da família RustCrypto? | É a conta da senha do app. Sem ela, o bloqueio por senha não abre a senha de hoje |
| 4 | O modo estrito de sites continua sempre ligado? | Na etapa 1 fica ligado, como no app de teste. Votação e outros sites ficam bloqueados |
| 9 | Os logins serão refeitos na troca de app? | O WebView2 não lê os cookies do Electron. O provável é entrar de novo em cada conta |

## Diferenças da etapa 3 para o app atual

- **Envio:** não segue redirecionamento. Um servidor de ntfy próprio que redirecione aparece como "recusou (301)".
- **Desistir de um envio** (10 s sem resposta, ou destino ou privacidade trocados) cancela o envio em andamento e derruba a conexão, como no app atual. Desligar os avisos de uma conta ou de um tipo é diferente, também como no app atual: só tira da fila os que ainda não começaram, e o que já está saindo termina. Limite: o que já saiu não volta. Se o serviço recebeu o resumo de estoque e a resposta se perdeu, ele pode chegar de novo 10 min depois.
- **Rede do computador:** quando ela volta e a página responde, o cartão de queda sai sozinho. No app atual, só recarregando. Se a página não tinha aberto, o cartão fica até ela abrir: a página de erro do navegador também responde.
- **Página travada:** o app pergunta a ela na hora, e a resposta cancela a recarga automática. Limite: nas páginas de login nada roda na página, então o app não sabe se ela destravou, e o cartão fica até outra página abrir ou alguém recarregar. Com a recuperação automática ligada, ela é recarregada depois de 15 s mesmo já tendo voltado.
- **Link que não abre** (arquivo trazido de outro Windows): a tela pede outro, em vez de dizer "Salvo". O valor do arquivo fica.
- **Link antigo em claro no arquivo:** passa a cifrado na próxima gravação. Se o Windows não cifrar, ele continua em claro, como no app atual, e o registro avisa sem mostrar o valor. Link novo que não cifra não é salvo.
- **Falha ao mostrar uma notificação** aparece para quem clicou em Testar e no registro, uma linha por motivo a cada hora.
- A tela ainda não mostra a lista de lives no ar (etapa 6), mas o aviso de que uma começou ou acabou já sai.

## Diferenças da etapa 4 (primeira fatia) para o app atual

- **Modo econômico:** o WebView2 só aceita os argumentos do navegador na abertura. A opção é gravada na hora, mas o efeito de frear as páginas ao minimizar ou esconder vale ao reabrir o programa; no app atual vale na hora.
- **Bandeja:** o menu do ícone tem **Abrir janela** e **Sair**. Linhas de conta, ULTRA, Passe e Copiar relatório de problema dependem das etapas seguintes.
- **Iniciar com o Windows:** grava `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, valor `PokeIdleMultiRust`, com `"exe" --iniciado-pelo-windows`. Só existe no app instalado (fora de desenvolvimento e da conferência automática); abrir escondido depende de "Fechar = esconder na bandeja".
- **Recarga por memória:** vem **desligada de fábrica** neste app (no app atual vem ligada). Só recarrega na caça, no Centro ou em casa, com leitura do jogo atual e válida (menos de 1 min), sem sessão tomada, página em erro, estado em ressincronização ou atividade protegida; consulta que falhou, documento novo ou leitura velha exigem nova confirmação. O sucesso só é anunciado depois de o app confirmar que conseguiu recarregar; se não conseguir, a tela diz "Falha ao recarregar." e nada de sucesso vai para Atividade. Três minutos depois, se a conta estava caçando, o app confere se voltou à caça: se voltou, registra "Voltou para a hunt depois da recarga"; se não, avisa uma vez em Atividade e no Windows. A memória é medida a cada 3 s com a janela à vista e a cada minuto com ela minimizada ou escondida, quando a opção está ligada. O aviso da recarga usa o mesmo campo dos avisos da janela (some após 2 min ou quando a página abre).
- **Falhas do Windows:** se o Windows recusar impedir a suspensão, "Impedir que o PC suspenda" volta a desligada; se o ícone da bandeja não puder ser criado, "Fechar = esconder na bandeja" volta a desligada e o X fecha de verdade; se a janela não puder ser escondida, ela continua à vista e o modo de ocultar jogos não age. O motivo fica no registro. Recriar a bandeja não acumula ações do menu: o app registra um único ouvinte.
- **Preferências ilegíveis:** com o arquivo quebrado ou ilegível, o app não mexe no início com o Windows até a pessoa decidir começar com os padrões; aí o registro é sincronizado com os padrões (desligado).
- **Sem prova no Windows ainda:** as seis opções foram provadas no núcleo, no Linux; o `.exe` da CI ainda não as exercita.

## Diferenças da etapa 2 para o app atual

- **Relatório em dois monitores:** trocar entre normal e mini mantém a janela no monitor em que ela estava. No app atual, perto da borda, ela pode pular para o vizinho.
- **CPU que o Windows não informou** aparece como "—" ou "indisponível", e o total também. Zero é só zero medido.

## Diferenças da etapa 1 para o app atual

- Todas as permissões negadas, inclusive a de copiar texto do jogo, que o app atual libera. O WebView2 não separa esse pedido.
- Desligar uma conta fecha a página do jogo, mas deixa uma página vazia aberta. No Electron a página some.
- Opções que ainda não funcionam aparecem **desligadas**, mesmo que o arquivo diga "ligada". O valor do arquivo é preservado.
- As chaves de `preferences.json` são gravadas em ordem alfabética. O conteúdo é o mesmo.
