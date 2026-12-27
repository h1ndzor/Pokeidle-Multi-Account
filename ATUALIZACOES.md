# Atualizações do aplicativo

**Esta é uma beta e pode ter bugs.** As opções novas começam desligadas; o relatório flutuante começa fechado.

## 1.5.0-beta.1 — pré-lançamento

- **Atualize antes de usar:** desde 27/12/2026 os Termos do jogo (seção 5) proíbem qualquer automação de fora do jogo. As versões anteriores têm funções que agem sozinhas, algumas já ligadas de fábrica (a conferência da Torre pelo lembrete, a recarga por memória e as extensões). Não use as versões anteriores com contas reais.
- **O app só mostra e avisa:** não clica, não negocia, não manda comando ao jogo ou ao Mercado e não recarrega conta sozinho.
- **Retirado:** Auto-hunt v1 e v2; Passe pelo app (botão, atalho Ctrl+Alt+P e sozinho); Torre (conferir, entrar, trocar pokémon e escolher vantagem); botões das Diárias que agiam no jogo; ULTRA pelo app (botão, bandeja e Ctrl+Alt+U); extensões Rotom Sniper e /hunt; ações pelo celular; agenda semanal; recarga por memória e recuperação automática.
- **Opções antigas não voltam:** o que estava ligado é ignorado ao abrir e some do arquivo na gravação seguinte. O arquivo também passa a dizer às versões anteriores que está tudo desligado; mesmo assim, apague as cópias antigas do app. Backup antigo continua valendo, sem essas opções; um backup desta versão não é aceito pelas anteriores. Endereço do jogo salvo com `?hunt=` abre sem essa parte.
- **Contas que a agenda deixava fechadas passam a abrir com o app.** Para manter uma conta fechada, desligue-a em Ajustes → Contas.
- **Continua:** as contas lado a lado, os números, o relatório, o histórico, os avisos no Windows e no celular, os lembretes de voto, Passe e Torre, e as lives da Twitch e da Kick sem clique.
- **Torre nas Diárias:** o app marca "feita" só quando vê a conta na Torre; sem isso, mostra "não vista hoje".
- **Confira também o navegador:** o app não desinstala extensões nem scripts do Chrome, Edge ou Firefox. As cópias antigas das extensões na pasta de dados ficam paradas, sem uso.
- Não testado no Windows nem no jogo reais.

## 1.4.0-beta.1 — pré-lançamento

- **Sem cliques automáticos na Twitch e na Kick:** baú e Daily das Lives no app, baú da Twitch e Daily Reward do script da Kick não são mais clicados. As opções ficam indisponíveis na tela e uma opção salva como ligada vale como desligada. A leitura do saldo continua. O script da Kick sobe para 1.3.0; o app não pede mais o clique, então o script 1.2.0 instalado também para. Não confirmado no Firefox, na Twitch ou na Kick reais.
- **Preferências mais protegidas:** as preferências e a cópia de segurança são gravadas num arquivo temporário novo, restrito desde a criação, e trocadas de uma vez; um temporário antigo não é reaproveitado. O rascunho do link ou token dos avisos só é apagado ao bloquear o app — salvar ou remover a senha local não apaga mais esse campo. A restrição 0600 vale para POSIX (Linux/macOS); no Windows ela não tem o mesmo efeito, e as permissões efetivas do arquivo, do backup exportado, da cópia automática `preferences.antes-do-backup.json` feita ao importar e do temporário ainda precisam ser conferidas.
- **Fila de avisos revalidada:** antes de enviar, a fila confere de novo o tipo, a conta e o destino. Trocar canal, chat, link/token ou o modo privado descarta o que estava esperando para o destino antigo; desligar um tipo de aviso ou os avisos de uma conta tira da fila os avisos correspondentes que ainda estavam esperando; um pedido já despachado (em trânsito) não é recolhido. Falha da tela ao mostrar um aviso não interrompe os envios.
- **Resumo do estoque (a cada 6 h):** nova opção em Ajustes → Avisos no celular, desligada por padrão. O último envio só é anotado quando o serviço aceita o pedido (não é confirmação de recebimento no aparelho). A tentativa guardada limita a uma nova tentativa a cada 10 minutos, contados de quando ela é marcada, antes do envio (não do retorno do erro); um resultado tardio pode consumir parte ou todo esse intervalo. O intervalo de 6 h conta a partir do último aceite gravado. Se a gravação falhar, o controle fica só na memória e o resumo pode se repetir depois de reiniciar. **Poções e revives são lidos quando houver dados recentes; bolas ainda indisponíveis.** O resumo monta o texto só com os grupos disponíveis e omite os indisponíveis; se nenhum grupo estiver disponível, nada sai e as 6 h não são consumidas. A tela avisa quais grupos entram.
- **Ações pelo celular (beta, opcional):** em **Ajustes → Celular**, a chave **Permitir ações pelo celular** começa desligada. Quando ligada, com confirmação nativa aqui no PC, o celular pode pedir uma ação de uma lista fechada — pausar ou retomar a hunt automática e silenciar ou reativar os avisos de uma conta. Cada pedido vale uma vez, tem prazo de 30 segundos e fica no Registro de erros. As pausas e os silêncios são temporários: não mudam as preferências e não se desfazem ao desligar o acesso do celular nem ao parar o servidor; valem até retomar/reativar ou fechar o app. O aviso de shiny continua saindo. A PWA desta versão ainda não tem botões de ação; Windows, telefone e Tailscale reais não foram testados.

## 1.3.0-beta.1 — pré-lançamento

- **Acesso pelo celular (beta, só leitura):** instale o painel no celular para ver suas contas e trocar entre elas. Consulte equipe, local, XP/h, drops e avisos. O pareamento é por código, com aprovação no PC, e o acesso é privado pelo Tailscale. Começa desligado e exige senha no aplicativo. O estoque ainda não está disponível. O painel não controla o jogo.

## 1.2.0-beta.2 — pré-lançamento

- **Torre:** a escolha automática por andar pode agir em sessões longas (a validade do relógio agora renova sozinha); corrigido o cálculo da vida do time quando o jogo manda atualização parcial; o app registra o motivo quando desiste de escolher (Registro de erros e Relatório de problema).

## 1.2.0-beta.1 — pré-lançamento

- **Avisos:** opção para avisar quando o jogo confirma que uma live oficial terminou.
- **Estoque:** acompanhamento opcional de bolas, poções e revives. Fica como “ainda não disponível” até confirmarmos o formato real do jogo.
- **Lives no app:** o app lida melhor com travamentos e botões de recompensa não encontrados, mostra mensagens mais claras e mantém o foco do teclado na lista.
- **Auto hunt v2:** se o app ajustar os minutos informados, explica o valor aplicado só depois de salvar.
- **Registro de erros e Relatório de problema:** trazem mais detalhes; o relatório inclui uma amostra do formato do estoque, sem valores.
- **Kick:** a prioridade só vale com o interruptor ligado. Se você já tinha uma lista salva, ligue o interruptor para usá-la.
- **Documentação:** guia e checklist de testes no Windows atualizados.

## 1.1.0-beta.1 — pré-lançamento

- As novas opções começam desligadas.
- **Lives no app (experimental):** abra lives oficiais em janelas ocultas e sem som, com até 2 na Twitch e 4 na Kick. Dá para usar 160p, ligar a economia de dados, esconder o chat e ativar o vigia de memória.
- **Recompensas e login:** baú automático, saldo de pontos e Daily Reward da Kick são opcionais. Há um botão para sair da Twitch e da Kick no app. Ainda não sabemos se os pontos contam.
- **Auto hunt v2 (experimental):** por conta, mostra a melhor hunt e o evento de XP. Por padrão, só sugere; trocar sozinho exige confirmação. Ainda está em teste.
- **Modo estrito de sites:** opção para restringir os sites que as contas podem abrir.
- **Ocultar jogos ao minimizar:** opção experimental para esconder os jogos quando o app é minimizado.
- **Segurança:** Electron atualizado, downloads bloqueados nas contas, importação de extensões mais rígida e Registro de erros sem endereços.
- **Visual:** textos mais claros, contraste melhor e revisão da navegação pelo teclado.

## 1.0.0-beta.9 — pré-lançamento

- Os botões de copiar link ou código dentro do jogo agora funcionam só no site do PokeIdle. Nos outros sites, a cópia continua bloqueada.
- Se o login do Google der “Erro 400”, o app anota o problema no Registro de erros, sem guardar dados pessoais, para podermos investigar.
- Agora existe uma versão portátil do Windows para testes. Ela não se atualiza sozinha.
- Os testes automáticos agora rodam também no Windows a cada envio de código.

## 1.0.0-beta.8 — pré-lançamento

- Abra o Sniper da conta ativa pelo botão na barra de cima.
- Os números de XP/h e Gold/h estão maiores nas cápsulas.
- Se o Windows não conseguir cifrar o link ou o token dos avisos no celular, o app mostra um aviso e não salva o dado novo.
- A documentação do backup foi corrigida e explica qual preferência da Kick tem prioridade.
- Em Ajustes → Atualizações → Beta, o app passa a receber os patches beta publicados.

## 1.0.0-beta.7 — pré-lançamento

- Configure suas contas no assistente, escolha atalhos e proteja o acesso com senha.
- Agende pausas, acompanhe a Kick e o rastreador, personalize avisos e receba resumos no celular.
- Consulte a bandeja, o relatório mini e o histórico por conta. Exporte para CSV.
- Escolha o canal de atualização e copie um relatório de problema.
- O auto-hunt começa desligado e exige confirmação por conta a cada sessão.

## 1.0.0-beta.6 — pré-lançamento

- A barra e o monitor mostram a RAM privada residente no Windows. A recarga avalia a mesma medida por conta; uma leitura ausente não dispara a recarga.
- Em Ajustes → Desempenho, escolha um perfil e desfaça a mudança se precisar.
- Ajustes → Sobre mostra as novidades ao atualizar de uma versão já registrada.

## 1.0.0-beta.5 — pré-lançamento

- O topo e o Painel separam XP/h e Gold/h. Uma taxa ausente aparece como —; uma taxa medida em zero continua 0.
- Uma conta que demora a responder não bloqueia as próximas consultas das demais. O Registro de erros identifica o estado da consulta por número de conta.
- Inclui as opções de Torre, Backup e Registro de erros integradas nesta beta. A Torre não é ativada pela atualização.
- Para testar sobre a beta 4, gere o instalador completo seguindo o [guia de release](docs/GUIA-RELEASE.md).

## 1.0.0-beta.4 — pré-lançamento

O que mudou desde a beta 3:
- **Atividade:** página redesenhada para acompanhar os avisos.
- **Objetivos:** página redesenhada para acompanhar as tarefas.
- **Ajustes:** agora têm busca e uma seção **Aparência**.
- **Aparência:** escolha entre Gelo, Brasa e Névoa.
- **Aparência:** ajuste a densidade e o tamanho do texto ou reduza o movimento.
- **Ctrl+K:** abre a paleta de comandos.
- **Farming e Automação:** opções organizadas em cartões.

- **Navegação:** trilho recolhível com atalhos agrupados por conta e páginas Painel, Contas, Objetivos, Atividade, Farming, Automação e Ajustes.
- **Contas:** barra única com cápsulas numeradas, Grid/Colunas/Foco e engrenagem por conta. A coluna da direita do Foco recolhe pela seta ou com **Ctrl+Alt+J**. No Grid e em Colunas, o cartão de problema ajuda a tentar recuperar o jogo.
- **Painel:** destaca problemas primeiro, mostra o próximo objetivo, CPU e RAM e os cinco avisos recentes. Dá para ampliar, silenciar ou recarregar uma conta direto da lista.
- **Visual:** paletas Gelo, Brasa e Névoa em **Ajustes → Aparência**. Relatório flutuante e bandeja continuam disponíveis.
- **Instalação manual:** o instalador online continua buscando a estável. Para testar esta beta, use o instalador completo (`PokeIdle Multi Setup 1.0.0-beta.4.exe`) e siga o [guia de release](docs/GUIA-RELEASE.md). No GitHub, publique somente como **pré-lançamento**.

## 1.0.0-beta.2

- **Janela:** o trilho lateral dá acesso aos painéis e pode ser recolhido. A barra de status mostra CPU, memória, contas abertas e versão, e abre ou fecha o relatório flutuante.
- **Início:** veja o pulso das contas, o monitor de CPU e memória e os cinco avisos mais recentes. Clique no nome de uma conta para ampliá-la.
- **Configurações:** o menu foi reorganizado em cinco grupos. A seção **Sobre** mostra as versões do app e dos componentes; ações que apagam dados pedem confirmação no próprio botão.
- **Iniciar com o Windows:** desligado por padrão. Se a bandeja estiver ativada, o app inicia escondido.
- **Twitch experimental:** desligada por padrão; sem o baú automático, a vigia só lê os sinais do canal.
- **Baú de pontos:** opção separada, desligada por padrão, para clicar no bônus da live. Não resgata bônus do PokeIdle.
- **Objetivos:** acompanhe tarefas diárias e semanais. A semana vira de sábado para domingo, à meia-noite no horário de Brasília.
- **Da beta.1:** continuam o tema Pulso, modo leve por conta, Grid/Colunas/Foco, relatório flutuante, bandeja, atividade, lembretes e recarga agendada.

## 1.0.0-beta.1

- A Twitch é experimental e começa desligada.

**Esta é uma beta e pode ter bugs.** As novas opções de uso (modo leve, manter o jogo aberto por conta, esconder na bandeja e recarga agendada) começam desligadas. O relatório flutuante começa fechado.

- **Visual:** tema Pulso, fontes e ícones livres, barra de cima renovada e painel de Configurações mais fácil de navegar.
- **Modo leve:** as contas fora de foco podem virar cartões com números mais legíveis. Em **Por conta**, escolha quais continuam mostrando o jogo.
- **Janelas:** use **Grid**, **Colunas** ou **Foco**. Abra o relatório flutuante para acompanhar as contas por cima de outras janelas. A opção de esconder o app na bandeja ao fechar começa desligada.
- **Iniciar com o Windows:** opção desligada por padrão; com a bandeja ligada, o app começa escondido.
- **Painéis:** veja os avisos recentes em **Atividade** e acompanhe tarefas diárias e semanais em **Objetivos**. A virada semanal acontece no domingo às 00:00 (Brasília).
- **Avisos:** receba um lembrete quando faltar uma hora para vencer um objetivo próprio pendente. Em **Alertas**, use **Testar notificação** para conferir os avisos do Windows.
- **Recarga:** a recarga automática por memória ou por horário nunca recarrega a conta ampliada. Os intervalos agendados vão de 30 minutos a 24 horas.

## Para quem usa

O aplicativo instalado procura versões novas ao iniciar e a cada 6 horas (ou em **Configurações → Atualizações → Verificar**) e baixa em segundo plano. Pronta, a versão nova instala em silêncio quando o app é fechado; **⬆ Atualizar** na barra de cima reinicia na hora: fecha, instala sem assistente e reabre o app sozinho, como estava. Com conta na arena do Boss, na Torre, no Místico ou no Safari, o app pergunta antes e pode esperar.

A instalação fecha as quatro sessões por alguns segundos. Cookies pendentes são gravados antes; a pasta `%APPDATA%\PokeIdleMulti` e os nomes das partitions permanecem os mesmos. O site ainda pode expirar um login. Versões até a 0.4.0 instalam com o assistente uma última vez (quem instala é o código da versão antiga).

Ao executar com `npm.cmd start`, a atualização fica desativada: o código de desenvolvimento é atualizado pelo desenvolvedor. Para começar a receber atualizações, é necessário instalar uma primeira versão com o canal configurado.

## Configurar o canal de distribuição estável

Para gerar ou distribuir a beta para instalação manual, siga o [guia de release](docs/GUIA-RELEASE.md).

1. Crie ou escolha um repositório **público** no GitHub.
2. Preencha `release-config.json` com `owner` (usuário/organização) e `repo` (nome do repositório). Não coloque URL completa nem credenciais. Enquanto os dois estiverem vazios, o app informa que o canal ainda não está configurado.
3. Rode `npm.cmd ci` e `npm.cmd run dist` no Windows. O comando gera os arquivos localmente; não publica nada.
4. Publique na mesma GitHub Release o instalador `.exe`, seu `.exe.blockmap` e `latest.yml`, gerados juntos em `dist`. Use uma release pública normal, não draft ou prerelease. O manifesto e o instalador precisam pertencer à mesma compilação.
5. Instale essa primeira versão manualmente. Em versões futuras, aumente `version` no `package.json` (por exemplo, `npm.cmd version patch --no-git-tag-version`), compile novamente e publique os três arquivos na nova release.

`electron-builder.config.cjs` gera a configuração interna `app-update.yml` automaticamente. Não é necessário um servidor próprio nem um token GitHub dentro do aplicativo. Não altere o appId, a pasta de dados ou as partitions entre versões.

## Como o código funciona

`src/app-updates.js` controla os estados: verificando, disponível, baixando, pronta e erro. A biblioteca `electron-updater` consulta o canal e verifica o download contra os metadados da release. O processo principal aceita comandos de atualização somente da interface local; as páginas do jogo não recebem essa ponte. A escolha do repositório fica na compilação e não pode ser alterada pelas páginas remotas.

Os testes usam um atualizador simulado para verificar transições, erros, duplicação de comandos e a instalação somente após o download e a gravação de cookies. Execute `npm.cmd test`.

`src/release-notes.js` lê este arquivo: a seção cujo título começa com a versão do app (`## 1.0.0-beta.4`, por exemplo) é o que aparece uma vez em **Ajustes → Sobre** depois de cada atualização, até a pessoa dispensar. Por isso, cada versão publicada precisa da sua seção aqui, com o título `## <versão>` (a primeira palavra é a versão) e as linhas em texto ou em lista; o `npm.cmd test` confere que a versão do `package.json` tem a sua seção. Só a versão que a pessoa já viu fica nas preferências: o texto deste arquivo não é gravado.

## Antes da distribuição pública

O projeto atual não tem certificado de assinatura Windows configurado. Os hashes de download não substituem a assinatura do editor. Configure e teste a assinatura de código antes de distribuição pública; mantenha a validação de assinatura do atualizador habilitada. A configuração atual usa `signAndEditExecutable: true` e `signExecutable: false`; revise o empacotamento ao configurar o certificado.

O teste completo exige duas versões publicadas e uma instalação Windows: instalar a primeira, baixar a segunda pelo app, reiniciar e confirmar a versão, as configurações e os logins. Sem um repositório configurado, essa validação real permanece pendente.

Documentação da linha utilizada: https://www.electron.build/v26/docs/features/auto-update/
