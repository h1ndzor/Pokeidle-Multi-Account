# App de teste em Rust (para o Yuri)

Este é um programa **só para testar**. Ele não substitui o PokeIdle Multi. Serve para responder quatro perguntas:

1. Dá para entrar no jogo em 4 contas separadas?
2. O Rotom Sniper e a /hunt carregam e aparecem no jogo?
3. O jogo continua funcionando com a janela escondida?
4. Quanta memória ele gasta?

## Antes de começar

- Use o Windows 11 (ou o 10 atualizado).
- **Feche o PokeIdle Multi.** A mesma conta aberta em dois lugares pode derrubar uma delas.
- Tenha o Rotom Sniper e a /hunt instalados no Chrome, no Edge ou no Brave.
- **Não crie regra de compra no Rotom Sniper só para testar.** Este programa não compra nada, mas a extensão compra se você mandar.

## Onde baixar

Use **só o link da execução que eu te mandar**. Não escolha outra na lista do GitHub, nem a mais recente: ela pode ser de uma versão que ninguém revisou. Se você não recebeu o link, me peça antes de baixar.

1. Entre no GitHub com a sua conta e abra o link.
2. Confira o título no alto, **App de teste em Rust**, e o sinal verde.
3. No fim da página, em **Artifacts**, clique em **teste-rust-real**. O download fica disponível por 14 dias.
4. Clique com o botão direito no arquivo baixado e escolha **Extrair tudo**.

**Antes de abrir, confira se o arquivo é o certo:**

1. Abra a pasta extraída, clique na barra de endereço dela, escreva `powershell` e aperte Enter.
2. Na janela que abriu, cole `Get-FileHash teste-rust-real.exe` e aperte Enter.
3. Compare o código da coluna **Hash** com o SHA-256 que eu te mandei e com o que aparece na página da execução. Os três precisam ser iguais.
4. Se algum for diferente, **não abra** o programa e me conte.

Tudo igual? Abra **teste-rust-real.exe**.

O Windows pode mostrar "O Windows protegeu o computador", porque o programa não tem assinatura paga. Só continue se você baixou pelo caminho acima: clique em **Mais informações** e em **Executar assim mesmo**.

Não apareceu "Executar assim mesmo"? No Windows 11, o **Controle Inteligente de Aplicativos** pode barrar o programa de vez. Nesse caso, pare aqui e me conte. **Não desligue essa proteção**: em muitos computadores ela não volta a ligar sem reinstalar o Windows.

## Passo a passo

### 1. Entrar nas contas
1. O programa abre o jogo em 4 quadros.
2. No menu, vá em **Contas > Conta 1 > Ver só esta conta** e faça o login. Repita com as contas 2, 3 e 4.
3. Volte com **Contas > Ver as 4 juntas**.
4. Confira se cada quadro mostra a conta certa.
5. Feche o programa no X, **espere uns 10 segundos**, abra de novo e veja se as 4 continuam dentro do jogo. Ele ainda está gravando os logins depois que a janela some. Se você abrir antes, a janela pode demorar uns 20 segundos para aparecer.

**Tentou arrastar um item no jogo e ele não foi?** Não é defeito: arrastar e soltar dentro da página não funciona neste app de teste. A proteção que recusa arquivos de fora fica sempre ligada e para isso também. Cliques e digitação continuam normais.

**A página do login não andou?** O programa só abre o jogo e as páginas de login que conhece. Se o login passar por outro site, ele bloqueia e avisa: aparece uma mensagem com o nome do site, e o nome fica no alto da janela por uns 2 minutos. Me mande **só esse nome** (por exemplo, `id.kick.com`). Se ele tiver o seu nome ou apelido no meio, troque essa parte por "xxx". Não é erro seu, e não há como liberar por aí. A lista completa fica em **Ajuda > Ver sites bloqueados**.

**Apareceu uma mensagem de erro na página?** O Google pode recusar o login dentro de programas. Isso também é uma resposta: anote a mensagem.

### 2. Carregar as extensões
O programa só aceita extensão **instalada pela loja** no Chrome, Edge, Brave, Vivaldi ou Opera. Pasta baixada da internet é recusada.

1. Vá em **Extensões > Escolher a pasta do Rotom Sniper**.
2. A janela já abre na pasta de extensões do navegador, se ela existir. Clique em **Selecionar pasta**. O programa procura a extensão certa ali dentro.
3. O programa mostra o nome, a versão, os sites e as permissões da extensão. Leia e clique em **OK** para instalar. Se algo parecer estranho, clique em **Cancelar** e me mande uma foto da tela. Antes de enviar, **corte a linha "Pasta"**: ela pode mostrar o seu nome de usuário do Windows.
4. Faça o mesmo em **Escolher a pasta da /hunt**.
5. Veja se as duas aparecem dentro do jogo, como no navegador.
6. Abra **Contas > Conta 1 > Abrir o painel do Rotom Sniper**.

Não achou a extensão? Se você usa outro perfil do Chrome, a pasta se chama **Profile 1** (ou 2, 3…) em vez de **Default**. O caminho é `%LOCALAPPDATA%\Google\Chrome\User Data\Profile 1\Extensions`. Copie e cole na barra de endereço da janela de escolha.

### 3. Testar com a janela escondida
1. Deixe as 4 contas dentro do jogo.
2. Primeiro faça o ensaio: **Testes > Esconder por 2 minutos**.
3. Depois faça a prova: **Testes > Esconder por 10 minutos** (ou 30).
4. Não minimize no primeiro minuto. A janela some e volta sozinha com o resultado de cada conta.
5. Não deixe o computador dormir durante o teste.

Precisa da janela antes da hora? Abra o **teste-rust-real.exe** de novo e ela volta. Nesse caso, o teste não vale como prova.

Depois do teste, olhe também o jogo: a caça andou? Alguma conta caiu? O programa só conta mensagens do jogo, então o resultado dele é um bom sinal, não uma certeza.

### 4. Comparar a memória
1. Com as 4 contas no jogo há uns 10 minutos, use **Testes > Medir a memória agora** e anote o valor "em uso".
2. Feche este programa e abra o PokeIdle Multi com as mesmas 4 contas, também por uns 10 minutos.
3. Abra o Gerenciador de Tarefas (Ctrl+Shift+Esc) e anote a memória do grupo **PokeIdle Multi**.

Os dois números são parecidos no jeito de medir, mas não idênticos. Diferença pequena não quer dizer nada.

## O que me mandar

- O login funcionou nas 4? Continuou depois de fechar e abrir?
- As duas extensões apareceram? O painel do Rotom Sniper abriu?
- O arquivo do teste de 10 ou 30 minutos: **Testes > Abrir a pasta dos relatórios**.
- Os dois números de memória.

**Envie só o arquivo do teste, nunca a pasta inteira.** A pasta **PokeIdleMultiTesteRust** guarda os seus logins: quem tiver uma cópia dela pode conseguir entrar nas suas contas.

**Leia o arquivo antes de enviar.** Ele é curto e abre no Bloco de Notas. Alguns sites põem o nome da pessoa no próprio endereço (como `seunome.site.com`), e nomes de site bloqueado aparecem ali. Se vir o seu, apague essa linha.

O relatório tem só números, versões e nomes de site. O programa não põe ali senha, cookie, conversa nem endereço completo.

## Como apagar tudo depois

1. Se quiser encerrar as sessões, saia das contas dentro do jogo, neste programa.
2. Feche o programa e espere uns 10 segundos.
3. Aperte **Windows+R**, cole `%LOCALAPPDATA%` e aperte Enter.
4. Apague a pasta **PokeIdleMultiTesteRust**. Ali ficam os logins, as cópias das extensões e os relatórios deste teste.
5. Apague o **teste-rust-real.exe** e o arquivo que você baixou.

Cuidado para não apagar outra pasta: a do app de verdade se chama **PokeIdleMulti** e fica em outro lugar. Este programa não instala nada e não abre junto com o Windows.

## O que o programa NÃO faz

- Não clica, não caça, não compra, não vota e não envia nada ao jogo por conta própria.
- Não lê, não copia e não muda os dados do PokeIdle Multi. Por isso você precisa fazer login de novo.
- Não leva você para outros sites: cada conta só abre o jogo e as páginas de login do Google, Discord, Twitch e Kick. O resto é bloqueado, inclusive votação e downloads. Como em qualquer navegador, a página do jogo ainda pode carregar pedaços de outros sites dentro dela, como imagens e quadros.
- Não deixa as páginas usarem câmera, microfone, localização nem notificações.
- Não aceita nada arrastado de fora para dentro das contas ou dos painéis.
- **Não deixa arrastar e soltar itens dentro da página**, nem no jogo nem nos painéis. É o preço da proteção acima, e vale só para este app de teste.
- **Não controla o que as extensões fazem.** Elas têm aqui os mesmos poderes que têm no navegador, inclusive sobre a conta logada, e podem falar com outros sites.
- Não guarda senha e não anota cookies nem endereços completos.
- Usa a proteção da Microsoft contra sites falsos (SmartScreen), ligada como no Edge. Para isso, o Windows pode consultar a Microsoft sobre os endereços abertos.
- Não tem as funções do PokeIdle Multi: avisos, Torre, estoque, modo leve, atualizações e acesso pelo celular.

---

## Para quem mexe no código

- `nucleo/`: regras puras com testes, rodam em qualquer sistema (`cargo test --locked`). `jsurl.rs`, `site_policy.rs` e `url_policy.rs` vêm de `exp/rust-nucleo-regras` (2bcab3d), com a mesma fixture congelada do JS. `extensao.rs` porta `src/extension-check.js` e a cópia de `src/rotom-sniper.js`.
- `app/`: Tauri 2.13.1 + WebView2, só Windows. Um perfil do WebView2 por conta. Não há página própria nem comandos do Tauri; tudo é menu nativo.
- `ci/autoteste.ps1`: roda `teste-rust-real.exe --autoteste <saída> <extensão sintética>`. Nesse modo o jogo nunca abre e os dados ficam na pasta de saída. `--autoteste-segunda <saída>` faz só a parte da trava de uma segunda abertura.
- `.github/workflows/rust-real.yml`: só em push de `exp/rust-real*`. O `.exe` só vira artefato se a conferência passar.
- Diferenças para o app atual: extensão só da pasta de um navegador conhecido; SmartScreen ligado; navegação sempre no modo estrito; votação bloqueada; **todas** as permissões negadas (o WebView2 não tem um pedido separado para "copiar texto do jogo"); endereço com alguns caracteres raros é recusado mesmo quando o JS aceita.
- As contas usam o protocolo DevTools por chamada interna, sem porta. O app pede só os avisos de mensagem de WebSocket e soma quantas passaram, sem ler o conteúdo.
- `window.close()`: o wry destrói o quadro da conta ao receber esse pedido. `sistema::proteger_quadro` faz o Windows recusar a destruição (gancho `WH_CBT` só na thread da janela).
- Arrastar e soltar: o WebView2 recusa tudo (`AllowExternalDrop` desligado e relido nas contas e nos painéis; se não desligar, a página não abre). A trava nunca abre no uso normal, por decisão do dono, e por isso o arraste dentro da página também não é oferecido. Só o autoteste a abre, na página sintética, para o arraste de controle. A CI exige que o arquivo de fora não chegue; sobre o arraste interno, ela só informa. As travas de navegação **não** cobririam esse caso: uma página pode ler um arquivo solto nela sem mudar de endereço.
- Provas da CI: quem julga é `nucleo/src/prova.rs`. Só há aprovação com evidência positiva; silêncio, falha de comunicação ou leitura que não veio viram "não confirmado", e o `.exe` não é publicado. `node --test experimentos/rust-real/ci/extensao.test.cjs` testa os scripts da extensão sintética em qualquer sistema. `PWSH=<caminho do pwsh> node --test experimentos/rust-real/ci/autoteste.test.cjs` testa o `autoteste.ps1` fora do Windows, com um programa falso e a trava de verdade.
- Cada conferência reprovada ou não confirmada sai como anotação da execução, legível sem login: a primeira traz a lista completa, as outras trazem os detalhes.
- Limite conhecido: políticas do Windows (registro) podem acrescentar argumentos ao WebView2 e o app não as desfaz. Variáveis de ambiente `WEBVIEW2_*` são ignoradas.
