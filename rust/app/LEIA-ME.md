# PokeIdle Multi em Rust, etapas 1 a 4 e as lives no app (para o Yuri testar)

Este é o começo do novo PokeIdle Multi. Ele **ainda não substitui** o programa que você usa. O teste responde oito perguntas:

1. Dá para entrar no jogo nas 4 contas, cada uma separada?
2. Os logins continuam depois de fechar e abrir?
3. As telas e os botões funcionam como você espera?
4. Os números do jogo aparecem e batem com os do programa atual?
5. Os avisos chegam, no Windows e no celular?
6. Quanta memória ele gasta?
7. As opções do Windows (bandeja, iniciar com o Windows, manter acordado, modo econômico e ocultar jogos) fazem o que dizem?
8. Na bandeja, ele gasta menos memória e processador que com a janela aberta? (A versão anterior gastava MAIS; aqui mudou o jeito de guardar as páginas — confira!)

## Antes de começar

- Use o Windows 11 (ou o 10 atualizado).
- **Feche o PokeIdle Multi.** A mesma conta aberta em dois lugares pode derrubar uma delas.
- **Você vai precisar entrar de novo nas 4 contas.** Este programa não lê nem muda nada do PokeIdle Multi, e por isso não conhece os seus logins.
- As preferências também começam do zero: nomes, cores e aparência.

## Onde baixar

Use **só o link da execução que eu te mandar**. Não escolha outra na lista do GitHub, nem a mais recente: ela pode ser de uma versão que ninguém revisou.

1. Entre no GitHub com a sua conta e abra o link.
2. Confira o título no alto, **Montagem em Rust**, e o sinal verde.
3. No fim da página, em **Artifacts**, clique em **pokeidle-multi-rust**. O download fica disponível por 14 dias.
4. Clique com o botão direito no arquivo baixado e escolha **Extrair tudo**.

**Antes de abrir, confira se o arquivo é o certo:**

1. Abra a pasta extraída, clique na barra de endereço dela, escreva `powershell` e aperte Enter.
2. Na janela que abriu, cole `Get-FileHash pokeidle-multi-rust.exe` e aperte Enter.
3. Compare o código da coluna **Hash** com o SHA-256 que eu te mandei e com o que aparece na página da execução. Os três precisam ser iguais.
4. Se algum for diferente, **não abra** o programa e me conte.

Tudo igual? Abra **pokeidle-multi-rust.exe**.

### Se o Windows barrar o programa

O Windows pode mostrar "O Windows protegeu o computador", porque o programa não tem assinatura paga. Só continue se você baixou pelo caminho acima e os códigos bateram: clique em **Mais informações** e em **Executar assim mesmo**.

Não apareceu "Executar assim mesmo"? No Windows 11, o **Controle Inteligente de Aplicativos** pode barrar o programa de vez. Nesse caso, pare aqui e me conte. **Não desligue essa proteção nem o antivírus**: em muitos computadores ela não volta a ligar sem reinstalar o Windows.

## O teste, passo a passo

### 1. Entrar nas contas
1. Na primeira vez aparece um assistente. Siga os passos ou clique em **Pular assistente**.
2. As 4 contas abrem na janela. Clique no nome de uma conta, na barra de cima, para ver só ela, e faça o login. Clique no nome de novo para voltar às 4.
3. Repita com as outras e confira se cada quadro mostra a conta certa.
4. Feche no X e **espere uns 15 segundos**: o programa ainda grava os logins depois que a janela some. Se você abrir antes, a janela pode demorar uns 20 segundos para aparecer.
5. Abra de novo. As 4 contas continuam dentro do jogo?

**A página do login não andou?** O programa só abre o jogo e as páginas de login que conhece. Se o login passar por outro site, ele bloqueia e avisa: aparece uma mensagem com o nome do site, e o nome fica no alto da janela por uns 2 minutos. Me mande **só esse nome** (por exemplo, `id.kick.com`). Se ele tiver o seu nome ou apelido no meio, troque essa parte por "xxx". Não é erro seu, e não há como liberar por aí. Perdeu a mensagem? O nome também fica em **Ajustes > Registro de erros**.

**Apareceu "o jogo não foi aberto"?** As proteções não ligaram naquela conta. Feche, atualize o Windows e abra de novo. Se continuar, me mande uma foto da mensagem.

**Apareceu um erro na própria página?** O Google pode recusar o login dentro de programas. Isso também é uma resposta: anote a mensagem.

### 2. Usar as telas
Experimente e anote o que estranhar:
- **Grid**, **Colunas** e **Foco**, na barra de cima.
- O botão **Mais opções**, ao lado do nome de cada conta: som, zoom, recarregar, nome e lugar.
- Em **Ajustes**: cor das contas, modo leve e aparência.
- Ligar e desligar uma conta.
- Fechar e abrir: tudo voltou como você deixou?

### 3. Conferir os números
O programa agora **lê** o jogo a cada 20 segundos. Ele só olha: não clica nem envia nada.
1. Com uma conta caçando, espere 1 minuto. O XP e o ouro por hora aparecem na barra de cima. Batem com o que você costuma ver?
2. Abra **Painel** e **Atividade**. Um shiny ou drop raro que sair durante o teste aparece ali?
3. Em **Atividade**, abra **Histórico de sessões** e **Raros e shinies**. Eles começam do zero neste programa. **Exportar CSV** salva o histórico num arquivo que abre no Excel.
4. Se a conexão de uma conta cair por mais de 1 minuto, um cartão **Sem sinal** entra no lugar do jogo. Ele só recarrega se você clicar em **Recarregar**. **Abrir no navegador** abre o jogo no navegador padrão do computador, fora deste programa. Se ele aparecer com o jogo funcionando, me conte.

### 4. Relatório flutuante
1. Clique em **Relatório**, no trilho da esquerda. Uma janela pequena abre por cima das outras.
2. Arraste, mude o tamanho, feche no X e abra de novo. Ela volta no mesmo lugar?
3. Clique em **Modo mini**: ela vira uma faixa fina. O botão no fim da faixa volta ao normal.
4. Clique numa conta do relatório: o programa aparece com ela ampliada.
5. Se você usa dois monitores, deixe o relatório no segundo, feche-o e abra de novo: ele volta no mesmo lugar. Encoste-o na borda do outro monitor e troque para o **Modo mini** e de volta: ele continua no segundo?

### 5. Avisos
Em **Ajustes > Alertas**. Os avisos do Windows já vêm ligados.
1. Clique em **Testar notificação**. Aparece uma notificação no canto da tela? Clique nela: o programa vem para a frente?
2. Deixe as contas caçando. Um shiny ou drop raro avisa uma vez só? Clicar no aviso abre a conta certa?
3. Ligue o **Não incomodar** com uma janela que valha agora. Só shiny e lendário podem avisar; o resto fica em **Atividade**, marcado como silenciado. Desligue depois.
4. **No celular (se quiser):** escolha Discord, Telegram ou ntfy, siga a instrução que aparece, clique em **Salvar** e depois em **Testar**. A linha embaixo diz se o serviço aceitou. Confira no celular se chegou.
5. Feche e abra o programa. O campo mostra "Salvo", e **Testar** continua funcionando?

O link ou token fica guardado cifrado: só o seu usuário, neste computador, consegue abrir. **Não mande esse link nem o token para ninguém**, nem em foto. Quem tiver um deles pode mandar mensagens no seu canal.

**A recuperação automática antiga foi desligada:** sem controle nas telas, um valor antigo ligado no arquivo não recarrega nada. Uma página que falhar só recarrega quando você clicar em **Recarregar**.

### 6. Senha do programa: RETIRADA (nova)
A trava por senha **foi removida** a seu pedido, depois do teste de 29/12. Não há mais aba **Bloqueio** nos Ajustes, tela de desbloqueio nem bloqueio por tempo sem mexer. Se um arquivo `password-lock.json` antigo existir na pasta de dados, ele é ignorado (e pode ser apagado à mão, se quiser).

No lugar, o que mudou foi a **bandeja** (leia a seção 7): na medição de 29/12, o programa gastava MAIS memória e processador escondido do que à vista. Agora, com a janela fora da vista, as páginas do jogo deixam de ser desenhadas (o que o computador monta na tela), e continuam rodando por dentro: a caça, o monitoramento e os avisos seguem. **Isto ainda não foi provado num Windows de verdade** — é exatamente o que a seção 7 pede para medir de novo.

Se em alguma tela sobrar qualquer botão, aba ou texto falando em senha ou bloqueio, me mande foto: não deveria existir nenhum.

### 7. Medir a memória
1. Deixe as 4 contas no jogo por uns 10 minutos.
2. Anote a **RAM** que aparece no rodapé do programa.
3. Abra o Gerenciador de Tarefas (Ctrl+Shift+Esc) e anote a memória do grupo **PokeIdle Multi em Rust** ou **pokeidle-multi-rust**. Se houver itens **WebView2** separados com esse nome, some.
4. Feche este programa, abra o PokeIdle Multi com as mesmas contas por uns 10 minutos e anote a memória dele também.

Se o rodapé mostrar **CPU —**, o Windows não deixou medir algum processo naquele momento. Não quer dizer 0%.

Os números servem para comparar por alto. Diferença pequena não quer dizer nada.

**Para onde vai a memória (novo).** Em **Ajustes > Desempenho** há o cartão **Para onde vai a memória**. **Atualizar** mostra a soma de todos os processos do programa, separada em grupos: cada conta, as telas do programa, o navegador das contas (a parte que elas dividem), cada live, o navegador das lives e o próprio programa. **Copiar relatório de memória** copia esse texto para você me mandar. Ele não leva nomes, nicks, canais, endereços nem pastas: confira antes de colar, se quiser.

O programa agora tenta gastar menos memória sem frear o jogo nem as lives:
- Conta que você não está vendo (programa minimizado ou escondido, ou conta fora da tela no modo foco) pede ao Windows **memória baixa**. Ela continua jogando; só pode demorar um pouquinho para ficar lisa quando voltar à tela.
- Live escondida pede memória baixa e abre sempre em **160p**, **sem imagens** e **sem chat**, valha o que valer nas opções. A janela de entrada (login) não muda. Se você ligou **Mostrar o Saldo de pontos**, o chat fica como você escolheu, porque o saldo fica perto dele.
- As telas do programa dividem um processo só. As contas continuam cada uma no seu, separadas.

Para testar, faça duas vezes, com as mesmas 4 contas e as mesmas lives, uns 15 minutos cada:
1. Abra o programa normalmente. Depois de 15 minutos, clique em **Copiar relatório de memória** e guarde o texto. Minimize o programa, espere 2 minutos, abra e copie de novo.
2. Feche o programa. Abra o **Prompt de Comando** (tecla Windows, digite `cmd`, Enter) e digite, trocando a pasta pela do seu .exe:
   `set POKEIDLE_RAM=padrao && "C:\pasta\do\pokeidle-multi-rust.exe"`
   Isso desliga essas economias só nesta abertura. Repita o passo 1. O relatório diz **Economia de memória: DESLIGADA**.
3. Me mande os quatro textos e diga se as lives **continuaram contando pontos** nas duas vezes (o número de pontos no site subiu como de costume?).

Se alguma coisa ficar estranha com a economia ligada (uma conta lenta, uma live que para), use o passo 2 para abrir sem ela e me conte.

**Bandeja: meça de novo (nova).** Em 29/12 o programa escondido gastou MAIS que à vista (memória privada ~1.327 MB contra ~985–1.157 MB; processador 11,6% contra ~5,6–10,7%). Nesta versão, escondida na bandeja, as páginas do jogo deixam de ser desenhadas e continuam rodando por dentro (caça, monitoramento e avisos); é parte da opção "Fechar = esconder na bandeja". Minimizar só faz isso com "Ocultar jogos" ligado. **Isto ainda não foi provado num Windows de verdade.** Como medir:

1. Com as 4 contas caçando e a janela à vista, abra o Gerenciador de Tarefas e anote, por cerca de 1 minuto, a **Memória (privativa)** e a **CPU** do grupo **PokeIdle Multi em Rust** (soma o programa e os processos **WebView2** dele; a coluna privativa aparece na aba Detalhes).
2. Com **Fechar = esconder na bandeja** ligado, feche no X, espere uns 3 minutos e anote de novo as duas colunas do grupo inteiro.
3. Confira se as contas **continuaram caçando** escondidas (um evento com aviso serve) e clique no ícone da bandeja para ver se tudo volta como estava.
4. Me mande os 4 números (memória e CPU, à vista e escondido) e diga se algum jogo parou ou ficou estranho.

### 7b. Lives no app (experimental, nova)

Fica em **Ajustes > Farming > Lives no app (experimental)**. A ideia: assistir às lives oficiais do PokeIdle **sem abrir o navegador**, em janelas escondidas e sem som. Use uma conta da Twitch/Kick de teste primeiro. O saldo vem **desligado**. O baú e o Daily da Kick estão **indisponíveis**: nada clica na página.

1. Marque **Entendo o risco** e ligue **Lives no app**. Escolha quantas lives por plataforma (Twitch 0–2, Kick 0–4) e o **160p**, se quiser.
2. **Entrar na Twitch** (ou na Kick) abre uma janela de entrada. O login fica num perfil separado das contas do jogo. Se o site passar por outras páginas de login dele, a janela continua aberta. Se ela fechar sozinha no meio do login, me diga em que ponto. Feche-a quando quiser; abra e feche umas duas vezes.
3. Com uma live oficial do jogo no ar numa conta, clique em **Abrir lives oficiais agora**. **Nenhuma janela pode aparecer na sua tela** — a live toca escondida e sem som. Na lista "Lives abertas", o estado muda entre "verificando", "tocando" e "pausado".
4. **Fechar** e **Recarregar** na linha da live funcionam? Recarregar uma live que acabou diz "A live não está mais ativa.". Se a live não abrir, copie para mim a mensagem do painel: o programa agora prefere não abrir a abrir pela metade.
5. **Seguidas e troca.** Na lista "Lives abertas", cada live tem **Marcar favorito**: um canal favorito conta como seguido e vem primeiro (entre seguidos, ganha o maior saldo de pontos já lido naquele canal; no empate, mais vistas). Sem nenhum seguido no ar, um parceiro não seguido é usado. A leitura automática do botão Seguir e da lista lateral foi **removida** nesta versão: sem a página real não há sinal seguro de que o botão ou a lista sejam daquele canal, então só o favorito manual conta. O que não foi confirmado aparece como "desconhecido (não confirmado)" — isso nunca quer dizer "não segue", e uma live desconhecida não é retirada por prioridade. **Fechar** uma live à mão a mantém fechada até você abrir de novo (pelo **Abrir lives oficiais agora**) ou o jogo mostrar que ela encerrou e ela voltar depois. Se o jogo desconectar ou parar de mandar dados (reconexão, aba travada), isso não conta como "a live acabou": a fechada à mão continua fechada, e enquanto não houver dados nada é aberto nem avisado. Em **Quando a live cair ou acabar**, o padrão é **Trocar sozinha e avisar**: quando a live encerra ou a janela cai, o programa abre a próxima da ordem e avisa — e, se não houver nenhuma agora, avisa mesmo assim e continua procurando enquanto você quiser vagas preenchidas. Escolha **Só avisar** para ele não trocar sozinho: a notificação do Windows traz o botão **Trocar**, e sai **um aviso por vaga** — se a audiência mudar a ordem, o aviso não se repete; só há outro aviso se a live proposta sair do ar. O **Trocar** abre exatamente a live daquele aviso; um aviso antigo, depois que a proposta mudou ou a vaga foi preenchida, não faz nada. Uma live seguida que está tocando não é trocada; uma não seguida só cede lugar a uma seguida que entrou se a página tiver confirmado que ela não segue (e não for favorita), no máximo uma vez a cada 10 minutos por plataforma — hoje, sem a leitura automática, isso não acontece. Os favoritos e o modo de troca agora ficam guardados ao fechar e abrir o programa, num arquivo à parte só com os nomes dos canais e o modo; abrir o programa não liga as lives sozinho.
6. **Sair da Twitch e da Kick** pede confirmação, fecha as janelas e apaga os logins das Lives (as contas do jogo não são tocadas). Se aparecer que não foi possível limpar, os logins podem continuar lá: tente de novo.
7. Em **Ajustes > Registro de erros**, confira se nenhum cookie, token ou login apareceu no registro.

**Recompensas (só com a conta de teste).** Só o saldo funciona, e ele apenas lê:

1. Com a live em "tocando", ligue **Mostrar o Saldo de pontos**. Em até meio minuto aparece um número na linha da live, ou **—** se não achou. Compare com o site e me conte. O teste foi feito só com páginas falsas.
2. Depois de 3 falhas seguidas, o saldo para sozinho. Para tentar de novo, desligue e ligue a opção.
3. **Resgatar o Baú** e **Resgatar o Daily Kick** aparecem apagados. Um botão que gasta pontos pode ter o mesmo nome do grátis, e o clique nunca foi testado nos sites de verdade. Até dar para garantir a escolha, o programa não clica em nada. Pegue o baú e o Daily à mão, no site.

O **Monitorar a memória** recarrega sozinho uma live pesada (mais de 500 MB no processo dela) e avisa se o uso de RAM do PC passar de 85%. O **Ocultar o chat** e o **Poupar dados** são tentativas: se um dos dois não fizer efeito num site, me diga em qual.

### 7c. Extensões, automações e celular: retirados

Nesta versão **não existem** Rotom Sniper, /hunt, ULTRA, Passe automático, Torre automática, auto-hunt, diárias que agem nem ações pelo celular. A regra do jogo proíbe. As telas não mostram esses botões, e um pedido antigo é recusado com **"Não disponível: a regra do jogo não permite esta função."**

- As pastas `extensoes` que uma versão antiga deixou na pasta de dados ficam paradas, sem serem lidas. Não há como importar nem ligar extensão.
- Preferências e backups antigos com essas chaves continuam abrindo sem erro e não religam nada.
- Os painéis do vigia da Kick/Twitch no navegador (Firefox) e o painel de acesso pelo celular ficam escondidos: o trilho **Farming** abre **Lives no app**.
- O que ficou no lugar: leitura do jogo, avisos, lembretes da Torre (no horário escolhido, se o app não viu a conta na Torre hoje) e do Passe (às 21h, pelo selo do botão lido a partir das 21h em todas as contas abertas; por isso pode sair alguns segundos depois da hora), saldo das lives (só leitura) e o botão **Marcar favorito** nas lives abertas. Os lembretes só notificam, uma vez por dia e por conta, mesmo fechando e abrindo o app de novo no mesmo dia: as preferências guardam só a data do último lembrete de cada conta (`lembretesAvisados`), sem nome nem dado do jogo. Se o disco falhar, o app lembra disso até ser fechado. O app não entra na Torre nem pega o Passe. O baú e o Daily da Kick continuam apagados, para depois.

### 8. Opções do Windows (novas)

Estas cinco opções ficam em **Ajustes > Desempenho**. As regras e a tela foram conferidas; num Windows de verdade, com você usando, é a primeira vez.

1. **Impedir que o PC suspenda com o app aberto:** ligue e deixe o computador sem tocar por alguns minutos. Ele deve continuar ligado (a tela pode apagar). Desligue depois e me conte o que viu.
2. **Fechar = esconder na bandeja:** ligue, feche a janela no X e veja se o ícone do programa aparece perto do relógio e as contas continuam caçando. Clique no ícone para abrir. Com o botão direito, **Sair** fecha de verdade. Depois desligue a opção e confira se o X fecha o programa. Alcance: com a janela escondida na bandeja, o DESENHO das contas sempre pausa — é parte da opção, e é o que combate o gasto maior de 29/12; o que roda nas páginas (caça, monitoramento, avisos, som) segue. **Não está provado num Windows real: meça pela seção 7.**
3. **Iniciar com o Windows:** no `.exe` baixado, a caixa deve ficar disponível (se estiver apagada, este não é o `.exe` da execução). Ligue, feche o programa e reinicie o Windows: ele deve abrir sozinho. Se a bandeja também estiver ligada, deve abrir escondido, **com o desenho das contas já parado desde o começo, esteja “Ocultar jogos” ligado ou não** (o ícone da bandeja nasce logo depois; se ele não nascer, a janela aparece e a opção Fechar = esconder volta a ficar desligada, com o motivo no Registro de erros). Isto só foi provado com o início simulado; num Windows real, confira pelo item 2 da seção 7. Depois desligue a opção.
4. **Modo econômico:** ligue e **feche e abra o programa** (a mudança vale ao reabrir; no app atual vale na hora). Com o app minimizado, veja se o uso de CPU cai. A caça pode atrasar; se notar, desligue.
5. **Ocultar jogos ao minimizar a janela:** ligada, minimize a janela e depois volte: os jogos devem sumir enquanto está minimizada e voltar ao mostrar. Desligada, minimizar não esconde nada. **Só o minimizar obedece esta opção**: escondida na bandeja, o desenho das contas pausa sempre (é o alcance do item 2). Confira nos dois estados, ligada e desligada.
6. **Perfis de desempenho (Ajustes > Desempenho):** clique em **Noite**. Modo leve e modo econômico ligam, **Impedir que o PC suspenda** liga na hora e **Desfazer último perfil** devolve tudo. Se o Windows demorar a soltar a suspensão, aparece um aviso, a caixa continua marcada e o programa tenta de novo sozinho até conseguir; fechar o programa também solta. As prévias de cada perfil não falam em recarga por memória, porque ela ainda não existe neste programa. Depois de fechar e abrir, o nome do perfil pode aparecer diferente (por exemplo, "Personalizado"), com as opções como você deixou: o nome gravado depende da recarga por memória, que não existe aqui.

Se o Windows recusar uma destas opções (impedir a suspensão ou criar o ícone da bandeja) **na hora em que você liga a caixa**, ela volta a ficar desligada e o motivo aparece no alto da tela e em **Ajustes > Registro de erros**. Se uma opção que já estava salva falhar sozinha na abertura do programa, ela também volta a ficar desligada; nesses casos o motivo fica no registro de erros, e nem sempre uma mensagem sobe para o alto da tela.

### 8b. Som por conta e onde ver o efeito de cada opção (nova)

**Som** (em Ajustes > Contas o texto avisa que funciona; é a primeira vez num Windows de verdade):
1. Clique em **Mais opções**, ao lado do nome de uma conta. Na linha **Zoom, recarga e som**, clique no botão do som: o ícone muda na hora e o ponteiro passa a dizer **Ativar som da Conta N**. Clique de volta para o som voltar.
2. Na barra de cima, **Silenciar todas** silencia todas as contas ligadas de uma vez (os ícones das contas mudam).
3. Em **Ajustes > Contas**, abra o painel da conta: a caixa **som** mostra o mesmo estado.
4. Silencie uma conta e deixe o jogo fazer um barulho (por exemplo, deixe caçando e espere um evento com som). Se o ícone mudou mas o som continuou, abra **Ajustes > Registro de erros** e procure uma linha com "som"; me mande o que ela diz. Se o Windows recusar o silêncio no clique, a escolha volta sozinha e o motivo fica no registro.
5. **Som de verdade, com uma fonte que se repita (nova):** deixe uma conta produzir um som que você consiga provocar de novo (um evento do jogo que toque sempre) e anote a hora. Clique no **botão do som** dessa conta: o som para NA HORA? O ícone mudou e o ponteiro diz **Ativar som da Conta N**? Em **Ajustes > Contas**, a caixa **som** dela mostra o mesmo estado? Clique de volta: o som, o ícone e a caixa voltam? Se o ícone mudou mas o som não parou — ou o contrário — abra **Ajustes > Registro de erros** e procure uma linha com "som" ou "silêncio" (não aparecer linha nenhuma também é informação; me diga qual dos dois foi). Na barra de cima, **Silenciar todas** deve dar o mesmo efeito nas 4 contas, uma a uma, com a mesma fonte tocando. Feche e abra o programa: o que estava silenciado continua silenciado? E repita a fonte do começo depois de **Sair** de verdade (botão direito no ícone) e abrir de novo.

**As opções do Windows** (passo a passo na seção 8) funcionam, mas o efeito delas não aparece na tela onde a caixa está:
- **Impedir que o PC suspenda com o app aberto:** nada muda no programa; o computador é que não dorme.
- **Fechar = esconder na bandeja:** o efeito é o **ícone perto do relógio** e o X da janela esconder o programa (**Abrir janela** no ícone traz de volta).
- **Iniciar com o Windows:** você só vê na próxima entrada no Windows (ou em **Gerenciador de Tarefas > Aplicativos de inicialização**).
- **Modo econômico** e **Ocultar jogos ao minimizar a janela:** aparecem no **uso de CPU e memória** (o econômico só depois de fechar e abrir o programa).

### 9. Backup das configurações (novo)

O backup fica em **Ajustes > Backup** e usa o mesmo arquivo do app atual.

1. **Exportar:** escolha onde salvar (o nome sugerido vai para Downloads) e confira depois se o arquivo foi criado. Senhas, tokens, links de aviso e logins não entram no arquivo.
2. **Importar:** escolha um arquivo de backup. O app mostra os nomes do que vem do arquivo e do que fica como está. Clique em **Confirmar** em até 2 minutos. O app guarda as preferências atuais em `preferences.antes-do-backup.json` antes de gravar; se algo falhar, nada muda. Se o arquivo não trouxer nada do que volta, o app diz que nada muda aqui e não há **Confirmar**: nada é gravado.
3. **Reiniciar agora:** aparece depois de aplicar. O app fecha as contas, espera os cookies irem para o disco e abre de novo com o backup.
4. **O que volta:** aparência, barra lateral, coluna do foco, modo de visão, nomes, cores e ordem das contas, zoom, zoom ampliado e relatório mini. A ordem não é só posição: com contas fechadas, ela também decide qual conta aberta vem primeiro (e quem recebe o foco ou o recarregar quando a ativa não está lá). **O que não volta, de propósito:** todo o resto, como contas ligadas, número de contas, som, avisos, agendas, objetivos, atalhos, endereço do jogo, desempenho, privacidade, bandeja e início com o Windows. Isso fica exatamente como está neste computador, ligado ou desligado. No app atual, o mesmo arquivo traz tudo de volta. Um arquivo grande demais, quebrado, de versão mais nova ou com campo desconhecido é recusado sem mudar nada.


## O que ainda não existe

Isto **não é defeito**. O lugar aparece apagado ou com o aviso "Ainda não disponível nesta versão em Rust":
- **Toda automação do jogo** (ULTRA, Passe, caça e Torre), extensões e ações pelo celular: retirados de propósito, não são defeito. No jogo, o programa não clica, não compra, não vota e não troca de caça. Veja 7c.
- Atualização automática. Com o programa fechado, nenhum aviso sai.
- Nas lives no app (experimental), pegar o baú e o Daily da Kick, e trocar os pontos do canal por bônus do jogo. A leitura automática do botão Seguir foi removida (só o favorito manual conta como seguida), e a notificação com botão Trocar ainda não foi testada no Windows; se o botão não aparecer, use **Trocar sozinha e avisar**. A parte do Twitch farming e a ponte da Kick do app atual também não existem aqui.
- As partes que faltam da etapa 4: a opção **Liberar memória recarregando a conta** (os perfis e as prévias não a mencionam), abrir o jogo no navegador por conta e o modo estrito de sites configurável. O que esta versão já tem está no roteiro acima.
- **Copiar o relatório de problema** (Ajustes > Registro de erros): se o Windows recusar a cópia no último passo, a mensagem de erro aparece e a área de transferência pode ficar vazia; o texto que estava lá antes não é guardado nem devolvido.

Outras diferenças:
- **Liberar memória recarregando a conta** ainda não existe neste programa: a opção aparece apagada e nenhuma conta é recarregada por causa da memória. No app atual ela existe e vem ligada. Se uma conta ficar pesada, use o botão ↻ dela.
- Votação, downloads e links para outros sites ficam bloqueados.
- Arrastar e soltar não funciona, nem dentro do jogo.
- O botão de copiar do jogo pode não funcionar.
- Os atalhos de teclado só valem depois de clicar numa parte do programa fora do jogo.

## O que me mandar

- O login funcionou nas 4? Continuou depois de fechar e abrir?
- O nome de cada site bloqueado, se houve algum.
- Os números do jogo apareceram? Algum estava errado ou ficou em "—" com a conta caçando?
- Os avisos: qual não chegou, chegou repetido ou chegou na hora errada.
- O que estranhou nas telas. Foto ajuda, mas confira antes se ela não mostra e-mail ou outro dado seu.
- Os números de memória: o do rodapé e os dois do Gerenciador de Tarefas. O do rodapé fica perto do Gerenciador?
- Os relatórios de memória, com e sem a economia, e se as lives continuaram contando pontos.
- Bandeja: as medidas da seção 7, feitas com o programa à vista e escondido, e se as contas continuaram caçando e avisando escondidas.
- Sobrou algum botão de extensão, automação ou celular nas telas? (Não deve haver nenhum.)
- As opções do Windows: alguma não fez o que dizia? O ícone da bandeja apareceu? O app abriu sozinho depois de reiniciar o Windows?

**Nunca mande a pasta de dados, nem parte dela.** A pasta **PokeIdleMultiRust** guarda os seus logins: quem tiver uma cópia pode conseguir entrar nas suas contas.

## Como apagar tudo depois

1. Se quiser encerrar as sessões, saia das contas dentro do jogo, neste programa.
2. Feche o programa e espere uns 15 segundos.
3. Aperte **Windows+R**, cole `%LOCALAPPDATA%` e aperte Enter.
4. Apague a pasta **PokeIdleMultiRust**. Ali ficam os logins e as preferências deste programa.
5. Apague o **pokeidle-multi-rust.exe** e o arquivo que você baixou.
6. Se ligou **Iniciar com o Windows**, desligue a opção antes de apagar o programa. Se já apagou, aperte **Windows+R**, cole `reg delete HKCU\Software\Microsoft\Windows\CurrentVersion\Run /v PokeIdleMultiRust`, aperte Enter e confirme. Ali só há o caminho do programa e o argumento de início.
7. Se quiser, apague também o nome do programa nas notificações: aperte **Windows+R**, cole `reg delete HKCU\Software\Classes\AppUserModelId\PokeIdleMultiRust`, aperte Enter e confirme. Ali só há o nome, nenhum dado seu.

Cuidado para não apagar outra pasta: a do programa de verdade se chama **PokeIdleMulti** e fica em outro lugar. Fora da pasta dele, só ficam o nome do passo 7 e, se você tiver ligado, o início com o Windows do passo 6.
