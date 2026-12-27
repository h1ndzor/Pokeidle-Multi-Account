# PokeIdle Multi

Aplicativo para Windows que reúne **três ou quatro contas independentes do [PokeIdle](https://pokeidle.io)** na mesma janela, com login, zoom e áudio separados.

## O app não joga por você

Desde 27/12/2026, os Termos do jogo (seção 5) proíbem **qualquer automação de fora do jogo**, no jogo e no Mercado: extensão, script, macro, auto-clicker, bot ou inteligência artificial. Por isso, a partir da versão 1.5.0-beta.1 o app **só mostra e avisa**: não clica, não escolhe, não compra, não troca de hunt, não manda comando ao jogo e não recarrega conta sozinho. Continua valendo a automação de dentro do próprio jogo, que você liga lá.

**Saiu do app:** Auto-hunt (v1 e v2), Passe pelo app (botão, atalho e sozinho), Torre (conferir, entrar, trocar pokémon e escolher vantagem), botão e atalho ULTRA, extensões Rotom Sniper e /hunt, ações pelo celular, agenda semanal das contas, recarga por memória e recuperação automática. Opção antiga salva ou backup antigo não religa nada.

**Não abra mais as versões anteriores.** Elas usam a mesma pasta de dados. Na primeira abertura, esta versão grava as opções antigas como desligadas, para uma cópia velha aberta por engano não agir sozinha; ainda assim, apague o `.zip` e a pasta da versão portátil antiga.

**O que isto não garante:** o app lê os números que o jogo já manda para a página. A leitura não envia nada, mas quem decide o que é permitido é a equipe do jogo; na dúvida, pergunte ao suporte. Se você instalou o Rotom Sniper, a /hunt ou outro script no Chrome, Edge ou Firefox, eles continuam lá: desative no navegador também.

## Trilho lateral e barra de status

O app abre em **Contas**. No trilho, os atalhos das contas ficam agrupados abaixo de **Contas**: clique no nome de uma para ampliá-la. **Recolher trilho** deixa só os ícones; **Expandir trilho** traz os nomes de volta. Abaixo de 1100 px o trilho recolhe automaticamente.

- **Painel:** contas com problema primeiro, pulso das contas, próximo objetivo, CPU e RAM, e cinco avisos recentes. Passe o mouse ou use Tab para chegar a **Ampliar**, **Recarregar** e **Silenciar**.
- **Contas:** volta aos jogos. É a única página que mostra as telas do jogo.
- **Objetivos** e **Atividade:** tarefas diárias e semanais, e histórico de avisos da sessão, respectivamente.
- **Farming:** Twitch (experimental), Lives no app (experimental), Kick e Lives e links. Lives no app começa desligado.
- **Diárias:** voto, Passe e Torre de cada conta, só para ver.
- **Ajustes:** opções das contas, alertas, Desempenho, Atualizações, Sobre, Registro de erros e Backup. Troque a paleta em **Ajustes → Aparência**: **Gelo**, **Brasa** ou **Névoa**. A seção **Sobre** mostra as versões do app e dos componentes e, depois de cada atualização, as **novidades da versão**; a **Registro de erros** guarda o que aconteceu com o app e com as contas; a **Backup** salva as configurações do app num arquivo e devolve elas dele. Use **Esc** para voltar aos jogos.

A barra inferior mostra CPU, RAM do app, contas abertas e versão. Abra ou feche o **Relatório flutuante** pelo trilho ou pela barra inferior. Para deixar o app rodando ao fechar a janela, ligue **Fechar = esconder na bandeja** em **Ajustes → Desempenho**. No ícone perto do relógio, **Abrir** traz a janela de volta e **Sair** encerra o app.

## Instalar

**Testar esta beta (1.5.0-beta.1):** use o instalador completo `PokeIdle Multi Setup 1.5.0-beta.1.exe`. O [guia de release](docs/GUIA-RELEASE.md) explica como gerá-lo e conferir as quatro contas; o [checklist no Windows](docs/CHECKLIST-WINDOWS-1-5.md) confere que nada age no jogo. O topo e o Painel mostram XP/h e Gold/h; “—” significa que a taxa ainda não foi medida.

Baixe o [instalador online](https://github.com/h1ndzor/Pokeidle-Multi-Account/releases/latest/download/PokeIdle-Multi-Install.exe), execute e clique em **Baixar e instalar**. Ele busca a última versão estável. Depois abra o app e faça login em cada conta que deseja usar.

Disponível para Windows x64. Não precisa de Node.js para usar. O instalador ainda não possui assinatura digital.

**Instale em uma pasta só do app.** Na instalação, use uma pasta vazia e exclusiva (a sugerida pelo instalador serve), não uma pasta de documentos nem uma com outros programas. **Backups e arquivos pessoais ficam fora dessa pasta**: guarde em Documentos ou em outro lugar próprio. O desinstalador e a troca de versão podem apagar tudo o que estiver junto do app na mesma pasta; os dados e logins das contas ficam em `%APPDATA%\PokeIdleMulti`, fora da pasta do app, e não são afetados.

O **instalador online** `PokeIdle-Multi-Install.exe` está disponível nas releases. Ao clicar em **Baixar e instalar**, ele busca a última versão estável no GitHub, mostra o progresso, verifica a integridade do download e abre a instalação normal. Você pode cancelar o download. Requer internet e .NET Framework 4.5 ou superior (incluído nas versões modernas do Windows). O arquivo inicial é pequeno, mas baixa o instalador completo; o tamanho do app instalado não muda.

Para instalar a beta manualmente, siga o [guia de release](docs/GUIA-RELEASE.md). Ela é um pré-lançamento, não a versão oferecida pelo instalador online. Para atualizar de uma beta anterior, como a 1.0.0-beta.9, use **Ajustes → Atualizações** e clique em **Atualizar**.

## Como usar

**Contas** tem uma barra única: cápsulas numeradas, seletor **Grid / Colunas / Foco** e o botão Diárias.

- **Grid, Colunas e Foco:** **Grid** mostra todas as contas, **Colunas** põe as contas lado a lado e **Foco** amplia uma conta. Clique na cápsula numerada para ampliar ou voltar à grade. No Foco, a coluna da direita mostra as outras contas: recolha ou reabra pela seta lateral ou com **Ctrl+Alt+J**. A escolha fica salva.
- **Engrenagem da conta:** renomeie, mude a posição, ajuste zoom e som, escolha o navegador dos links e recarregue. O zoom da grade é separado do ampliado; clique no percentual para voltar a 100%. **Shift+clique em Recarregar** ignora o cache. Dentro do jogo, use **F5** ou **Ctrl+F5** para recarregar normalmente ou sem cache.
- **Cartão de problema:** no Grid e em Colunas, uma falha confirmada da página ou da conexão pode trocar o jogo por um cartão com **Recarregar** e **Abrir no navegador**. O navegador externo não recebe a sessão do app. Ao recuperar, o jogo volta ao quadrante.
- **Esconder a barra:** clique em **⌃** no canto superior direito. O botão flutuante **☰** mostra a barra novamente. No Foco com a barra escondida, o atalho no canto superior esquerdo volta à grade.
- **Links e lives:** em **Farming → Lives e links**, escolha o navegador de cada conta: padrão do Windows, Chrome, Edge, Firefox ou **No aplicativo**. Isso vale para links de nova aba/janela e links diretos da Twitch. O navegador externo usa seus próprios logins; **No aplicativo** substitui a página daquela conta pelo link. Link cujo destino é o jogo — por `http`, sem esquema, com `www`, porta, ponto final, maiúsculas, usuário ou codificação — abre sempre `https://pokeidle.io` limpo, sem consulta nem fragmento, em qualquer navegador e no F5; na dúvida, não abre.
- **Votação nas contas 2, 3 e 4:** o botão VOTE do jogo (IdleHub, `idlehub.io/votar/…`, e o antigo TopIdle) abre em um popup com a sessão da conta correspondente, preservando o nick enviado pelo jogo. O jogo permanece aberto. Faça login e vote manualmente; o popup fecha se o site solicitar, ou pelo **X**. O login Google pode bloquear navegadores embutidos; o login real com Google/Discord ainda precisa ser validado.
- **Lives da conta principal (Conta 1):** escolha **Padrão do Windows** ou um navegador instalado em **Farming → Lives e links** para essa conta. Os links da Twitch abrem nesse navegador.
- **Endereço do jogo:** em **Ajustes → Contas → Endereço do jogo**, edite o endereço e clique em **Abrir nas contas ativas** para navegar todas elas para a página escolhida. Se o destino é o jogo — por `http`, sem esquema, com `www`, porta, ponto final, maiúsculas, usuário na URL ou codificação, e com qualquer consulta ou fragmento (`?hunt=`, `?buy=`, `#…`) — o app abre sempre `https://pokeidle.io` limpo; na dúvida, não abre. Fora do jogo, o endereço digitado precisa ser `https` (e no modo estrito só o site do jogo).

Os logins são mantidos entre aberturas, enquanto forem válidos no site. Dados e preferências ficam em `%APPDATA%\PokeIdleMulti`; preserve essa pasta para manter as contas. Para continuar jogando, deixe o app aberto e o computador sem suspensão.

## Resumo, alertas e lembretes

O app acompanha o jogo de cada conta **só lendo**: as mensagens que o servidor manda para a página (pelo protocolo de depuração do Chromium, o mesmo das ferramentas de desenvolvedor) e, a cada 20 segundos, a sessão de caça que o próprio jogo guarda, a janela de "Conta aberta em outro lugar", a tela de login e o selo de voto. Nada é enviado ao jogo. O app não lê a chave de login da conta.

- **Atividade:** reúne os avisos recentes das contas e da Kick, por dia e com filtros. O histórico zera ao fechar o app. Aviso que o **Não incomodar** segurou aparece com a marca **🔕 silenciado**.
- **Objetivos:** acompanhe as tarefas diárias e semanais, o progresso e a hora do próximo reinício. Além das tarefas automáticas vindas das contas, você pode adicionar objetivos próprios.
- **Relatório flutuante:** abra ou feche pelo trilho, pela barra inferior ou pelo menu da bandeja. A janela fica sempre por cima e mostra pulso, XP/h, Gold/h, shinies, drops e memória de cada conta ligada, além da RAM total do app. Clique numa linha (ou use Tab e Enter) para ampliar a conta. O app guarda o tamanho e a posição, mas inicia com o relatório fechado.
- **Painel:** a faixa no topo avisa se alguma conta precisa de atenção. As contas com problema aparecem primeiro; use **Ampliar** para abrir uma conta e passe o mouse sobre XP/h ou Gold/h para ver o valor completo. Confira as capturas, a sessão e o consumo de memória. O monitor mostra CPU e RAM nas últimas 40 medidas e a divisão da RAM entre contas. Em Atividade recente, **Ver tudo** abre o histórico completo.
- **Conta caída ou parada:** "Conta aberta em outro lugar", aviso de conta do jogo (como muitas contas no mesmo IP), tela de login, sem conexão com o servidor há mais de 1 minuto, servidor sem responder há 2 minutos, conta parada no Centro Pokémon há mais de 3 minutos (sem poção ou revive) ou **sem abater nada na hunt há mais de 8 minutos** (equipe sem força, sem poção). A conta fica destacada e o Windows avisa uma vez por ocorrência. Login e conexão precisam aparecer em duas consultas seguidas, para uma recarga normal não virar alarme.
- **Notificações:** shiny e lendário capturados, P5, drops raros (Boss Token, fragmentos de Chave, Shiny Stone, Bicicleta e Mega Stone, peças de TM, tickets, ovo shiny, osso), casa ou bicicleta rara no drop. Avisos da mesma conta em sequência viram uma notificação só. Clique na notificação para abrir a conta.
- **Ritmo caiu:** se a conta continua caçando, mas abateu nos últimos 15 minutos menos de 40% do que abatia na hora anterior, chega um aviso (no máximo um por hora por conta). Precisa de 75 minutos na mesma hunt para comparar.
- **Lembretes:** às 18h (Brasília) a Torre Eterna renova e o prêmio do Boss troca; voto disponível no IdleHub quando o selo aparece no jogo e 24 horas depois de cada voto registrado.
- **🎥 Lives oficiais:** o botão aparece na barra de cima quando o jogo informa live oficial no ar (Twitch ou Kick) e abre **Farming → Lives e links**. Cada live tem um botão por conta, que abre no navegador escolhido para aquela conta em "Navegador de cada conta" (com "No aplicativo", no navegador padrão), para os pontos e bônus caírem na conta certa. Aviso de live nova começa desligado.

Em **Ajustes → Alertas**, marque o que deve gerar notificação. **Notificações do Windows** desligada silencia tudo; o resumo e os últimos avisos continuam no painel.

### 📱 Avisos no celular

**Objetivos vencendo:** na última hora antes da meia-noite de Brasília, o app avisa se houver objetivos próprios diários pendentes. A semana vira no domingo às 00:00 (Brasília, UTC−3 fixo), na passagem de sábado para domingo. Se houver objetivos semanais pendentes, o aviso começa no sábado às 23:00.

**Testar notificação** mostra um aviso de exemplo no Windows, mesmo com os alertas do app desligados.

Em **Ajustes → Alertas → Avisos no celular**, escolha para onde mandar os mesmos avisos dos últimos avisos e marque os tipos (começa com quedas, ritmo, shiny, P5, drops, lembretes e objetivos vencendo). Funciona mesmo com as notificações do Windows desligadas. **Testar** manda uma mensagem de teste e mostra se chegou.

- **Discord:** no canal, Editar canal → Integrações → Webhooks → Novo webhook → Copiar URL do webhook, e cole no app.
- **Telegram:** fale com @BotFather, mande `/newbot` e cole o token no app. Mande um "oi" para o seu bot e clique em **Descobrir meu chat**: o app acha o Id do chat nas mensagens que o bot recebeu, salva e manda um teste.
- **ntfy:** instale o app ntfy no celular, assine um tópico com nome difícil de adivinhar (quem souber o nome lê os avisos) e cole `https://ntfy.sh/seu-topico`.

O app só salva um novo link ou token se o Windows conseguir cifrá-lo. Se a criptografia estiver indisponível ou falhar, **Ajustes** mostra um aviso e o novo valor não é salvo. O app não volta a mostrar o segredo salvo. Um envio por vez, com intervalo de 1,5 s.

Versões anteriores podiam guardar o link ou token em texto claro. O app continua lendo esses valores sem apagá-los nem convertê-los automaticamente. Para guardar o segredo cifrado, cole-o de novo e clique em **Salvar** quando a criptografia estiver disponível. Não compartilhe os arquivos de preferências nem suas cópias.

### 🔕 Não incomodar e modo privacidade

Em **Ajustes → Alertas → Não incomodar**, ligue a opção e escolha a janela (**Início** e **Fim**) pelo relógio do próprio computador. A janela pode atravessar a meia-noite (o padrão é 23:00 às 07:00), começa no horário de início e termina no de fim: das 23:00 às 07:00, silencia de 23:00 a 06:59. Dentro dela, os avisos do Windows e do celular ficam silenciados: conta caída ou parada, ritmo, P5, drops, lembretes, Torre, Passe, objetivos, lives e Kick. **Shiny e lendário sempre avisam.** Início e fim iguais não formam janela, e o app não deixa salvar. Começa desligada.

Nada se perde: o aviso silenciado continua na **Atividade**, com a marca **🔕 silenciado**, e o alerta de página parada (sem responder, interrompida, sem rede ou com erro de carregamento) também fica lá quando é segurado. A marca só aparece no que avisaria em algum canal: um tipo que você desligou no Windows e no celular, ou uma conta com os dois avisos desligados em **Por conta**, não recebe a marca. A linha abaixo dos horários diz se a janela está valendo naquele momento.

Em **Ajustes → Alertas → Modo privacidade**, os avisos que saem do app (Windows e celular) dizem só **“Aviso de uma conta”**, sem número, nome da conta ou espécie: serve para quando outra gente vê a tela do celular ou do computador. Dentro do app a Atividade continua com todos os detalhes, e clicar na notificação do Windows ainda abre a conta. Também começa desligado e vale junto com o Não incomodar (o shiny passa na janela, mas sem a espécie).

**Testar notificação** e **Testar** não são afetados: são pedidos seus, para conferir se o canal funciona, e servem mesmo dentro da janela. O aviso de **atualização baixada** respeita o Não incomodar; ele continua em **Atualizações** e instala ao fechar. As duas opções vão no backup das configurações (só horários e marcas de ligado, sem segredo).

## ✅ Diárias

**✅ Diárias** na barra de cima mostra quantas diárias faltam e abre a lista de cada conta: **voto** (a cada 24 h), **Passe** (vira à meia-noite) e **Torre** (renova às 18h). O app só mostra; quem faz é você, no jogo. O único botão é **Abrir**, no voto: ele amplia a conta para você votar.

- **Passe:** o app lê o selo que o próprio jogo põe no botão do Passe. Às **21h**, se alguma conta ainda não pegou o prêmio do dia, chega um lembrete (faltar um dia volta a trilha ao Dia 1).
- **Torre:** o app marca **feita** só quando vê a conta dentro da Torre com conexão viva e leitura atual, do dia da Torre corrente. Sem frame novo, depois de uma reconexão sem confirmação ou na virada das 18h com a leitura antiga, fica **não vista hoje** e o lembrete sai. Se você fez a Torre com o app fechado, ele não tem como saber e mostra **não vista hoje**: conferir exigiria abrir a janela da Torre por você, e isso saiu do app.
- **Lembretes por conta:** em **Ajustes → 🧩 Por conta**, ligue ou desligue o lembrete do Passe e o da Torre e escolha o horário da Torre (padrão **16h**). Eles seguem a opção **Lembretes** dos alertas.

## 📺 Vigia da Kick

Para a conta que usa os bônus da Kick (os pontos do canal das lives oficiais viram horas de bônus no jogo). O jogo só sabe dos resgates; quem sabe se a live está tocando e se os pontos sobem é a aba da Kick. Por isso, um script no Firefox conta isso para o app.

**Instalar (uma vez):** em **Farming → 📺 Kick**, ligue o vigia e siga os 3 passos: instalar a extensão **Violentmonkey** no Firefox, clicar em **Instalar o script** (o Firefox abre o script e o Violentmonkey pede para confirmar) e abrir uma live oficial logado na Kick com a conta vinculada ao treinador.

- **Duas abas:** a Kick dá pontos em até 2 lives ao mesmo tempo. Cada aba aberta é vigiada separada (Aba 1, Aba 2); com 3 ou mais abas em lives oficiais, o app avisa do limite.
- **Agora:** abas conectadas e, em cada uma, canal (e se é live oficial), live no ar, player tocando, saldo de pontos (pontos por hora e último ponto); quem está logado na Kick (e se é a conta vinculada ao treinador), bônus da Kick valendo e lives oficiais no ar.
- **Avisos** (Windows e celular, tipo "Vigia da Kick"): aba sem notícia há 3 min com live oficial no ar (aba fechada, descarregada ou Firefox fechado), player parado há 2 min, pontos sem subir há 12 min com a live tocando (a Kick dá 10 a cada 5 min), Kick deslogada ou logada com outra conta.
- **Trocar de live sozinho:** quando a live acaba (ou a Kick leva a aba para outro canal depois que a live oficial saiu do ar), por padrão a aba vai para a live oficial mais vista que estiver no ar e não estiver aberta na outra aba. Se as duas abas estiverem na mesma live, a mais nova muda de live.
- **Priorizar meus canais** (desligado por padrão): em **Farming → Kick**, com o vigia e a troca automática ligados, preencha **Ordem de prioridade** e ative a opção. Use até 10 nomes diferentes, separados por vírgula, com 2 a 25 letras minúsculas de a a z, números, `_` ou `-`, sem URLs. Exemplo: `canal_um, canal-dois`. Na próxima troca, o vigia tenta o primeiro canal oficial da lista no ar que não esteja nesta ou em outra aba. Se nenhum estiver disponível, vale a regra da maior audiência. A lista é manual: o app não consulta os canais seguidos nem interrompe uma live só porque um favorito entrou no ar.
- **Script desatualizado:** o app avisa e basta clicar de novo em **Instalar o script**. Da versão 1.1.0 em diante, o Violentmonkey também procura atualização sozinho.
- **Player travado:** o script tenta dar play de novo; com **Recarregar a aba** ligado, recarrega depois de 3 min parado. Aba em segundo plano não é recarregada: o Firefox não dá play numa aba que ainda não foi aberta desde que carregou, então a recarga só repetia o problema. Para as duas abas tocarem sem precisar abrir cada uma, mude no Firefox `about:config` → `media.block-autoplay-until-in-foreground` para `false`.
- **Pontos parados:** o aviso só conta a partir de quando a aba chegou no canal. Uma aba que volta para um canal visitado horas antes começa a conta do zero.
- **Daily Reward (retirado):** o app não clica mais no Daily Reward da Kick; **Pegar o Daily Reward sozinho** aparece indisponível e uma opção antiga salva como ligada vale como desligada. O script 1.3.0 não tem código de clique e só lê o estado da live e o saldo de pontos. Se o script 1.2.0 ainda estiver instalado, o app responde sem pedir o clique, então ele para de clicar; para atualizar para a 1.3.0, use de novo **Instalar o script** (o Violentmonkey também procura atualização sozinho). Não testamos o script novo no Firefox nem na Kick reais.
- O script só roda na kick.com e só fala com este PC (`127.0.0.1:38617`, com uma chave). O saldo de pontos vem do que a própria página da Kick recebe ou do número embaixo do chat.

## Monitor em retrato

O modo **Grid** usa três colunas com 3 contas e uma grade 2×2 com 4 contas. O modo **Colunas** mostra todas lado a lado; **Foco** amplia uma só. Quando falta espaço ao lado do trilho, a barra de Contas fica em duas linhas. Em páginas estreitas, as abas ficam no topo e o conteúdo tem rolagem vertical. A janela pode ser reduzida até 620×480 pixels lógicos (a escala do Windows altera a equivalência em pixels físicos).

O zoom de cada conta é preservado. Para ganhar mais área, esconda a barra ou amplie uma conta. A interface interna do PokeIdle continua dependendo da adaptação do próprio site; se necessário, ajuste o zoom do grid independentemente do ampliado.

## Contas, atalhos e alertas

Em **Ajustes → Contas → Quantidade de contas**, escolha **3 contas** ou **4 contas**. A escolha é salva. No modo de 3, a quarta página e seus popups são encerrados (a caça dessa conta para), seu controle fica oculto e as três telas ocupam toda a área do jogo em colunas verticais lado a lado. O login e as preferências são preservados. Voltar a 4 carrega a quarta conta novamente; as três primeiras não são recarregadas e mantêm suas escolhas individuais de ativação.

Em **Ajustes → Contas → Nome e cor** (ou em **🧩 Por conta**), escolha um nome (até 24 caracteres) e uma cor para cada conta e clique em **Salvar**. Isso muda a identificação visual, sem trocar os cookies ou o login.

### 🧩 Por conta

**Ajustes → 🧩 Por conta** junta todas as opções de uma conta num lugar só. Escolha a conta nos botões de cima:

- **Nome, cor e lugar na grade:** o lugar muda a posição da conta na grade e na barra (troca com a conta que estava lá). Login, cookies e opções continuam com a conta.
- **Conta ligada** e **som**.
- **Torre:** lembrete (liga/desliga e horário).
- **Passe:** lembrete das 21h.
- **Avisos desta conta:** no Windows e no celular. O que avisa (shiny, drops…) e o canal do celular continuam em **Ajustes → Alertas**, para todas.
- **Navegador dos links** da conta.

- **Ctrl+Alt+1 a 4:** ampliar a conta que está nesse lugar da grade, se estiver ativa.
- **Ctrl+Alt+5:** voltar ao grid.
- Os atalhos funcionam com o app em foco, inclusive dentro da página do jogo e com a barra escondida.

Em **Ajustes → Alertas**, ative ou desative as notificações do Windows. Elas começam ativadas. Clique na notificação para abrir a conta afetada. A exibição depende das configurações de notificações do Windows.

O monitor detecta falhas de carregamento, respostas HTTP de erro, página sem responder, processo interrompido e rede indisponível informada pelo Windows (consulta local a cada 15 segundos). A conta fica destacada e o painel mostra o motivo. **Página carregada não significa caça ativa**: desconexões internas do jogo, login expirado, verificações humanas e caça parada sem erro do navegador ainda precisam de conferência manual. O **Registro de erros** anota essas falhas detectadas e a hora em que a conta voltou; o que o app não detecta também não aparece lá.

Quando uma página falha, o app avisa uma vez por ocorrência e espera você: use **Recarregar** na conta, no cartão de problema ou **F5**. Ele nunca recarrega uma conta sozinho.

## Desempenho

Em **Ajustes → Desempenho**:

- **Modo econômico (experimental):** permite ao Electron reduzir animações e temporizadores nas páginas ocultas e ao minimizar. Começa desligado. Pode afetar caça, conexões e bônus; confira no jogo real antes de usar continuamente. No grid, as quatro páginas visíveis continuam trabalhando.
- **Ocultar jogos ao minimizar ou esconder a janela (experimental):** começa desligado; oculta as telas das contas enquanto a janela está minimizada ou na bandeja, o que pode reduzir o uso de recursos.
- **Modo leve (experimental):** começa desligado. Por padrão, no grid, só a conta em foco mostra o jogo; as outras viram cartões com lugar, XP/h, Gold/h, abates, capturas, shinies, drops, voto, aviso de problema e memória. Em **Por conta**, marque **Manter o jogo aberto no modo leve** para aquela conta não virar cartão mesmo fora de foco. A caça continua nas contas escondidas, porque a página segue rodando. Clicar no cartão troca a conta em foco, que é a última conta usada. Isso economiza desenho/GPU, mas a memória das páginas continua sendo usada. Ao abrir outra página, os jogos saem da tela sem encerrar as contas.
- **Contas ligadas** (agora em **Ajustes → Contas**): desmarque as contas que não precisa usar. Isso encerra as páginas e seus popups, liberando recursos; a caça dessas contas para. Cookies e preferências são mantidos. Reativar carrega o jogo novamente. A escolha permanece após reiniciar.
- **Memória das contas:** a página do jogo acumula memória com as horas. O app mostra quanto cada conta usa, mas não recarrega nenhuma: se uma ficar pesada, recarregue você quando for seguro.
- **Fechar = esconder na bandeja:** desligada por padrão. Quando ligada, fechar a janela mantém as contas caçando. No ícone perto do relógio do Windows, use **Abrir** para voltar ou **Sair** para encerrar.
- **Iniciar com o Windows:** desligada por padrão e disponível só no app instalado no Windows. Ao entrar no Windows, abre escondido se a bandeja estiver ligada; caso contrário, mostra a janela. A abertura manual continua normal.
- **Impedir que o PC suspenda com o app aberto:** mantém o Windows acordado enquanto o app estiver aberto, para a caça continuar à noite. A tela ainda pode apagar. Começa desligado.
- **Fechar todos os popups de votação:** encerra as janelas auxiliares; termine a votação antes de usar.
- **Consumo:** A interface atualiza o consumo a cada 3 segundos enquanto visível. No Windows, a RAM é coletada localmente a cada 20 segundos. A leitura por conta corresponde ao processo principal da página; o total inclui interface, GPU e demais processos. No Windows, some a coluna Working set (privado) no Gerenciador de Tarefas → Detalhes, uma vez por PID do app. Não some o commit privado. Em outros sistemas, a medida residente pode contar páginas compartilhadas mais de uma vez.

O que mais economiza CPU, GPU e memória é o **Modo ULTRA Economia** do próprio jogo; há também o **Modo Economia** e o **Modo otimizado**. Todos ficam nas Configurações do jogo e é você quem liga, em cada conta. O app não liga a verificação ortográfica do navegador nas páginas do jogo e nos popups, o que evita carregar e baixar dicionários. Não há uma opção separada para congelar só a imagem mantendo toda a lógica: o modo econômico usa o mecanismo de redução de atividade do Electron.

A economia real depende do jogo e do computador. Testes automatizados verificam os controles e a preservação de sessões, não garantem continuidade da caça com temporizadores reduzidos.

## Atualizar o aplicativo

Em **Ajustes → Atualizações**, escolha **Estável** para receber só versões finais ou **Beta** para incluir versões de teste. Sem uma escolha salva, o canal acompanha a versão instalada. Mudar o canal vale na próxima verificação; não baixa nada nem permite voltar a uma versão mais antiga.

**Voltar de uma versão de teste para a estável:** escolha **Estável** antes de fechar o app. A escolha fica salva nas preferências e continua valendo depois de reinstalar a estável por cima; sem escolha salva, o canal acompanha a versão instalada. Depois de reinstalar, abra **Ajustes → Atualizações** e confira o canal de novo. Mudar para **Estável** não rebaixa a versão instalada: só deixa de oferecer versões de teste na próxima verificação.

O app verifica ao abrir e a cada 6 horas. Novas versões são baixadas automaticamente. A atualização pronta é instalada ao sair do app desbloqueado — pelo **⬆ Atualizar**, pelo ✕ ou pela bandeja; se alguma sessão não puder ser gravada ao fechar, essa saída não instala e o registro mostra o motivo. A proteção vale para falhas detectadas nesta sessão: na abertura seguinte, use **Verificar** para tentar de novo. Nesta sessão, uma versão cuja instalação falhou deixa de instalar ao fechar sozinha: fica pronta para um **⬆ Atualizar** explícito; uma versão nova ou trocar o canal recomeça o ciclo. Com o app bloqueado, o download fica suspenso e sair não instala.

- **⬆ Atualizar** (ou **Reiniciar agora** em Ajustes → Atualizações): o app fecha, instala em silêncio e reabre sozinho; costuma levar uns 30 segundos. A posição e o tamanho da janela são guardados antes — se essa gravação falhar, a janela abre no tamanho padrão. Se as sessões foram gravadas, as contas voltam logadas; se alguma não gravar, a instalação não começa e o registro mostra o motivo. Se alguma conta estiver na arena do Boss, na Torre, no Místico ou no Safari, o app pergunta antes e pode **esperar** e reiniciar sozinho quando nenhuma estiver nesses lugares (dá para cancelar a espera nas Configurações).

Cookies e dados locais são preservados. Quem está numa versão até a 0.4.0 ainda vê o assistente de instalação uma última vez, porque quem instala é o código da versão antiga; depois disso fica tudo silencioso.

### Se o app não abrir depois de uma atualização

Uma atualização interrompida no meio (computador desligado, antivírus, disco cheio) pode deixar a instalação incompleta. O reparo é instalar de novo por cima, na versão que você quer usar — o reparo não adivinha qual era a anterior:

1. Descubra a versão que você usa (o instalador que você baixou, a pasta do app ou o registro de erros de antes do problema). Se você estava numa **beta**, o [instalador online](https://github.com/h1ndzor/Pokeidle-Multi-Account/releases/latest/download/PokeIdle-Multi-Install.exe) não serve para o reparo: ele busca a última versão **estável**, não necessariamente a que estava instalada. Baixe o `PokeIdle Multi Setup X.Y.Z.exe` da release certa no GitHub e confira o SHA-256 quando a release informar um.
2. Antes de instalar, tire da pasta do app os arquivos que você mesmo colocou lá (documentos, atalhos, backups): a troca de versão pode apagar o que estiver junto do app. Deixe backups e arquivos pessoais fora dessa pasta, como sempre.
3. Feche o PokeIdle Multi, inclusive o ícone da bandeja. Se ele nem abrir para fechar, siga para o passo seguinte do mesmo jeito.
4. Rode o instalador com o **mesmo usuário do Windows** e na **mesma pasta** de antes (a sugerida pelo instalador). Não precisa desinstalar antes; desinstalar pode apagar arquivos que estiverem junto do app na mesma pasta.
5. Abra o app. Logins e preferências ficam em `%APPDATA%\PokeIdleMulti`, fora da pasta do app, e normalmente continuam valendo — a reinstalação em si não recupera logins nem configurações: se algo ficar faltando, entre nas contas de novo e refaça a preferência.

Se as preferências voltarem ao padrão, veja o aviso da abertura: o app suspende as gravações, pergunta antes de começar com os padrões e, quando o conteúdo dá para ser lido, copia o original para um arquivo ao lado (`preferences.quebrado-….json`, na pasta de dados do app) antes de trocar o destino. A troca só acontece depois que a cópia é feita e conferida; se a cópia ou a troca falhar (disco cheio, sem nome livre), nada é substituído, as gravações continuam suspensas e o registro mostra o motivo. Os logins das contas não são tocados pela guarda. A atualização não faz o app voltar para uma versão mais antiga; se uma instalação não terminar, o registro (Ajustes → Registro de erros) mostra a versão esperada e a versão que ficou quando a marca da tentativa foi gravada e lida na abertura seguinte.

## Novidades da versão

Depois que o app é atualizado, as novidades da versão que ficou instalada aparecem **uma vez**, em **Ajustes → Sobre**: um cartão **Novidades da versão X.Y.Z** fica acima das versões dos componentes, e a aba **Sobre** ganha o indicador **nova** até você dispensar.

- **Para ler:** abra **Ajustes → Sobre**. O cartão mostra as linhas das novidades em texto simples, na ordem em que foram escritas.
- **Dispensar:** o botão tira o cartão e o indicador. As novidades só voltam na próxima atualização. Se você voltar para uma versão anterior, valem as novidades da versão que ficou instalada.
- **Quem está começando:** na primeira execução nada antigo aparece. O app só anota a versão atual.
- **Versão sem novidades escritas:** nada aparece.

O texto vem da seção da versão no arquivo `ATUALIZACOES.md` do projeto. Das novidades, o app só guarda a **versão que você já viu** nas preferências (`seenVersion`). Esse valor fica de fora do backup das configurações e não muda quando você importa um backup de outro computador.

## Registro de erros

O app guarda um **registro de erros e eventos** para ajudar a descobrir o que aconteceu quando algo dá errado. Ele fica em **Ajustes → Registro de erros**: a tela mostra as últimas 150 linhas, e cada linha tem a data e a hora, o nível (**info**, **aviso** ou **erro**), a origem e o evento.

- **Atualizar:** traz as linhas mais recentes.
- **Copiar:** copia só as linhas mostradas, sem o resto do diagnóstico.
- **Abrir pasta:** abre a pasta do registro no Explorador de Arquivos.
- **Limpar:** apaga o registro. Pede um segundo clique em **Confirmar**, em até cinco segundos.

**Onde fica (Windows):** `%APPDATA%\PokeIdleMulti\logs`, a pasta `logs` dos dados do app (`PokeIdleMulti-Dev` no perfil de desenvolvimento). O arquivo atual é `app.log`. Quando ele chega a 1 MB, vira `app.1.log`, depois `app.2.log`, até `app.5.log`, e a cópia mais antiga é descartada: são cerca de 6 MB no total.

**Ao reportar um problema:** use o botão **Copiar relatório de problema** (veja **Relatório de problema** abaixo) e cole o texto na mensagem. Não é preciso procurar o arquivo.

**O que ele grava:** o início e o fim de cada uso do app (com a versão), falhas do próprio app (erros não tratados, páginas e processos interrompidos), falhas das páginas das contas (erro de carregamento com o código, página sem responder, sem rede, página interrompida) e a hora em que cada conta voltou, falhas ao salvar as preferências e falhas de atualização.

**Quando o próprio app falha:** um erro não tratado no processo principal (exceção ou promessa rejeitada) não fecha o app nem abre janela de erro: o app anota a linha e continua rodando. Se três exceções acontecerem em um minuto, o registro ganha a linha `Falhas repetidas: o app pode estar instável. Reinicie o app.`, no máximo uma vez por minuto.

**O que ele nunca grava:** senhas, cookies e tokens (são mascarados), endereços completos (fica só o servidor, sem caminho, consulta nem fragmento), e-mails, a pasta do usuário do Windows, os nomes escolhidos para as contas e o conteúdo das páginas. O registro fica só neste computador: o app não o envia para lugar nenhum. Se a última sessão não termina com a linha `Fim`, o app foi fechado de forma inesperada (queda de energia, encerramento pelo Windows ou travamento). Linhas gravadas por versões antigas do app podem ter o nome da pasta; o relatório de problema o tira ao copiar, mas o botão **Copiar** desta tela copia as linhas como estão.

Desinstalar o app não apaga essa pasta, do mesmo jeito que não apaga os logins. Para apagar, use **Limpar** ou exclua a pasta `logs`.

### Relatório de problema

Acima das linhas, o cartão **Relatório de problema** tem o botão **Copiar relatório de problema**. Ele gera um texto de diagnóstico e copia para a área de transferência. Enquanto o app monta o texto, o botão fica desativado; depois ele avisa **Copiado.** ou o erro.

**O que vai no relatório:**

- A versão do app e a do Electron.
- O sistema operacional e a versão, a arquitetura e a RAM total do computador.
- Quantas contas estão configuradas e quantas estão ligadas.
- O estado de cada conta, **só pelo número** (Conta 1, Conta 2…): o pulso, há quanto tempo foi a última leitura do jogo, se há métricas (XP/h ou Gold/h medido) e se o jogo está visível ou oculto.
- As opções de desempenho: modo leve, economia e a vista (Grid, Colunas ou Foco).
- O tamanho da janela.
- Os últimos 50 eventos do registro de erros.

**O que nunca vai:** senhas, cookies, tokens e e-mails; o nome escolhido ou o nick de qualquer conta; a parte depois de `?` dos endereços; a pasta do usuário do Windows (aparece como `%USERPROFILE%`); e qualquer preferência com segredo, como os avisos no celular e a chave da Kick. O texto inteiro passa pelo mesmo filtro do registro. O app não envia o relatório para lugar nenhum: ele vai só para a área de transferência e sai do computador somente se você colar em alguma mensagem. O filtro reconhece a pasta do usuário dentro de um caminho; o nome dela solto numa frase não é reconhecido. Confira o texto antes de enviar.

## Backup das configurações

Em **Ajustes → Backup** você salva as configurações do app num arquivo `.json` e pode devolvê-las depois, no mesmo computador ou em outro. O backup guarda só as configurações do app: não leva senhas, logins das contas, o destino dos avisos no celular nem credenciais da Twitch ou da Kick. Da Kick, só leva a opção de prioridade e a lista ordenada de canais.

Guarde o arquivo do backup **fora da pasta de instalação do app** (Documentos ou Downloads servem): tudo o que ficar junto do app pode sumir numa atualização ou desinstalação.

- **Exportar configurações:** abre a janela de salvar, já na pasta Downloads e com o nome `pokeidle-multi-backup-AAAA-MM-DD.json`. Depois de salvar, a seção mostra **Backup salvo:** e o nome do arquivo (só o nome, nunca a pasta). Se você fechar a janela sem salvar, mostra “Exportação cancelada.”.
- **Importar configurações:** abre a janela de abrir. Depois de escolher o arquivo, o app o confere e pergunta **Importar N configurações (M ignoradas)? O app vai reiniciar para valer.**, com **Confirmar** e **Cancelar**. **Ignoradas** é o que estava no arquivo e o app deixou de fora por parecer senha ou token — um nome de conta (a conta mantém o nome que já tem) ou o texto de um objetivo (a tarefa não volta) — ou por ser opção de automação retirada do app, que nunca volta. Chave que não é configuração desta versão, campo desconhecido no envelope, tipo errado ou valor fora do limite recusa o arquivo inteiro, sem importar nada. Backup de outra versão do app: exporte de novo numa versão compatível.
- **A pergunta vale 2 minutos.** Passou esse tempo, ela some e a seção mostra “A prévia venceu. Escolha o arquivo de novo.”. **Cancelar** também fecha a pergunta, com “Importação cancelada.”.
- **Depois de confirmar:** aparece “Backup aplicado. Reinicie o app para ele valer.” e o botão **Reiniciar agora**. Nada muda na hora: as opções ficam como estão até reiniciar. Se você mudar antes disso alguma opção coberta pelo backup, vale a sua mudança. Se preferir não reiniciar naquele momento, feche e abra o app quando puder: o backup vale a partir do próximo início.
- **Reiniciar agora pede dois cliques:** o primeiro troca o botão por **Confirmar** (por cinco segundos) e o segundo reinicia. Reinicie com nenhuma conta na arena do Boss, na Torre, no Místico ou no Safari: nesses lugares, a conta pode perder a partida.

**O que vai no backup:** além da identificação do app, formato, versão e data de criação, o arquivo inclui as seguintes preferências quando estão salvas e passam pelos filtros:

- **Tela e contas:** aparência, barra lateral e coluna do foco, modo de visão, modo mini do relatório (`miniReport`), quantidade de contas, quais estão ligadas, ordem, nomes, cores, zoom normal e ampliado, som e navegador dos links.
- **Desempenho e sistema:** perfil de desempenho (`performanceProfile`), modo leve e contas fixadas, modo econômico, bandeja, início com o Windows, impedir a suspensão do PC, canal de atualização (`updateChannel`) e combinações de atalhos (`shortcuts`, sempre com a ativação desligada).
- **Alertas:** notificações gerais e por tipo, opções por conta para Windows e celular (`accountAlerts.windows` e `accountAlerts.remote`), regras (`alertRules`), Não incomodar, modo privacidade e frequência e horário do resumo no celular (`periodSummary`).
- **Jogo:** endereço do jogo, objetivos próprios e lembretes da Torre e do Passe (horário e data em que a Torre foi vista, em `torreDia`). Nenhuma opção de automação é exportada; as que vierem num backup antigo são ignoradas.
- **Kick:** em `preferencias.kick`, só a opção de prioridade (`priorityEnabled`) e a lista ordenada de canais (`priority`). Isso não inclui a chave nem as outras opções da ponte.

Se um nome de conta ou o texto de um objetivo for barrado pelo filtro, o backup guarda a posição vazia do nome (as contas não mudam de lugar) e omite a tarefa. A importação aceita esses arquivos gerados pelas versões 1.0 a 1.3 e trata a posição vazia como ausência: a conta fica com o nome que já tem no computador, sem restaurar o texto filtrado, e a tarefa omitida não volta.

O canal de atualização salvo (`updateChannel`) vai no backup. Se você importar um backup feito com **Beta**, o app volta a aceitar versões de teste; depois de reiniciar, confira o canal em **Ajustes → Atualizações**.

**O que NÃO vai:** senhas, logins, canal, chat, link ou token e seleção de tipos dos avisos no celular (bloco `preferencias.remote`), configuração da Twitch, demais opções da Kick, histórico de sessões (`period-stats.json`), tamanho e posição das janelas, datas de voto, conclusão da configuração inicial e última versão vista.

**Arquivo recusado:** o app não importa arquivo vazio ou corrompido, que não é um backup do PokeIdle Multi, que usa um formato mais novo, que passa de 256 KB, que traz um campo desconhecido no envelope ou em `preferencias`, ou uma configuração com tipo errado ou valor fora do limite. O endereço do jogo também precisa ser do servidor do jogo (`https`, sem usuário e senha, na porta padrão, em `pokeidle.io` ou num subdomínio dele); se não for, o arquivo inteiro é recusado. O que for aceito sai e volta na forma limpa `https://pokeidle.io`, e o backup não passa a aceitar formas que antes recusava (`http`, porta, ponto final, usuário). Nada é alterado e a seção mostra o motivo. Para um backup antigo ou de outra versão, exporte de novo numa versão compatível. Na exportação, o app também não deixa salvar por cima do `preferences.json` dele. O backup fica no arquivo que você escolheu: o app não o envia para lugar nenhum.

**Para desfazer uma importação:** antes de aplicar, o app guarda uma cópia das preferências do momento em `preferences.antes-do-backup.json`, ao lado do `preferences.json` (no Windows, `%APPDATA%\PokeIdleMulti`; `PokeIdleMulti-Dev` no perfil de desenvolvimento). Cada importação nova substitui essa cópia, então ela tem sempre o estado de antes da última importação. Para voltar:

1. Feche o app (com a bandeja ligada, use **Sair** no ícone perto do relógio).
2. Nessa pasta, renomeie `preferences.json` para `preferences.teste.json` e `preferences.antes-do-backup.json` para `preferences.json`.
3. Abra o app: as configurações voltam ao que estavam antes da importação.

Os logins das contas não mudam, nem ao importar nem ao desfazer. A cópia tem as preferências inteiras, inclusive os tokens dos avisos: não compartilhe. O arquivo do backup não leva segredo nenhum.

## Executar o código

Com Node.js LTS e npm instalados, abra um terminal na pasta do projeto:

```powershell
npm.cmd ci
npm.cmd start
```

`npm.cmd start` usa os mesmos dados do app instalado e não abre se ele já estiver aberto. Para rodar o código com o app instalado aberto, use `npm.cmd run start:dev`, que usa um perfil separado em `%APPDATA%\PokeIdleMulti-Dev` (com logins próprios). Na primeira execução o Electron baixa o binário automaticamente.

Para quem mantém o app: cada versão publicada precisa de uma seção `## <versão>` no `ATUALIZACOES.md` (a primeira palavra do título é a versão). É dela que **Ajustes → Sobre** tira as novidades, e o `npm.cmd test` confere que a versão do `package.json` tem a sua seção. Rodando o código com `npm.cmd start`, o arquivo é lido da pasta do projeto. No app instalado, ele vai junto no pacote: a lista `files` de `build` no `package.json` leva `ATUALIZACOES.md` junto com `src/**/*` e `package.json`, então não é preciso fazer nada antes de gerar o instalador.

Use `npm.cmd test` para executar os testes e `npm.cmd run dist` para gerar o instalador Windows na pasta `dist/`. Detalhes de publicação estão em [ATUALIZACOES.md](ATUALIZACOES.md).

Para compilar o instalador online no Windows, use `npm.cmd run dist:online`. O resultado fica em `dist/PokeIdle-Multi-Install.exe`. Instruções de manutenção e testes estão em [installer/README.md](installer/README.md).

Este README será atualizado junto com as novas funcionalidades.

## Twitch (experimental)

Em Farming → Twitch (experimental), leia o aviso: o farming pode violar os termos da Twitch e o risco é seu. Marque **Entendo o risco**, ligue a Twitch e use **Entrar na Twitch**. O login fica isolado das contas do jogo. Informe o canal e escolha **Assistir**.

A vigia fica escondida e muda: lê se o vídeo está tocando, os pontos e se há baú disponível. **Pegar o baú de pontos sozinho** fica indisponível: o app não clica em botões da Twitch, e uma opção antiga salva como ligada vale como desligada. O app não guarda sua senha nem resgata bônus do PokeIdle. Use **Parar** para interromper a vigia ou **Sair da conta** e confirme para limpar a sessão.

**Ctrl+K** abre ou fecha a busca de comandos. Use ↑/↓ e Enter ou Esc. Nos campos editáveis da interface, o atalho é preservado; use o botão Buscar comandos.

### Acesso pelo celular (beta)
Em **Ajustes → Celular**, o acesso é **só leitura** e precisa de senha no app, Tailscale e versão beta instalada. O celular consulta as contas e não controla nada: nem o jogo, nem o app.

### Bloqueio por senha
Em **Ajustes → Bloqueio**, defina uma senha local. O app passará a abrir bloqueado. Use **Bloquear agora** ou escolha 5, 15, 30 ou 60 minutos de inatividade do computador (padrão: desligado). O bloqueio oculta e silencia as contas sem encerrar suas sessões. A ponte da Kick e os avisos para o celular pausam; notificações do Windows não identificam contas. O Firefox continua aberto: suas abas e notificações anteriores não ficam protegidas.

**Modo estrito de sites (experimental):** fica na mesma seção e começa desligado; quando ligado, as contas só abrem o site do jogo e os logins conhecidos (Google, Discord, Twitch e Kick), e outros endereços são bloqueados — se um login ou o voto não funcionar, desligue.

**Não há recuperação de senha.** Esquecer a senha exige apagar os dados locais do aplicativo: sessões conectadas, configurações e registros serão perdidos. O backup de configurações não contém a senha, não remove o bloqueio nem recupera logins. Isto é um bloqueio de interface, não criptografia: não protege contra alguém com acesso ao Windows e ao app fechado. Bloqueie o próprio Windows para proteger o computador.

Se já usava o vigia da Kick, reinstale o script fornecido em Ajustes e recarregue as abas da Kick. A ponte para mesmo com scripts antigos, mas uma cópia antiga no Firefox pode tentar retomar o vídeo por conta própria; o app não controla código já instalado no navegador.

### Atalhos configuráveis
Em **Ajustes → Aparência → Atalhos**, selecione o campo da ação e pressione a nova combinação. As combinações padrão ficam reservadas às respectivas ações, mesmo depois de alteradas. Tab ou Esc sai do campo. Ctrl+Alt+1 a 5 e as teclas de recarga continuam fixos. **Restaurar padrões** também desliga o atalho global.

Somente **Mostrar/ocultar o app** pode atuar em segundo plano. Começa desligado; se outro programa usar a combinação, escolha outra. Durante o bloqueio por senha, o atalho é suspenso. Ao desbloquear, o app tenta registrá-lo novamente. O backup inclui apenas combinações validadas e sempre restaura o atalho global desligado.

### Histórico de sessões

Em **Atividade → Histórico de sessões**, escolha 14 dias ou 8 semanas (domingo a sábado) e uma conta ou Total. Use **Atualizar** para reler o acumulado local. Compare as barras dentro de cada coluna: XP/h, ouro/h e abates. O asterisco marca o período em andamento e o traço indica dado indisponível. A retenção é de 90 dias, fora do backup e do relatório de problema.

**Exportar CSV** salva os dois períodos, independentemente dos filtros, sem nicks (conta 0 = total). No modo privacidade, tanto a tela quanto o arquivo trazem apenas totais. Desbloqueie o aplicativo antes de exportar. No Excel, se necessário, importe de Texto/CSV com UTF-8, delimitador vírgula e ponto decimal.

## Lives no app (experimental)

Em **Farming → Lives no app (experimental)** dá para abrir lives oficiais da Twitch e da Kick em janelas escondidas do próprio app. Tudo começa desligado: o risco não foi aceito, o modo está desligado e as opções só ficam disponíveis depois de marcar **Entendo o risco** e ligar **Ligar Lives no app**.

Para usar, leia o aviso e marque **Entendo o risco**: o farming e a automação podem violar os termos da Twitch e da Kick, e o risco para a conta é seu. Depois ligue **Ligar Lives no app** e entre na Twitch ou na Kick pelo app, caso ainda não tenha feito login nessas janelas.

Em **Quantas lives** você escolhe separadamente o limite da Twitch (0 a 2) e o da Kick (0 a 4). Zero significa não abrir lives dessa plataforma.

Em **Economia** ficam as opções que gastam menos recursos: **Qualidade 160p** economiza internet e memória (ao mudá-la, as janelas abertas fecham e é preciso abrir de novo); **Poupar dados** bloqueia imagens e não mexe no vídeo; **Esconder o chat** pode esconder também o botão do baú na página (o saldo de pontos não depende dele); e **Vigia de memória** recarrega uma live que passa de 500 MB e avisa se a memória do PC passar de 85%.

Só **Mostrar o saldo de pontos** fica disponível em **Recompensas**. **Resgatar o Baú de pontos automaticamente** e **Resgatar o Daily Kick (recompensa diária da Kick)** aparecem indisponíveis: o app não clica em baú nem em Daily Reward, e uma opção antiga salva como ligada vale como desligada. O saldo de pontos é só leitura; não há resgate de bônus do jogo.

**Não sabemos se os pontos contam neste modo; use uma conta de teste primeiro.** Twitch e Kick podem considerar esse tipo de automação uma violação dos termos; por isso, use uma conta de teste primeiro e assuma o risco.

Use **Abrir lives oficiais agora** para abrir as lives oficiais disponíveis até os limites escolhidos. Ligar o modo não abre nenhuma live sozinho. Cada live aberta aparece na lista com a plataforma, o canal, o estado (tocando, pausado, sem som no player ou verificando), o saldo de pontos (ou —) e a mensagem de erro da live (quando houver), além de **Fechar** e **Recarregar**. Se a memória do computador passar de 85%, a lista mostra um aviso. As lives não são abertas sozinhas de novo quando acabam.

Se a leitura do saldo falhar, a live mostra um aviso temporário; depois de 3 falhas seguidas, a leitura é pausada. Desligar e religar a opção limpa a pausa. Se você tentar abrir lives e nenhuma plataforma tiver vaga, o app avisa para aumentar o limite de uma plataforma com live ativa.

**Sair da Twitch e da Kick** apaga o login guardado só para as Lives no app, mesmo com as Lives desligadas; o app pede confirmação antes.

Todas essas opções desta seção ficam só na memória da sessão: não vão para o backup, e o app começa com elas desligadas a cada abertura. Ao bloquear o app pelo bloqueio por senha, as lives abertas fecham e o aceite do risco é desfeito.
