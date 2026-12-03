# PokeIdle Multi

Aplicativo para Windows que reúne **três ou quatro contas independentes do [PokeIdle](https://pokeidle.io)** na mesma janela, com login, zoom e áudio separados.

## Instalar

Baixe o [instalador online](https://github.com/h1ndzor/Pokeidle-Multi-Account/releases/latest/download/PokeIdle-Multi-Install.exe), execute e clique em **Baixar e instalar**. Ele busca a última versão estável. Depois abra o app e faça login em cada conta que deseja usar.

Disponível para Windows x64. Não precisa de Node.js para usar. O instalador ainda não possui assinatura digital.

O **instalador online** `PokeIdle-Multi-Install.exe` está disponível nas releases. Ao clicar em **Baixar e instalar**, ele busca a última versão estável no GitHub, mostra o progresso, verifica a integridade do download e abre a instalação normal. Você pode cancelar o download. Requer internet e .NET Framework 4.5 ou superior (incluído nas versões modernas do Windows). O arquivo inicial é pequeno, mas baixa o instalador completo; o tamanho do app instalado não muda.

## Como usar

- **Contas e grid:** clique no nome de uma conta para ampliá-la. Clique novamente no nome da conta ampliada ou em **Grid** para ver as quatro telas novamente. As outras contas continuam carregadas em segundo plano.
- **Zoom por visualização:** cada conta salva um zoom para o **grid** e outro para a **conta ampliada**. Ajuste com **−** e **+** no modo desejado; ao alternar, o valor é restaurado automaticamente. Clique no percentual para restaurar 100% apenas no modo atual. Os valores permanecem após reiniciar. Na migração, o zoom anterior fica no grid e o ampliado começa em 100%.
- **Áudio:** use **🔊 / 🔇** para silenciar ou ativar o som de cada conta. A escolha fica salva.
- **Recarregar:** clique em **↻** para atualizar apenas aquela conta. Dentro do jogo, **F5** também recarrega. Para atualizações do jogo, use **Ctrl+F5** ou **Shift+clique em ↻** para recarregar ignorando o cache.
- **Esconder a barra:** clique em **⌃** no canto superior direito para ganhar espaço. O botão flutuante **☰** mostra os controles novamente. Com uma conta ampliada e a barra escondida, o canto superior esquerdo tem uma área clicável de 36×36 pixels para voltar ao grid; ela fica transparente e revela o ícone ao passar o mouse ou receber foco.
- **Links e lives:** em **Configurações**, escolha o navegador de cada conta: padrão do Windows, Chrome, Edge, Firefox ou **No aplicativo**. Isso vale para links de nova aba/janela e links diretos da Twitch. O navegador externo usa seus próprios logins; **No aplicativo** substitui a página daquela conta pelo link.
- **Votação nas contas 2, 3 e 4:** o botão VOTE do jogo (IdleHub, `idlehub.io/votar/…`, e o antigo TopIdle) abre em um popup com a sessão da conta correspondente, preservando o nick enviado pelo jogo. O jogo permanece aberto. Faça login e vote manualmente; o popup fecha se o site solicitar, ou pelo **X**. O login Google pode bloquear navegadores embutidos; o login real com Google/Discord ainda precisa ser validado.
- **Lives da conta principal (Conta 1):** escolha **Padrão do Windows** ou um navegador instalado nas Configurações dessa conta. Os links da Twitch abrem nesse navegador.
- **Endereço do jogo:** em **Configurações**, edite o endereço e clique em **Abrir nas contas ativas** para navegar todas elas para a página escolhida.

Os logins são mantidos entre aberturas, enquanto forem válidos no site. Dados e preferências ficam em `%APPDATA%\PokeIdleMulti`; preserve essa pasta para manter as contas. Para continuar jogando, deixe o app aberto e o computador sem suspensão.

## Rotom Sniper

O app carrega a extensão **Rotom Sniper - Assistente PokéIdle** (sniper do Mercado da Comunidade com radar de Shiny, P5 e Nota) nas contas. Ele não distribui a extensão: usa a que está instalada no seu navegador.

1. Instale o Rotom Sniper pela Chrome Web Store no Chrome, Edge, Brave, Opera ou Vivaldi.
2. No app, abra **Configurações → Rotom Sniper → Importar do navegador**. O app copia a versão mais nova que encontrar, em qualquer perfil, e recarrega as contas marcadas. Se ela estiver em outro lugar (uma versão com ajustes seus, por exemplo), use **Escolher pasta…** e selecione a pasta com o `manifest.json`.
3. Clique em **🎯** na barra de uma conta (ou **Ctrl+Alt+S**, que abre a conta ampliada ou a última usada) para abrir o cockpit dela numa janela própria: regras, radar e liga/desliga. O sniper trabalha na página do jogo, com o cockpit aberto ou fechado.

- **Cada conta tem as próprias regras**, saldo e histórico, como em quatro navegadores separados. Para não configurar quatro vezes, use **Copiar regras e radar de** → **Copiar para as outras contas ativas**: as regras e o radar substituem os das outras contas e os contadores de compras começam do zero; liga/desliga, histórico e saldos não mudam.
- **Contas:** desmarque uma conta para tirar o Sniper só dela. Ligar ou desligar recarrega aquela conta.
- **Atualização:** com **Atualizar pelo navegador ao abrir o app** marcado, o app copia sozinho uma versão mais nova que o navegador tiver baixado. **Atualizar do navegador** faz isso na hora e recarrega as contas com o Sniper.
- **Remover** apaga a cópia do app. As regras de cada conta continuam guardadas e voltam se você importar de novo.

A cópia fica em `%APPDATA%\PokeIdleMulti\extensions\rotom-sniper`, sempre na mesma pasta: o Electron identifica a extensão pelo caminho, e é esse identificador que guarda as regras de cada conta entre atualizações. Não renomeie nem mova essa pasta.

No Chrome o cockpit abre pelo ícone da barra de ferramentas, que não existe dentro do app; por isso o botão 🎯. O Electron implementa só parte das APIs de extensão do Chrome: confira no jogo real se as compras manuais e a lista dos seus anúncios no cockpit respondem. As regras chegam à página pelo `chrome.storage`, que o Electron suporta.

A Wiki do jogo (**Automações → Automação de fora do jogo**) informa que os Termos de Uso permitem automações no jogo e no Mercado, com as mesmas regras de conduta, e que o servidor limita a taxa de ações por conta. O limite do jogo é de 4 contas por jogador.

## Monitor em retrato

A visão geral usa três colunas no modo de 3 contas e um grid 2×2 no modo de 4 contas. Em janelas de até 1100 pixels de largura útil, os controles das contas ficam em duas linhas; as configurações se reorganizam e têm rolagem vertical. A janela pode ser reduzida até 620×480 pixels lógicos (a escala do Windows altera a equivalência em pixels físicos).

O zoom de cada conta é preservado. Para ganhar mais área, esconda a barra ou amplie uma conta. A interface interna do PokeIdle continua dependendo da adaptação do próprio site; se necessário, ajuste o zoom do grid independentemente do ampliado.

## Contas, atalhos e alertas

Em **Configurações → Contas e atalhos → Quantidade de contas**, escolha **3 contas** ou **4 contas**. A escolha é salva. No modo de 3, a quarta página e seus popups são encerrados (a caça dessa conta para), seu controle fica oculto e as três telas ocupam toda a área do jogo em colunas verticais lado a lado. O login e as preferências são preservados. Voltar a 4 carrega a quarta conta novamente; as três primeiras não são recarregadas e mantêm suas escolhas individuais de ativação.

Em **Configurações → Contas e atalhos**, escolha um nome (até 24 caracteres) e uma cor para cada conta e clique em **Salvar**. Isso muda a identificação visual, sem trocar os cookies ou o login.

- **Ctrl+Alt+1 a 4:** ampliar a conta correspondente, se estiver ativa.
- **Ctrl+Alt+5:** voltar ao grid.
- **Ctrl+Alt+S:** abrir o cockpit do Rotom Sniper da conta ampliada (ou da última usada).
- Os atalhos funcionam com o app em foco, inclusive dentro da página do jogo e com a barra escondida.

Em **Alertas e recuperação**, ative ou desative notificações do Windows e a recuperação automática. As notificações começam ativadas; a recuperação começa desligada. Clique na notificação para abrir a conta afetada. A exibição depende das configurações de notificações do Windows.

O monitor detecta falhas de carregamento, respostas HTTP de erro, página sem responder, processo interrompido e rede indisponível informada pelo Windows (consulta local a cada 15 segundos). A conta fica destacada e o painel mostra o motivo. **Página carregada não significa caça ativa**: desconexões internas do jogo, login expirado, verificações humanas e caça parada sem erro do navegador ainda precisam de conferência manual.

Com recuperação ativada, falhas recuperáveis permitem até **3 recargas**, com esperas de **15, 30 e 60 segundos**. Não consome tentativas enquanto o Windows informa ausência de rede. Erros de certificado e HTTP 4xx não acionam recarga automática. O orçamento reinicia após 60 segundos sem falha depois de carregar, ou numa recarga manual. Desativar a conta encerra seu monitor. Uma ocorrência gera um aviso, evitando notificações repetidas a cada tentativa.

## Desempenho

**⚡ ULTRA** (barra de cima ou **Ctrl+Alt+U**) liga o **Modo ULTRA Economia do próprio jogo** em todas as contas ativas de uma vez: a tela de cada conta vira uma caixa com XP, Gold e drops, sem cena, chat nem animações, e a caça continua no servidor. É a opção que mais reduz CPU, GPU e memória. O botão mostra quantas contas estão em ULTRA (por exemplo, `4/4`); clique de novo para desligar em todas.

- Com a conta já no jogo, o app usa o interruptor do próprio jogo (Configurações → Desempenho → ULTRA). Se a conta ainda estiver carregando ou na tela de login, a escolha fica salva e o jogo liga o ULTRA ao entrar.
- Cada conta continua livre para sair pelo **Voltar ao jogo** da caixa do ULTRA. O app não religa sozinho; só age quando você usa o botão.
- O Rotom Sniper continua funcionando em ULTRA: ele trabalha na conexão do jogo, não na tela.

Em **Configurações → Desempenho**:

- **Modo econômico (experimental):** permite ao Electron reduzir animações e temporizadores nas páginas ocultas e ao minimizar. Começa desligado. Pode afetar caça, conexões e bônus; confira no jogo real antes de usar continuamente. No grid, as quatro páginas visíveis continuam trabalhando.
- **Contas ativas:** desmarque as contas que não precisa usar. Isso encerra as páginas e seus popups, liberando recursos; a caça dessas contas para. Cookies e preferências são mantidos. Reativar carrega o jogo novamente. A escolha permanece após reiniciar.
- **Impedir que o PC suspenda com o app aberto:** mantém o Windows acordado enquanto o app estiver aberto, para a caça continuar à noite. A tela ainda pode apagar. Começa desligado.
- **Fechar todos os popups de votação:** encerra as janelas auxiliares; termine a votação antes de usar.
- **Consumo:** CPU e RAM são atualizados a cada 3 segundos somente com o painel visível e o app não minimizado. A leitura por conta corresponde ao processo principal da página; o total inclui interface, GPU e demais processos. Memória compartilhada pode ser contada mais de uma vez; não equivale exatamente ao Gerenciador de Tarefas.

Além do ULTRA, o jogo tem o **Modo Economia** e o **Modo otimizado** nas próprias Configurações, que você pode ligar em cada conta. O app não liga a verificação ortográfica do navegador nas páginas do jogo, nos popups e no cockpit, o que evita carregar e baixar dicionários. Não há uma opção separada para congelar só a imagem mantendo toda a lógica: o modo econômico usa o mecanismo de redução de atividade do Electron.

A economia real depende do jogo e do computador. Testes automatizados verificam os controles e a preservação de sessões, não garantem continuidade da caça com temporizadores reduzidos.

## Atualizar o aplicativo

Abra **Configurações → Atualizações do aplicativo → Verificar**. Quando houver uma versão nova, clique em **Baixar versão nova** e depois em **Instalar e reiniciar**. A instalação fecha as quatro sessões e preserva os dados locais.

## Executar o código

Com Node.js LTS e npm instalados, abra um terminal na pasta do projeto:

```powershell
npm.cmd ci
npm.cmd start
```

`npm.cmd start` usa os mesmos dados do app instalado e não abre se ele já estiver aberto. Para rodar o código com o app instalado aberto, use `npm.cmd run start:dev`, que usa um perfil separado em `%APPDATA%\PokeIdleMulti-Dev` (com logins próprios). Na primeira execução o Electron baixa o binário automaticamente.

Use `npm.cmd test` para executar os testes e `npm.cmd run dist` para gerar o instalador Windows na pasta `dist/`. Detalhes de publicação estão em [ATUALIZACOES.md](ATUALIZACOES.md).

Para compilar o instalador online no Windows, use `npm.cmd run dist:online`. O resultado fica em `dist/PokeIdle-Multi-Install.exe`. Instruções de manutenção e testes estão em [installer/README.md](installer/README.md).

Este README será atualizado junto com as novas funcionalidades.
