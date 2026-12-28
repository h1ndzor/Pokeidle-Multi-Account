# Plano da montagem do app em Rust

O que as telas de hoje pedem ao processo principal (`src/main.js`), quem atende em Rust e em que ordem montar.
Levantado em 25/12 no commit `3ae68a8` (versão 1.4.0-beta.1). As telas não são reescritas: são os mesmos arquivos de `src/`.

## Em linguagem simples

- As telas fazem **131 pedidos** diferentes. Hoje **89** funcionam; os outros **42** respondem "ainda não disponível".
- A maior parte das regras já está pronta nos crates. O que falta é a "cola": janelas, rede, disco e página do jogo.
- Nada que clica, gasta, troca de caça ou entra na Torre foi escrito no app até aqui. As extensões poderiam fazer isso por conta própria, como no navegador; por isso, e pelo login, elas estão desligadas nas contas. A única ação automática é recarregar a página que falhou, desligada de fábrica.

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
| `keep-awake` (etapa 4) | Impede a suspensão do Windows com o app aberto; a tela ainda pode apagar | `app` (Windows) |
| `tray-mode` (etapa 4) | Ícone perto do relógio: fechar esconde, "Abrir janela" mostra e "Sair" fecha. Com "Iniciar com o Windows", abre escondido | `app` (Windows) |
| `start-with-windows` (etapa 4) | Liga/desliga o início com o Windows (registro do usuário); desligado de fábrica e só no app instalado | `app` (Windows), `util` (`autostart`) |
| `economy` (etapa 4) | Modo econômico: grava a opção; o navegador passa a poder frear as páginas ao reabrir o programa | `ponte`, `app` |
| `hidden-economy` (etapa 4) | Esconde os jogos quando a janela é minimizada ou escondida | `util` (`hidden_economy`), `app` |
| `profile-apply`, `profile-undo` (etapa 4) | Aplicam o perfil (modo leve, economia, impedir suspensão) e desfazem o último; impedir a suspensão age na hora, a economia vale ao reabrir. A recarga por memória não existe aqui: nem o perfil liga, nem entra nas prévias | `util` (`performance_profiles`) |
| `schedule-save` (etapa 4) | Só guarda os horários, e a tela mostra os guardados. Nenhuma conta liga ou desliga por eles ainda | `util` (`schedule`) |
| `release-notes-dismiss` (etapa 4) | Dispensa as novidades da versão e a marca como vista | `updates` (`release_notes`) |
| `problem-report-copy` (etapa 4) | Copia o relatório de problema, só com campos de uma lista de permissão | `ponte` (`problema`, `area`) |
| `password-save`, `password-remove`, `password-now`, `password-unlock` (etapa 4) | Senha do app, bloqueio na hora, por inatividade e ao abrir. O `password-lock.json` é o mesmo do app atual | `preferencias` (`bloqueio`, `senha`), `ponte` (`bloqueio`) |
| `backup-export`, `backup-preview`, `backup-apply`, `backup-restart` (etapa 4) | Backup das configurações no mesmo formato do app atual: exporta só campos da lista de permissão, inclusive dentro de objetos aninhados; confere, aplica tudo ou nada com cópia de volta e reinicia. Ao restaurar, só entram aparência, nomes, cores e disposição; o resto fica como está no computador, e a prévia diz o que vem e o que não vem (a ordem não é só posição: com contas fechadas, decide também quem vem primeiro); prévia sem nada restaurável não fica pendente — aplicar direto recusa sem gravar; extensões e lives não entram | `preferencias` (`backup`, `backup_session`), `ponte` |
| `memory-report`, `memory-report-copy` (só deste app) | Para onde vai a memória: soma de todos os processos por grupo (contas, telas, navegador das contas, lives, navegador das lives, o próprio programa), para ler e para copiar. O cartão é posto pela `ponte.js` em Ajustes > Desempenho; as telas de `src/` não mudam | `ponte` (`memoria`), `app` (WebView2 e Windows) |
| `sniper-import`, `sniper-folder`, `sniper-enabled`, `sniper-remove`, `hunt-import`, `hunt-folder`, `hunt-enabled`, `hunt-remove` (etapa 5) | Copiar o Rotom Sniper e a /hunt do navegador ou de uma pasta e remover. Ligar numa conta é recusado, com o motivo. Ver "Diferenças da etapa 5" | `suporte` (`rotom_sniper`, `extension_check`), `ponte` (`extensoes`), `app` (WebView2) |

Preferências: leitura com guarda, cópia do arquivo quebrado e gravação de uma vez vêm de `preferencias`
(`guarda`, `gravacao`). A validação campo a campo de `main.js` está em `ponte/src/config.rs`, chamando o crate de cada campo.

## Pedidos que ainda não funcionam

"Falta" é o que não existe em Rust. "Pronto" é regra já portada, só esperando a cola.

| Etapa | Pedidos | Pronto | Falta |
| --- | --- | --- | --- |
| 4. App no Windows | `memory-options`, `browsers`, `estrito-sites`, `open-live`, `close-popups` | `suporte`* (relatório) | abrir navegador por conta, janelas de votação, atalhos dentro do jogo e global, a tela de `memory-options` |
| 5. Extensões | `sniper-auto-update`, `sniper-cockpit`, `sniper-copy`, `hunt-auto-update` | `suporte` (conferência, busca nos navegadores e `rules_for_copy`); importar, conferir e remover feitos; ligar por conta feito e **desligado** | A janela do cockpit, ler e gravar regras por ela, e a importação sozinha na abertura |
| 6. Lives | `lives-app-config`, `lives-app-login`, `lives-app-logout`, `lives-app-open`, `lives-app-close`, `lives-app-reload`, `lives-app-favorite`, `lives-app-swap`, `twitch-config`, `twitch-login`, `twitch-logout`, `twitch-watch`, `kick-options`, `kick-install`, `kick-violentmonkey`, `kick-copy` | `lives`, `kick`, `regras` (`lives_policy`); as janelas escondidas e mudas, com o saldo (`lives-app-*`); baú e Daily indisponíveis | Servidor local da Kick; `kick-userscript.js`; os pedidos `twitch-*` e `kick-*`; os cliques de recompensa |
| 7. Automações | `ultra`, `passe`, `daily`, `passe-auto`, `auto-hunt`, `auto-hunt-v2-config`, `torre-swap`, `torre-escolha`, `torre-auto` | `jogo`, `hunt`, `torre` (`torre2`* refeita) | Executar na página, uma automação por vez; `torre-swap.js` |
| 8. Celular | `mobile-status`, `mobile-serve-check`, `mobile-start`, `mobile-stop`, `mobile-set-origin`, `mobile-actions-opt-in`, `mobile-pair-open`, `mobile-pair-approve`, `mobile-revoke`, `mobile-revoke-all` | `remoto` (autenticação e cripto), `suporte`* | Servidor; tratar falha do sorteio do sistema sem derrubar o app |
| 9. Trocar de app | `update`, `update-channel` | `updates` | Instalador, atualizador e trazer as preferências do app atual |

\* Aprovado ou em revisão em outra branch; ainda não está na base `3ae68a8`.

## Ordem e motivo

1. **Janela, telas, 4 contas e preferências** (feita).
2. **Ler o jogo, sem agir** (feita: leitura, relatório flutuante, CPU e memória, exportar e abrir no navegador). Tudo que vem depois depende dessa leitura. Dá para comparar os números com o app atual.
3. **Avisos** (feita). Usam só leitura e já dão utilidade diária. Os do Sniper, da Kick, do Passe e da Torre chegam com as etapas deles.
4. **App no Windows** (em parte: bandeja, opções do Windows, perfis, senha e backup feitos; falta o que está na tabela acima). Fecha o que a pessoa espera de um programa.
5. **Extensões** (primeira parte feita: importar e remover; ligar por conta existe, mas está desligado até o Yuri decidir). Falta o cockpit, sem o qual as regras do Sniper só mudam pelos controles que ele puser no jogo.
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

## Memória: alavancas e relatório

Meta do dono: perto de 500 MB com 4 contas e lives escondidas (hoje, quase 6 GB somando o Firefox e as lives). É meta, não
promessa: só o Windows com o jogo e as lives de verdade diz quanto cada alavanca tira. O que o código faz:

- **Relatório por grupo** (`ponte::memoria`, pedidos `memory-report` e `memory-report-copy`). A cada medida (a mesma de 3 s do
  rodapé e do vigia das lives), cada processo dos dois navegadores e o do programa entram num grupo só: a conta cuja página ele
  mostra (inclusive quadros de outro site dentro dela), as telas, o navegador das contas (principal, placa de vídeo, rede,
  auxiliares e páginas sem dono), cada live, o navegador das lives e o programa. Memória é a de cada processo na RAM e só dele
  (a coluna "Memória" do Gerenciador de Tarefas); somando todos, é o que o programa ocupa. Processo sem número do Windows deixa o
  grupo como "pelo menos" e nunca vira zero. Página com donos de tipos diferentes fica com o navegador: dividir seria inventar.
  O texto só tem números, estados e frases fixas: nem nomes, nem nicks, nem canais, nem endereços, nem pastas (há teste).
- **Nível de memória baixo** (`MemoryUsageTargetLevel = Low`) nas contas fora de vista (janela minimizada ou escondida, conta
  fora da área no modo foco ou leve, jogos escondidos, app travado) e em toda live escondida. A janela de entrada (login) fica no
  normal. Baixo não suspende nem congela: a página continua rodando e o navegador devolve caches e memória que ela não usa. Quando
  volta à vista, a conta pede o normal de novo. Se o WebView2 recusar (versão antiga), nada muda e o registro avisa uma vez.
- **Lives escondidas no mínimo:** 160p, imagens bloqueadas e chat escondido, valha o que valer na tela (que continua mostrando a
  escolha da pessoa, sem gravar por cima). Os pontos dependem de o vídeo estar tocando, não da qualidade, das imagens nem do chat.
  Exceção: com "mostrar o saldo" ligado, o chat fica como a pessoa escolheu, porque o saldo da Twitch fica na coluna do chat e
  esconder o lugar dele não foi conferido numa página de verdade. A entrada (login) não muda.
- **Um processo por site nas telas** (`--process-per-site` no navegador das contas). As 10 telas e o relatório, que são o mesmo
  site e o mesmo perfil, passam a dividir um processo. As contas não se juntam: cada uma é um perfil, e o navegador nunca põe dois
  perfis no mesmo processo. Sites diferentes também não: o isolamento de sites, a caixa de areia e a segurança web ficam como estão.
- **Não feito, de propósito:** juntar as lives num processo (dividiriam a thread principal e uma travada levaria as outras),
  diminuir a janela das lives (ganho de poucos MB e risco de a página virar o leiaute de celular, onde os seletores do saldo não
  foram vistos), o modo de aparelho fraco do navegador e limites de memória do JavaScript (podem derrubar a página do jogo), e
  congelar ou frear páginas (o jogo e as lives precisam continuar contando).
- **Desligar tudo:** abrir o programa com a variável `POKEIDLE_RAM=padrao` (`ponte::memoria::VARIAVEL`). Serve para comparar e
  para o caso de uma alavanca atrapalhar. O relatório diz se elas estão ligadas.
- **Na CI** (`app/ci/conferir.ps1`, sem mudar workflow): depois de `gravar` e `reler`, as fases `memoria-antes` e
  `memoria-depois` abrem as 4 contas e 4 lives sintéticas (vídeo que toca de verdade, feito de um desenho; chat com figurinhas),
  medem com tudo à vista e com a janela minimizada e publicam a comparação por grupo numa anotação. Só informa: nunca reprova.
  As fases `gravar` e `reler` rodam com o nível baixo e o processo por site ligados, como no uso real, mas sem as opções forçadas
  das lives, porque os passos delas conferem justamente o chat que vai e volta e as imagens que chegam ao filtro.
- **O que só o Windows prova:** se o WebView2 aceita `--process-per-site` e quantos processos de tela somem; quanto o nível baixo
  tira de uma conta minimizada e de uma live de verdade; se a Twitch e a Kick contam os pontos igual com 160p, sem imagens e sem
  chat (o normal é contar; não foi medido); e quanto uma conta parada demora para voltar ao normal ao aparecer.

## Diferenças da etapa 6 (lives no app) para o app atual

- **O baú e o Daily da Kick estão indisponíveis.** Ligar um deles é recusado com "Ainda não disponível nesta versão em Rust.", as duas opções aparecem apagadas, e não há neste programa um script de live que clique. Porquê:
  - O app atual clica no primeiro botão com o nome certo. A revisão de 27/12 mostrou, em páginas falsas, que ele escolhe um botão **pago** de mesmo nome.
  - Uma regra mais fechada precisa saber o lugar oficial do botão. O que temos vem de nomes nunca conferidos num clique real (`IDEIAS.md`: "ainda sem teste real do clique"), e um preço escrito fora do bloco do botão continua invisível para ela.
  - Para voltar: ter o HTML real dos dois lugares, com e sem prêmio, ou, na Twitch, usar a operação de resgate com o número do bônus, sem botão nenhum. É o que faz a extensão BetterTTV, mas é outra forma de automação e precisa de decisão do Yuri.
- **Saldo.** Como no app atual: desligado de fábrica, só com o aceite do risco, só em live oficial aberta e pronta (nunca na janela de entrada), a cada 30 s, e pausa depois de 3 falhas. Não é gravado: ao abrir o programa ou destravar, volta desligado. As funções que leem são as mesmas, letra por letra (há teste). O que é diferente:
  - **Script atrasado desiste.** Se a página só conseguir rodá-lo depois de 10 s, ele para antes de ler. É o mesmo prazo em que a janela é dada como travada e fecha.
  - **Desligar ou travar no meio.** O pedido que ainda não saiu é descartado, e a licença é perguntada de novo no último instante antes de o script ir para a página. Um script já entregue ao navegador nesse instante não tem volta.
  - **Não tem prova nos sites de verdade.** Se os nomes mudarem, aparece "—".
- **Daily, no modelo:** só pegar o prêmio zera a conta de falhas, e um painel aberto sem o botão conta como uma. No app atual, abrir o painel zera a conta, e abrir e falhar podem se repetir sem fim.
- **Navegador só das lives.** Elas usam outra pasta (`navegador-lives`) e, por isso, outro navegador do WebView2, além de um perfil próprio. É o que permite dar a elas uma regra de rede e a de tocar sem clique sem mexer no jogo, e o que impede o filtro dos trabalhadores delas de alcançar os das contas. Custo: mais processos do navegador enquanto houver uma live ou uma entrada aberta (nenhum sem elas). Quanto isso pesa aparece no relatório de memória (grupo "Navegador das lives") e na medição da CI; com as páginas de verdade, ainda não foi medido. Quando a última janela fecha, esse navegador sai; a próxima espera ele terminar (até 5 s), porque nascer no meio da saída fazia a janela falhar.
- **Página vazia até tudo estar confirmado.** A janela nasce vazia e escondida. O endereço só abre depois de o WebView2 confirmar cada trava, responder que está sem som e avisar o fim de uma segunda abertura da página vazia. Se uma parte falhar (inclusive num WebView2 antigo, sem o filtro por origem), a live não abre e a tela avisa.
- **Lista fechada em todos os pedidos.** Página principal, quadros (também os de outra origem, os de dentro de quadros e os redirecionamentos deles) e pedidos da página seguem `regras::lives_policy`, sem nenhum servidor a mais. Pedidos de service worker e shared worker são sempre recusados, como no app atual, onde eles não têm janela dona. `blob:` e `data:` passam só como sub-recurso: já estão na memória, não alcançam servidor, o app atual nem os vê passar, e o vídeo depende deles. Como quadro ou página, não abrem.
- **O filtro do WebView2 tem uma fresta, e a rede a fecha.** Medido na CI (WebView2 158): alguns pedidos das primeiras linhas da página, como `fetch` e `script`, não são avisados ao filtro, e quais escapam varia de uma vez para outra. Dois segundos depois, todos são. Ele também não avisa WebSocket nem conexão antecipada. Por isso o navegador das lives não encontra nome nenhum fora dos servidores da lista (`navegacao::regra_de_servidores`, tirada das mesmas constantes): isso vale desde o primeiro instante e para qualquer origem. O que sobra: na fresta, uma página da Twitch pode alcançar um servidor da Kick da mesma lista, ou o contrário, ou usar `http` com um deles; e um WebSocket para um servidor da lista passa, enquanto o app atual cancela todos.
- **Atrás de um proxy as lives não abrem.** A regra acima também não encontra o nome do proxy: na medição com um proxy de mentira, nenhuma conexão chegou a ele, nem para os servidores da lista. É o lado seguro, mas é uma diferença para o app atual.
- **Entrada:** segue qualquer página de login permitida, com ou sem documento novo, e o título acompanha o servidor. Fora delas, a navegação é barrada; se a página trocar o próprio endereço para fora, a janela fecha. A janela não tem pai no Windows (o Electron prende na principal).
- **Erro do site:** uma resposta HTTP 400 ou maior conta como falha na live, na abertura e na recarga. O app atual aceita a página de erro como aberta. Na entrada, a página de erro fica à vista e a pessoa decide.
- **Sem resposta:** a abertura tem 30 s e cada script, 10 s. Passou disso, ou o WebView2 avisou que a página travou, a live fecha com aviso e uma nova tentativa, como no app atual. Script que dá erro nunca conta como "nada a mudar".
- **Scripts** (qualidade, estado do vídeo, chat) rodam num mundo separado do da página, como no app atual, e o texto dos dois primeiros é o mesmo de `src/lives-view.js` (há teste). O chat some por uma folha de estilo construída, que não passa pelo HTML da página. O estado "tocando" é o que o elemento de vídeo diz; não prova que a plataforma contou a pessoa.
- **Fechar de verdade.** O Tauri só confirma que recebeu o pedido de destruir. O app pergunta ao Windows se a janela ainda existe; a que não sair em 2 s some da tela e o app insiste a cada segundo. Cada janela leva uma marca com o número dela, porque o Windows reaproveita os identificadores.
- **Sair da Twitch e da Kick** só diz que deu certo depois de o Windows confirmar que nenhuma janela das lives existe e de o WebView2 confirmar que apagou TUDO do perfil delas (`ClearBrowsingDataAll`). Se uma janela não fechar em 10 s, nada é apagado e a tela pede para tentar de novo. O WebView2 não tem confirmação separada para o cache de autenticação HTTP; os logins das duas plataformas são cookies.
- **Vigia de memória** mede pelos processos do navegador das lives (a cada ~3 s, sem depender do rodapé estar à vista) e a RAM livre que o Windows informa. A recarga só na página certa; depois dela, 10 min de carência por live. O aviso vai só para o Registro de erros: o painel de memória do relatório flutuante do app atual não ganhou linha de lives.
- **Relógio:** o tick de 5 s das lives roda na batida de 1 s do app, com a cadência própria guardada.
- **Seguidas primeiro.** A ordem das lives é: canais parceiros que a pessoa segue (maior saldo de pontos já lido naquele canal; no empate, mais vistas) e depois os demais por audiência. Sem nenhuma seguida no ar, vale um parceiro não seguido. `lives-app-favorite` marca à mão o canal aberto na tela e isso vale como seguida. A leitura automática do botão Seguir e da lista lateral foi **removida**: sem o HTML real, os seletores genéricos podiam marcar outro canal ou um botão que não era o do canal. `seguir.js` só devolve `desconhecido` com lista vazia, e `desconhecido` nunca é tratado como "não segue". Só o favorito manual conta como seguida.
- **Regra de estados (por plataforma; `lives_app::Proposta`).** *Leitura válida*: só decide a plataforma que tem lista de oficiais válida em alguma conta aberta (socket aberto, welcome, quadro há até 120 s e a lista daquela plataforma presente — `GameWatch::app_lives_lidas`). Sem ela nada muda: não abre, não avisa, não solta dispensada e o sumiço de uma janela não conta como queda. *Vaga*: alvo menos abertas. *Dispensada*: fechada à mão. *Avisada*: cada candidata no máximo uma vez por vaga.
- **Fechar à mão.** O canal fechado pela tela entra em `dispensadas`: fica fora das duas escolhas automáticas (vaga por queda e prioridade) até a pessoa clicar em **Abrir lives oficiais agora** (ou recarregar o mesmo canal), ou até uma leitura válida da plataforma mostrar o canal fora do ar (encerramento comprovado); depois disso ele é candidata comum quando voltar. Desconexão do jogo, 120 s sem quadros ou reconexão que ainda não trouxe a lista daquela plataforma não soltam a dispensa. O retorno assíncrono do fechamento da janela também não.
- **Troca quando cai ou encerra.** Quando uma live sai das oficiais, a janela falha ou fecha, o app tenta abrir a próxima da ordem numa vaga que já era da pessoa (`lives-app-open` fixa o número de janelas por plataforma; o app não aumenta sozinho). O aviso vai para a Atividade e para o Windows, com o nome do canal que caiu. O padrão é trocar sozinho e avisar (`lives-app-swap` = `auto`). Com `notify` ("só avisar"), nada abre sozinho: há uma proposta por vaga, e a notificação traz o botão **Trocar** com o número da proposta (argumento `lives-trocar:plataforma:número`). A proposta fica enquanto a candidata continuar válida (no ar, fechada, fora das excluídas), mesmo que a audiência mude a ordem; se ela deixar de valer, passa para a próxima, com aviso só se essa ainda não foi avisada nesta vaga. O clique só age se o número for o da proposta vigente e a candidata ainda valer; aviso antigo ou repetido não faz nada. O canal que acabou de cair fica 10 min fora da escolha automática, para não ficar pulando para o mesmo canal que falhou. Sem substituta na hora, o app avisa uma vez mesmo assim e mantém o relógio de 5 s batendo enquanto houver alvo (`alvo > 0`; para em fechamento manual de tudo, logout, desligamento, trava ou saída das plataformas). Quando uma candidata aparece, a vaga é preenchida (ou proposta com botão no modo "só avisar").
- **Seguida funcionando não é trocada; retirada por prioridade exige prova.** Uma live seguida que está tocando não sai do lugar, mesmo que outra seguida entre ou depois de 10 min. Só cede lugar por prioridade quem a página confirmou como `Seguindo::Nao` e não é favorito; `desconhecido` (inclusive falta de leitura) nunca cede. Com a leitura automática removida, essa retirada por prioridade não ocorre no uso normal. O limite de uma troca a cada 10 min por plataforma continua no código para quando houver sinal confirmado. O saldo conhecido fica na sessão.
- **Favoritos e modo de troca ficam guardados.** `lives-app.json`, ao lado de `preferences.json`, guarda só o modo (`auto`/`notify`) e os nomes dos canais favoritos (`twitch:canal`, `kick:canal`); nada de lives abertas, pontos, leituras ou senhas. É lido ao abrir (arquivo ausente, inválido ou grande demais volta ao padrão com aviso no registro, sem derrubar o app) e gravado a cada mudança com temporário restrito e rename. Abrir o programa não abre lives sozinho; o alvo de janelas e os saldos conhecidos continuam só na sessão. A notificação de troca respeita o silêncio, o modo privado (texto genérico, sem canal) e o interruptor geral de avisos do Windows; não depende de `notify.lives`.
- **O que não tem prova no Windows:** o botão da notificação (`<action>` do XML, lido pelo evento de ativação em `app/src/notificacoes.rs`) e o comportamento das páginas da Twitch/Kick. A leitura do botão Seguir foi removida justamente por não ter HTML real para confirmar os seletores. No Linux há teste do XML, do clique pelo núcleo, da regra de desconhecido e do fechamento manual.
- **O que tem prova.** No núcleo: testes por pedido (`estapa6.rs`), a política (`navegacao.rs`) e a janela inteira com navegador e Windows falsos (`ponte/tests/live.rs`). No `.exe`, na CI: as páginas falsas da Twitch e da Kick passam pelo caminho completo, da tela ao WebView2, inclusive as três recompensas, com botões errados à vista. O script delas também roda num Chromium com dezenas de páginas (`app/ci/recompensas.test.cjs`, fora da CI). Os servidores da lista são desviados para uma porta local que anota quem foi procurado, e os de fora não são encontrados, como no uso real.
- **O que não tem prova:** as páginas de verdade (login, vídeo, 160p, chat); a regra de rede com o texto exato de uso real, que libera os servidores de verdade (a conferência usa a mesma lista, desviada); redirecionamento feito pelo servidor (30x), porque a conferência só redireciona por script; e o áudio que sai na placa de som (o que se confere é a resposta do WebView2).

## Diferenças da etapa 5 (extensões) para o app atual

- **Desligadas nas contas, à espera de decisão do Yuri.** O jogo mostra a tela de login na mesma página em que se joga (é assim que o app reconhece "na tela de login": `inGame` em `src/game-watch.js`), e a volta do Google, Discord, Kick ou Twitch termina nela. Uma extensão que lê o jogo lê também essa tela. O WebView2 não oferece ligar uma extensão "só depois do login": o escopo dela é o site. Por isso não há garantia de que ela não observe a entrada da conta.
  - O que o app faz: o navegador das contas nasce com `AreBrowserExtensionsEnabled = FALSE`. A documentação da Microsoft diz que, assim, nem a extensão já instalada no perfil fica disponível, e a CI confere isso com um perfil em que ela estava ligada e rodando. Ligar devolve o motivo e não grava nada. As escolhas antigas são apagadas.
  - A chave é `Mundo::extensoes_nas_contas` (`ponte/src/nucleo.rs`): `false` por padrão. Só os testes e a fase "gravar" da conferência automática, com páginas sintéticas e sem internet, respondem `true`, para o caminho abaixo continuar provado.
  - Risco que sobraria se fossem ligadas: com acesso ao jogo, a extensão pode ler o que se digita na tela de entrada dele, o conteúdo da página e a sessão guardada nela. Com `tabs` ou `webNavigation`, se o WebView2 as oferecer às extensões (não medido), pode ver também os endereços da navegação do login, que podem levar códigos. A senha digitada na página do Google, Discord, Kick ou Twitch fica fora do alcance declarado, porque a conferência recusa esses sites.
  - O app atual tem esse mesmo risco: carrega as duas, ligadas de fábrica nas 4 contas, na mesma sessão e página do login, e não recusa nenhum site nem permissão (`src/extension-check.js` só confere o formato). Em troca, o Electron documenta menos APIs para extensões do que o Chromium inteiro.

O que segue vale para quando, e se, a chave for ligada:

- **O jogo só abre com certeza.** Antes de abrir o jogo, cada perfil confirma o que está ligado, inclusive o de conta desligada. Sem resposta, com um passo fora do prazo ou com IDs diferentes dos esperados, o jogo não abre naquela conta (ou é fechado), com o motivo na conta, até fechar e abrir o app: um pedido atrasado ainda pode terminar depois de uma conferência boa. Nessa dúvida nada é trocado nem apagado, e a tela não diz "removido".
- **Ligar que dá erro não fica salvo.** A escolha só é gravada depois de a extensão carregar.
- **Pasta sem registro, ou recusada que não sai do lugar.** A primeira é tratada como recusada. Na segunda, o navegador das contas nasce sem extensões até a abertura seguinte.
- **Começam desligadas.** No app atual, as duas vêm ligadas nas 4 contas e se importam sozinhas. Aqui a pessoa importa e depois liga, conta por conta. Um arquivo de preferências que diga "ligada" sem haver nada importado não liga nada, e remover e importar de novo recomeça do zero.
- **Conferência antes de cada carga, e não só ao importar.** O app guarda em `extensoes/<nome>.json` a impressão digital (SHA-256 dos nomes e conteúdos) do que foi importado. Ela é comparada na abertura, antes de o navegador nascer, porque o WebView2 carrega sozinho o que ficou instalado no perfil, e de novo a cada conta que recebe a extensão. Arquivo trocado, a mais ou a menos: não carrega, a pasta vira `<nome>.recusada`, e a pessoa vê uma mensagem. O jogo abre sem ela. Isto detecta troca e estrago; não prova quem fez a extensão nem segura quem já controla a pasta do usuário, que também pode trocar a impressão.
- **Arquivos trancados.** Com o app aberto, o Windows não deixa outro programa gravar, apagar nem renomear os arquivos conferidos.
- **Páginas de login.** As contas entram pelo Google, Discord, Kick e Twitch na mesma página em que jogam. A extensão que declarar acesso a um desses sites, a todos os sites ou a arquivos é recusada, e também a que pedir uma permissão que não depende de site (`debugger`, `nativeMessaging`, `proxy`, `declarativeNetRequest` e outras, em `PROIBIDAS`). O app atual aceita todas. **O pacote verdadeiro das duas não foi visto:** se um deles pedir um acesso desses, a importação é recusada com o nome do site, e a decisão volta para o Yuri. A permissão `tabs` é aceita: ela mostra à extensão o endereço das abas, inclusive o do login, mas não o que se digita.
- **Só nas contas.** As telas ficam em outro perfil, onde nada é instalado. As lives e as janelas de entrada usam outro navegador, criado sem suporte a extensões. Todo perfil do WebView2 já traz duas extensões internas da Microsoft (leitor de PDF e área de transferência), que não se deixam desligar; o app não mexe nelas.
- **Desligar não desinstala.** O WebView2 oferece desligar e desinstalar. O app só desliga, porque a documentação não garante que os dados sobrevivam a uma desinstalação. Desligar uma conta também desliga as extensões dela.
- **Travado pela senha:** os oito pedidos são recusados, e uma importação em andamento é descartada, mesmo que termine depois de destravar. As contas continuam jogando com as extensões que já tinham, também se o app abrir travado, como no app atual.
- **Falha do WebView2:** a carga tem 8 s por conta. Se ele recusar a extensão e confirmar que nada ficou ligado, o jogo abre sem ela, com o motivo. Se não responder, vale "O jogo só abre com certeza".
- **Se a troca falhar no meio,** a versão anterior continua. Durante a troca valem as duas impressões, para uma queda de energia não invalidar nenhuma. A única cópia boa guardada em `.antigo` nunca é apagada pelo app (regra do crate `suporte`).
- **Compras do Sniper** ainda não viram aviso (o tipo aparece apagado em Alertas).
- **O que tem prova.** No núcleo: cada pedido com arquivos de verdade e navegador falso, incluindo pacotes hostis, pasta trocada, falha de disco e app travado (`ponte/tests/extensoes.rs`). No `.exe`, na CI: uma extensão de mentira, num Chrome de mentira, passa pelo caminho inteiro no WebView2 (ver `app/ci/passos.json`), e na segunda abertura, com a chave desligada, não roda.
- **O que não tem prova:** o Rotom Sniper e a /hunt verdadeiros, no jogo; se as regras sobrevivem a remover, fechar e importar de novo; e o que uma extensão consegue fazer com as APIs do WebView2 que o Electron não oferecia.

## Diferenças da etapa 4 para o app atual

- **Relatório de problema sem texto livre.** O app atual copia as últimas linhas do registro e apaga delas o que reconhece como pessoal. O que ele não reconhece passa: um nome solto, uma pasta em outro disco, um endereço. Aqui vale o contrário: do registro só saem a hora, o nível, a parte do app, o número da conta e uma frase fixa do programa. O resto da linha nunca é copiado, e um evento sem frase vira "detalhe omitido". Segurança vale mais que paridade. O custo: o relatório não diz, por exemplo, qual site foi bloqueado nem o motivo do Windows. Isso continua em Ajustes > Registro de erros, no computador da pessoa.
- **Evento novo no registro** precisa de uma frase em `FRASES` (`ponte/src/problema.rs`) para aparecer no relatório.
- **Cópia confirmada, sem backup do que já estava lá:** a tela só diz "Copiado" depois de o Windows aceitar. Se ele recusar, a tela diz que não deu e **a área pode ficar vazia**: o texto anterior não é guardado nem devolvido. Um backup devolvido voltaria sem as restrições de histórico e nuvem que o texto original tinha na área, e ler texto de outro programa sem limite de tamanho não é seguro; por isso o app copia só o que ele mesmo preparou, e a recusa final perde o conteúdo de antes (uma imagem ou um arquivo copiado se perde do mesmo jeito).
- **Novidades** vão dentro do programa (`rust/app/NOVIDADES.md`), e não num arquivo ao lado dele. Só dispensar marca a versão como vista. Por isso elas aparecem também na primeira abertura, o que o app atual não faz.
- **Travado, as contas continuam abertas e jogando**, sem som, como no app atual. O app esconde e desliga o quadro do Windows que contém cada página (nem teclado nem mouse chegam nela), sem avisar o WebView2, para o jogo continuar rodando.
- **Ordem ao travar:** no mesmo instante caem a autorização dos envios ao celular e a dos avisos com detalhe. Depois: esperar a chamada de envio que já estava dentro do Windows (no máximo 2 s, para as contas não ficarem na tela), esconder as contas, mostrar a tela da senha, fechar o resto, recolher as notificações e, por último, o som.
- **Bloqueio só conta como feito quando a janela confirma** que escondeu tudo e que nenhuma mensagem ou janela de salvar de antes continua aberta. Se a janela recusar, ou não confirmar em 3 s, ela é minimizada antes de qualquer outra coisa, o título diz "BLOQUEIO INCOMPLETO", o registro anota e o pedido se repete a cada segundo. Mesmo assim, nenhum pedido das telas é atendido.
- **Bandeja, segunda abertura, clique em aviso e início escondido:** passam pela fila do app, que confere antes o tempo sem mexer. Travado, a janela só aparece depois de confirmado que as contas estão escondidas, e só com a senha. Se as contas não sumirem, ela não aparece, e a segunda abertura avisa que o app não respondeu. **Sair**, no ícone, continua funcionando travado: fecha sem mostrar nada, e o app só abre de novo com a senha.
- **Ocultar jogos ao minimizar:** travado, esconder continua valendo, e mostrar espera a senha. Até lá as páginas ficam como estavam.
- **Copiar o relatório de problema:** se outro programa segurar a área de transferência e o app travar nesse meio-tempo, nada é copiado, e o que a pessoa tinha na área fica como está. Travar não apaga a área.
- **Suspensão que o Windows não solta:** ao desmarcar a opção ou desfazer um perfil, se o Windows recusar, a escolha da pessoa fica gravada, a tela mostra a opção ligada, que é a verdade, e o app pede de novo a cada 5 s até ele soltar, também travado. Fechar o programa sempre solta.
- **Notificações:** as de antes do bloqueio que ainda esperavam a vez não saem mais, nem depois de destravar. As que já saíram são recolhidas ao travar, ao abrir travado e ao fechar com senha, com novas tentativas se o Windows recusar. Limites: a que já tinha sido entregue ao Windows no instante de travar pode aparecer até ele devolver a chamada (uma ainda em preparação não sai); se o app cair, ou o Windows não responder ao fechar, elas ficam na central até vencer (10 min) ou até o app abrir de novo.
- **Tempo sem mexer:** conta também o tempo com o computador dormindo. Quem o acorda depois do limite encontra o app travado em até 1 s, antes de qualquer pedido das telas. Dormir menos que o limite, ou bloquear o Windows (Win+L), não trava por si só, como no app atual sem o acesso pelo celular. Com o tempo desligado, dormir não trava. Se o Windows não disser quando foi o último toque, vale o último conhecido.
- **Respostas de antes do bloqueio** (janela de salvar, busca do chat, testes, pergunta das preferências) não valem depois dele, nem com o app já destravado.
- **Mensagens e janela de salvar:** travar fecha as que estiverem abertas. As mensagens novas esperam a senha.
- **Preferências ilegíveis:** a pergunta "começar com os padrões?" aparece depois da senha. No app atual, com senha, ela não aparece.
- **Temporário:** se a gravação da senha falhar, o arquivo temporário é apagado. No app atual ele fica, com o hash dentro.
- **Toda parte nova precisa respeitar a trava.** Os pedidos das telas já são recusados em `Nucleo::comando`. O que quiser mostrar a janela chama `Nucleo::pedir_janela`. O que não passa por ali (atalho global, janela nova, aviso novo) precisa perguntar a `Nucleo::bloqueado()`; fora da fila do app, a `ponte::trava`. Janela do Windows nova: só com `Trava::prometer`. Notificação com detalhe: sempre com a `geracao`.

## Diferenças da etapa 4 para o app atual

- **Backup, janelas e gravação:** exportar e conferir usam as janelas do Windows de salvar e abrir (a sugestão de nome vai para Downloads); aplicar pode falhar no meio e deixa as preferências como estavam; reiniciar espera o navegador das contas gravar os cookies e abre o app de novo. Travar o app cancela um pedido de reinício que ainda não saiu.
- **Backup, restaurar só o que é inerte.** O app atual traz de volta as 41 configurações do formato. Aqui só voltam 10 (`RESTAURAVEIS`, em `preferencias/src/backup.rs`): `appearance`, `rail`, `focusColumn`, `viewMode`, `names`, `colors`, `zoom`, `order`, `zoomFull` e `miniReport`. As outras 31 ficam **como estão no computador**, ligadas ou desligadas, mesmo que o arquivo diga outra coisa.
  - **Porquê:** duas revisões acharam, chave a chave, combinações que reabriam uma conta, multiplicavam avisos, ligavam a bandeja ou desfaziam proteção em duas aplicações seguidas. Com a lista de permissão, o que está fora dela nem fica guardado para aplicar.
  - **O custo:** quem troca de computador refaz à mão avisos, agendas, objetivos, atalhos, contas ligadas, som, endereço do jogo, desempenho e opções do Windows. A prévia mostra os nomes do que vem e do que não vem.
  - **Chave nova no formato** não é restaurada até alguém a pôr em `RESTAURAVEIS`, e o teste `nenhuma_chave_fora_da_lista_muda` reprova sem um caso para ela. Um arquivo com chave que o app não conhece continua recusado inteiro.
  - **Primeira abertura, ainda sem arquivo de preferências:** antes de aplicar, o app grava o que está valendo, para o assistente inicial não contar como concluído.
- **Backup, exportar:** o arquivo leva as mesmas 41 configurações do app atual e serve nele. Diferenças: subcampo desconhecido dentro de um objeto não sai (no app atual, um `notify.token` sai), e uma configuração com valor inválido no disco fica de fora (o app atual a exporta, e depois recusa o próprio arquivo).

## Diferenças da etapa 3 para o app atual

- **Envio:** não segue redirecionamento. Um servidor de ntfy próprio que redirecione aparece como "recusou (301)".
- **Desistir de um envio** (10 s sem resposta, ou destino ou privacidade trocados) cancela o envio em andamento e derruba a conexão, como no app atual. Desligar os avisos de uma conta ou de um tipo é diferente, também como no app atual: só tira da fila os que ainda não começaram, e o que já está saindo termina. Trocar de destino ou privacidade só segue adiante quando nenhum passo do envio antigo pode mais começar. Se a thread dele já estava autorizada a chamar o Windows, o app espera essa chamada voltar (ela só inicia o passo, não espera a rede) e depois fecha a conexão. O fim do prazo de 10 s faz a mesma espera. Ela não tem limite próprio: se o Windows prendesse a chamada, os comandos do app ficariam parados até ela voltar, em vez de seguir com um envio antigo por começar. A exceção é o bloqueio por senha, que espera no máximo 2 s. Limite: o que já foi entregue ao Windows antes disso ainda pode sair até a conexão cair, e o que já saiu não volta. Se o serviço recebeu o resumo de estoque e a resposta se perdeu, ele pode chegar de novo 10 min depois.
- **Rede do computador:** quando ela volta e a página responde, o cartão de queda sai sozinho. No app atual, só recarregando. Se a página não tinha aberto, o cartão fica até ela abrir: a página de erro do navegador também responde.
- **Página travada:** o app pergunta a ela na hora, e a resposta cancela a recarga automática. Limite: nas páginas de login nada roda na página, então o app não sabe se ela destravou, e o cartão fica até outra página abrir ou alguém recarregar. Com a recuperação automática ligada, ela é recarregada depois de 15 s mesmo já tendo voltado.
- **Link que não abre** (arquivo trazido de outro Windows): a tela pede outro, em vez de dizer "Salvo". O valor do arquivo fica.
- **Link antigo em claro no arquivo:** passa a cifrado na próxima gravação. Se o Windows não cifrar, ele continua em claro, como no app atual, e o registro avisa sem mostrar o valor. Link novo que não cifra não é salvo.
- **Falha ao mostrar uma notificação** aparece para quem clicou em Testar e no registro, uma linha por motivo a cada hora.
- A tela ainda não mostra a lista de lives no ar (etapa 6), mas o aviso de que uma começou ou acabou já sai.

## Diferenças da etapa 4, opções do Windows, para o app atual

- **Perfis:** aplicam e desfazem o que age de verdade (modo leve, economia, impedir suspensão). A recarga por memória não entra no perfil nem nas prévias da tela, porque não existe neste app. Aplicar "Noite" liga o impedir suspensão na hora (com a mesma recusa do Windows das opções) e o modo econômico avisa que vale ao reabrir. O **nome** do perfil segue o critério da tela na sessão, mas no arquivo vale o algoritmo do app atual (o nome é recalculado com a memória na conta ao salvar, como em `main.js`); como aqui a memória está sempre desligada, Equilibrado, Economia e Noite não ficam com nome no arquivo (Máximo e Jogando ficam). Ao fechar e abrir, o nome pode virar outro com as opções como estavam.
- **Modo econômico:** o WebView2 só aceita os argumentos do navegador na abertura. A opção é gravada na hora, mas o efeito de frear as páginas ao minimizar ou esconder vale ao reabrir o programa; no app atual vale na hora.
- **Bandeja:** o menu do ícone tem **Abrir janela** e **Sair**. Linhas de conta, ULTRA, Passe e Copiar relatório de problema dependem das etapas seguintes.
- **Iniciar com o Windows:** grava `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, valor `PokeIdleMultiRust`, com `"exe" --iniciado-pelo-windows`. Só existe no app instalado (fora de desenvolvimento e da conferência automática); abrir escondido depende de "Fechar = esconder na bandeja".
- **Recarga por memória:** ainda não existe neste app (no atual existe e vem ligada). A opção aparece apagada, o pedido é recusado e nenhuma conta é recarregada por causa da memória. Ela abre sempre desligada: as versões anteriores deste app gravavam "ligada" sem ninguém escolher. Saiu depois de duas revisões porque decidia com leitura de uma conexão ou página que já não existia e anunciava sucesso sem prova. Para voltar, precisa de: (1) só decidir com `welcome` e consulta posteriores ao começo da conexão e do documento atuais, zerados em queda, reconexão, falha ou troca de documento, e na dúvida não recarregar; (2) acompanhar a navegação pedida até o fim no WebView2 (sucesso, falha, cancelamento e prazo), porque o Tauri só confirma que o pedido entrou na fila; (3) só dizer que voltou à caça com leitura nova depois da recarga; (4) dizer o consumo de antes, ou a diferença com uma medida de depois, e nunca "MB liberados" com o consumo inteiro; (5) prova no Windows.
- **Falhas do Windows:** se o Windows recusar impedir a suspensão, "Impedir que o PC suspenda" volta a desligada; se o ícone da bandeja não puder ser criado, "Fechar = esconder na bandeja" volta a desligada e o X fecha de verdade. Quem clicou recebe o motivo na tela, e a caixa volta ao valor real, porque a resposta só sai depois de o Windows responder. Se a falha é de uma opção já salva, na abertura do programa, o motivo fica só no registro. Recusar soltar a suspensão é outro caso: ver acima, nas diferenças da etapa 4. Depois de esconder a janela na bandeja, o app confere se ela saiu de vista; se não saiu, os jogos continuam aparecendo. O motivo fica no registro. Recriar a bandeja não acumula ações do menu: o app registra um único ouvinte.
- **Preferências ilegíveis:** com o arquivo quebrado ou ilegível, o app não mexe no início com o Windows, nem se a pessoa marcar a caixa, até ela decidir começar com os padrões; aí o registro é sincronizado com os padrões (desligado).
- **O que falta provar no Windows:** a conferência automática exercita ocultar jogos com o app travado (minimizar, e voltar da janela escondida pela segunda abertura) e a cópia do relatório. Bandeja, impedir suspensão, início com o Windows e modo econômico dependem do teste do Yuri. No núcleo, as cinco opções têm testes; nas telas reais (Chromium, no Linux), bandeja e impedir suspensão recebem clique com recusa e aceite do Windows simulados, economia e ocultar jogos ligam e desligam gravando o valor, e os perfis aplicam e desfazem com os efeitos; a caixa de início com o Windows fica desabilitada no exemplo (ele não tem o suporte do `.exe` instalado) e só sai do lugar pelo teste do núcleo.

## Diferenças da etapa 2 para o app atual

- **Relatório em dois monitores:** trocar entre normal e mini mantém a janela no monitor em que ela estava. No app atual, perto da borda, ela pode pular para o vizinho.
- **CPU que o Windows não informou** aparece como "—" ou "indisponível", e o total também. Zero é só zero medido.
- **Sonda sem o ouvinte do Rotom Sniper quando as extensões estão desligadas.** No uso normal as extensões não rodam nas contas, e a consulta da página usa `sonda_sem_extensoes.js`: não instala ouvinte de mensagens nem a fila `window.__pokeMultiRotom`, e devolve `purchases: []`. A sonda do app atual (`sonda.js`, com o ouvinte) só é usada quando `Mundo::extensoes_nas_contas` responde verdadeiro (testes e primeira fase da conferência). O texto original continua no repositório e há teste de que ele é igual ao do app atual.
- **Endereço do jogo sem consulta nem fragmento ao abrir.** `game_url_clean` tira `?…` e `#…` do endereço do jogo; `navegacao::inicio` usa essa forma ao abrir e recarregar contas (também no link aberto no navegador do computador), e o pedido `url` guarda o endereço já limpo. Um arquivo antigo com `?hunt=…` ou `#…` também abre limpo. `url_policy::game_url` e `game_start` continuam iguais aos do app atual (há teste de paridade).

## Diferenças da etapa 1 para o app atual

- Todas as permissões negadas, inclusive a de copiar texto do jogo, que o app atual libera. O WebView2 não separa esse pedido.
- Desligar uma conta fecha a página do jogo, mas deixa uma página vazia aberta. No Electron a página some.
- Opções que ainda não funcionam aparecem **desligadas**, mesmo que o arquivo diga "ligada". O valor do arquivo é preservado.
- As chaves de `preferences.json` são gravadas em ordem alfabética. O conteúdo é o mesmo.
