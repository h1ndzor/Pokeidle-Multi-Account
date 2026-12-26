# PokeIdle Multi em Rust, etapas 1 a 3 (para o Yuri testar)

Este é o começo do novo PokeIdle Multi. Ele **ainda não substitui** o programa que você usa. O teste responde seis perguntas:

1. Dá para entrar no jogo nas 4 contas, cada uma separada?
2. Os logins continuam depois de fechar e abrir?
3. As telas e os botões funcionam como você espera?
4. Os números do jogo aparecem e batem com os do programa atual?
5. Os avisos chegam, no Windows e no celular?
6. Quanta memória ele gasta?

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

**Tentar recuperar automaticamente** vem desligado. Ligado, o programa recarrega sozinho a página que falhou, até 3 vezes. Ele não clica em nada dentro do jogo.

### 6. Senha do programa (se quiser)
Em **Ajustes > Bloqueio**. Invente uma senha só para o teste, com pelo menos 6 caracteres.
1. Salve a senha e clique em **Bloquear agora**. As contas somem e o som para? Só a tela da senha aparece?
2. Digite uma senha errada. Ela é recusada e pede para esperar. Depois digite a certa: tudo volta como estava?
3. Trave de novo e aumente a janela arrastando a borda. Alguma conta aparece, mesmo por um instante?
4. Feche e abra o programa. Ele abre pedindo a senha?
5. Clique em **Testar** nas notificações do Windows e trave em seguida. O aviso some da tela e da central do Windows (Win+N)?
6. Ponha **5 minutos** sem mexer, coloque o computador para dormir por uns 10 minutos e acorde-o. O programa está travado?
7. Se o alto da janela disser **BLOQUEIO INCOMPLETO** por mais de alguns segundos, me avise e diga o que estava aberto.
8. No fim, digite a senha atual e clique em **Remover senha**.

As contas continuam jogando com o programa travado. Se esquecer a senha, me chame antes de apagar qualquer coisa.

### 7. Medir a memória
1. Deixe as 4 contas no jogo por uns 10 minutos.
2. Anote a **RAM** que aparece no rodapé do programa.
3. Abra o Gerenciador de Tarefas (Ctrl+Shift+Esc) e anote a memória do grupo **PokeIdle Multi em Rust** ou **pokeidle-multi-rust**. Se houver itens **WebView2** separados com esse nome, some.
4. Feche este programa, abra o PokeIdle Multi com as mesmas contas por uns 10 minutos e anote a memória dele também.

Se o rodapé mostrar **CPU —**, o Windows não deixou medir algum processo naquele momento. Não quer dizer 0%.

Os números servem para comparar por alto. Diferença pequena não quer dizer nada.

## O que ainda não existe

Isto **não é defeito**. O lugar aparece apagado ou com o aviso "Ainda não disponível nesta versão em Rust":
- **Toda automação**: ULTRA, Passe, caça e Torre. O programa não clica, não compra, não vota e não troca de caça.
- Avisos do Rotom Sniper, da Kick, do Passe e da Torre automática. Eles aparecem apagados em Alertas, ou só chegam junto com essas partes.
- Extensões, como o Rotom Sniper e a /hunt.
- Lives dentro do programa, acesso pelo celular, backup, bandeja e atualização automática. Com o programa fechado, nenhum aviso sai.

Outras diferenças:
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

**Nunca mande a pasta de dados, nem parte dela.** A pasta **PokeIdleMultiRust** guarda os seus logins: quem tiver uma cópia pode conseguir entrar nas suas contas.

## Como apagar tudo depois

1. Se quiser encerrar as sessões, saia das contas dentro do jogo, neste programa.
2. Feche o programa e espere uns 15 segundos.
3. Aperte **Windows+R**, cole `%LOCALAPPDATA%` e aperte Enter.
4. Apague a pasta **PokeIdleMultiRust**. Ali ficam os logins e as preferências deste programa.
5. Apague o **pokeidle-multi-rust.exe** e o arquivo que você baixou.
6. Se quiser, apague também o nome do programa nas notificações: aperte **Windows+R**, cole `reg delete HKCU\Software\Classes\AppUserModelId\PokeIdleMultiRust`, aperte Enter e confirme. Ali só há o nome, nenhum dado seu.

Cuidado para não apagar outra pasta: a do programa de verdade se chama **PokeIdleMulti** e fica em outro lugar. Este programa não abre junto com o Windows. Fora da pasta dele, só fica o nome do passo 6.
