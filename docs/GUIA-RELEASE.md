# Gerar e distribuir a 1.0.0-beta.2 no Windows

Esta beta pode ter bugs. Use uma máquina de teste ou VM Windows x64, com Git, Node.js LTS e npm para gerar o instalador. Quem só vai instalar não precisa de Node.js.

## 1. Gerar o instalador

No PowerShell, na pasta de uma cópia do repositório que já tenha a branch e o commit da beta:

```powershell
git switch release/1.0.0-beta
git status -sb
git log -1 --oneline
npm.cmd ci
npm.cmd test
npm.cmd run dist
```

Antes de rodar o npm, confirme que a branch é a correta, que o commit é o de fechamento da beta e que não há alterações locais. Confirme a versão `1.0.0-beta.2` no `package.json`. Só prossiga se os testes e o build passarem.

- O script `dist` chama o Electron Builder com `electron-builder.config.cjs`, alvo **NSIS x64** e `--publish never`. Não publica nada.
- O instalador completo sai em `dist/PokeIdle Multi Setup 1.0.0-beta.2.exe`. Confira que o nome tem o sufixo `-beta.2` e que o arquivo é desta compilação, não sobra de outra versão. O build também gera arquivos para atualização (blockmap e manifesto); não misture esses arquivos com os de outra compilação ou com os da estável.
- Não há script específico de beta nem de publicação. `npm.cmd run pack` só gera o app descompactado; `npm.cmd run dist:online` gera um instalador que busca a última **estável**, não a beta.
- O instalador não tem assinatura digital configurada; o Windows pode mostrar um alerta. Valide a origem antes de executar e não desative proteções do sistema.

## 2. Testar no Windows

Instale pelo EXE completo numa máquina de teste ou VM. Use uma instalação estável separada para o último item.

- [ ] **Trilho e teclado:** recolha e expanda o trilho; navegue com **Tab** e com as setas para cima e para baixo. Abra um painel e confirme que **Esc** fecha.
- [ ] **Início:** confira o pulso das contas, o monitor de CPU e memória e os avisos recentes. Clique no nome de uma conta para ampliá-la.
- [ ] **Configurações:** confira os cinco grupos e as informações em **Aplicativo → Sobre**. Com dados de teste, confira que uma ação de remoção só apaga no segundo clique.
- [ ] **Barra de status:** confira CPU e memória. Abra o **Relatório flutuante** na barra, confirme que fica por cima de outras janelas e clique numa conta para ampliá-la. Feche o relatório e confira que inicia fechado ao reabrir o app.
- [ ] **Largura mínima:** com o trilho expandido, reduza a janela até a largura mínima. Confira que o trilho recolhe sozinho, os controles da barra de cima continuam acessíveis e os textos da barra de status continuam legíveis.
- [ ] **Modo leve:** começa desligado. Ligue em **Configurações → Desempenho** e veja se os cartões têm números legíveis e se um clique muda a conta em foco. Em **Por conta**, marque **Manter o jogo aberto no modo leve** e confira que a conta marcada continua visível fora de foco.
- [ ] **Grid / Colunas / Foco:** alterne na barra; confira a grade, as contas lado a lado e a conta ampliada. Volte ao Grid e verifique que as contas continuam funcionando.
- [ ] **Atividade:** confira os avisos separados por dia, teste os filtros e veja se o contador de novidades atualiza ao abrir a tela.
- [ ] **Objetivos:** alterne entre diários e semanais, crie e marque uma tarefa própria e confira o progresso e a virada semanal de sábado para domingo (00:00 em Brasília). Se puder testar na última hora antes da meia-noite de Brasília, confira o lembrete de uma tarefa própria pendente (semanal na noite de sábado).
- [ ] **Bandeja:** confirme que **Fechar = esconder na bandeja** começa desligada. Ligue em **Desempenho**; feche a janela e confirme que o app continua rodando. No ícone perto do relógio, teste **Abrir** e depois **Sair**; este último deve encerrar o app.
- [ ] **Iniciar com o Windows:** confirme que começa desligado; ligue, reinicie e confira (com e sem bandeja). Desligue e confirme que o app não inicia sozinho.
- [ ] **Notificação de teste:** em **Configurações → Alertas**, clique em **Testar notificação** e confirme que o Windows mostra o aviso.
- [ ] **Recarga:** em **Desempenho**, confira os intervalos de **30 min** a **24 h** e a opção **nunca** para o agendamento. Teste o agendamento com uma conta ampliada: ela deve esperar sair do foco, sem bloquear as demais contas elegíveis.
- [ ] **Atualização silenciosa (depois da publicação autorizada):** numa instalação separada da estável, abra **Configurações → Atualizações → Verificar**. A beta não deve ser oferecida, baixada nem instalada ao fechar e reabrir. Se houver uma estável mais nova, ela pode ser oferecida normalmente.

## 3. Publicar manualmente como PRÉ-LANÇAMENTO

Faça isso só quando a publicação estiver autorizada e os testes locais passarem. O commit exato usado no build precisa já estar disponível no GitHub para a tag apontar para ele. Se o commit ainda estiver só no computador, aguarde o envio autorizado da branch; não use a `main` nem outro commit no lugar.

1. No repositório [h1ndzor/Pokeidle-Multi-Account](https://github.com/h1ndzor/Pokeidle-Multi-Account/releases), abra **Releases → Draft a new release**.
2. Use a tag `v1.0.0-beta.2` no commit do build. Se for criar a tag pela tela usando a branch `release/1.0.0-beta` como alvo, confirme que a ponta remota ainda é esse mesmo commit.
3. Use o título **1.0.0-beta.2** e copie as notas de [ATUALIZACOES.md](../ATUALIZACOES.md). Anexe o instalador **completo** desta compilação. Para a beta manual, basta o EXE: não anexe o instalador online nem use o manifesto ou o blockmap da beta no canal estável.
4. Marque **Set as a pre-release** antes de clicar em **Publish release**. Não publique como release normal nem substitua os arquivos da estável.
5. Depois, confirme na página da release o selo **Pre-release**, a tag e o EXE certo. Confira se o [link da última versão estável](https://github.com/h1ndzor/Pokeidle-Multi-Account/releases/latest) continua apontando para uma versão estável e faça o teste de atualização silenciosa do checklist. Compartilhe com os testadores o link da página da beta, não o link do instalador online.

A beta é instalada à mão. O atualizador não busca outras prévias (nem a partir da própria beta); ele continua podendo oferecer uma estável mais nova.

## Instalar no computador de outra pessoa

1. Copie o instalador completo `PokeIdle Multi Setup 1.0.0-beta.2.exe` pelo meio que preferir. Não use o instalador online para a beta.
2. O Windows pode alertar porque o EXE não é assinado. Confirme a origem com quem gerou o arquivo e peça o SHA-256 por um canal confiável. No PowerShell, na pasta do EXE, rode `Get-FileHash -Algorithm SHA256 -LiteralPath '.\PokeIdle Multi Setup 1.0.0-beta.2.exe'` e compare o valor inteiro com o recebido. Se não coincidir ou se a origem for incerta, não execute. Não desligue as proteções do Windows: o hash não substitui a assinatura.
3. As opções novas começam desligadas. Para voltar à versão estável, desinstale a beta e instale a estável pelo canal oficial. A desinstalação preserva os dados e as preferências do app.
