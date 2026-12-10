# Beta 3: gerar, instalar e testar no Windows

A **1.0.0-beta.3 é um pré-lançamento**. Pode ter bugs. Teste primeiro no seu PC ou numa máquina de teste.

## 1. Gerar o instalador

1. No Windows x64, instale o **Node.js LTS** (inclui npm) se ainda não estiver instalado. Esta etapa precisa de internet. Quem só vai usar o instalador não precisa de Node.js nem de Git.
2. Extraia o ZIP em uma pasta **nova**, por exemplo `C:\beta3`. Abra a pasta interna `pokeidle-multi-1.0.0-beta.3`, onde aparecem `package.json` e `electron-builder.config.cjs`. No Explorador, clique na barra de endereço, digite `powershell` e pressione Enter para abrir nessa pasta.
3. Rode os comandos abaixo, um por vez. Se o primeiro der erro, não rode o segundo; guarde a mensagem do PowerShell.

   ```powershell
   npm.cmd ci
   npm.cmd run dist
   ```

4. Nessa mesma pasta, abra **dist**. O instalador completo é **`PokeIdle Multi Setup 1.0.0-beta.3.exe`**. O comando não publica nada. Não use `PokeIdle-Multi-Install.exe`: ele baixa a estável.

## 2. Instalar no PC do amigo

1. Copie só o instalador completo para um **pendrive**. No PC do amigo, execute o EXE e instale **por cima da estável**, usando o mesmo local e usuário do Windows. O instalador tenta fechar a versão aberta; se pedir, escolha **Sair** no ícone da bandeja e continue. Não apague os dados do app: as contas e os logins ainda válidos são mantidos.
2. Se o **SmartScreen** avisar, não desative a proteção. Confirme quem gerou o EXE e compare o SHA-256 com o do original. No PowerShell, na pasta do EXE, use:

   ```powershell
   Get-FileHash -Algorithm SHA256 -LiteralPath '.\PokeIdle Multi Setup 1.0.0-beta.3.exe'
   ```

   Só se a origem for conhecida e o hash inteiro coincidir, e se o Windows permitir, escolha **Mais informações → Executar assim mesmo**. Se o hash não bater, a origem for incerta ou o PC bloquear a execução por política, pare.
3. Abra o app e vá a **Configurações → Sobre** (na beta, o botão de Configurações no trilho se chama **Ajustes**). Confira **1.0.0-beta.3** e veja se as contas conhecidas continuam lá.
4. Para voltar, feche a beta e reinstale a **estável 0.4.7** pelo [instalador completo da release oficial](https://github.com/h1ndzor/Pokeidle-Multi-Account/releases/tag/v0.4.7). Se o instalador não aceitar voltar direto, desinstale a beta e rode o instalador da 0.4.7. A desinstalação padrão preserva os dados; não remova a pasta de dados. Confira a versão e os logins ao abrir.

## 3. Checklist de teste manual no Windows

- [ ] Abra o app. Confirme a versão em Ajustes → Sobre e confira se os jogos e logins aparecem.
- [ ] Recolha e expanda o trilho. Se estiver em janela estreita, aumente a largura para poder expandir.
- [ ] Em Contas, teste **Grid**, **Colunas** e **Foco**. No Foco, recolha e reabra a coluna direita pela seta e por **Ctrl+Alt+J**. Confira se a escolha fica salva ao reabrir o app.
- [ ] Na engrenagem de **cada conta**, renomeie, ajuste o zoom, ligue e desligue o mudo e recarregue. Confira se só a conta certa muda.
- [ ] Em Grid ou Colunas, teste o cartão de problema: provoque uma falha da página que mostra o jogo (sem desligar a conta nos Ajustes) ou desligue temporariamente a rede e aguarde a detecção. Confira **Recarregar** e **Abrir no navegador**. Religue a rede e confira o retorno do jogo.
- [ ] No **Painel**, confira se problemas vêm primeiro, se CPU/RAM, objetivos e avisos aparecem e se as ações por conta funcionam.
- [ ] Abra cada página do trilho: **Painel, Contas, Objetivos, Atividade, Farming, Automação e Ajustes**. Em cada página fora de Contas, pressione **Esc** para voltar aos jogos.
- [ ] Troque entre **Gelo, Brasa e Névoa** em **Ajustes → Desempenho → Paleta** (local provisório).
- [ ] Ligue **Fechar = esconder na bandeja** em Desempenho. Feche a janela, use **Abrir** no ícone perto do relógio e confirme que as contas continuam rodando. Teste **Sair**.
- [ ] Abra e feche o **Relatório flutuante** pelo trilho e pela barra inferior. Confira que fica por cima e que clicar numa conta a amplia.
- [ ] Repita com a escala do Windows em **100%** e **150%**. Confira textos, botões e coluna direita em janela grande e estreita.
- [ ] Em todas as áreas, use **Tab** para chegar aos controles e **Enter** para acioná-los. Confira se o foco fica visível e não fica preso.

Se algo falhar, anote a **versão**, a **tela**, a **escala do Windows**, **o que você fez** em ordem, o que esperava e o que aconteceu. Tire um **print da janela inteira** (oculte dados pessoais antes de compartilhar). Se foi erro do instalador ou do PowerShell, inclua a mensagem completa.

## 4. Se for publicar no GitHub

Só publique quando autorizado e depois dos testes. Crie a tag `v1.0.0-beta.3` no commit exato usado para gerar o instalador, já disponível no GitHub. Anexe o EXE completo e use as notas de [ATUALIZACOES.md](../ATUALIZACOES.md). **Marque “Set as a pre-release” (PRÉ-LANÇAMENTO)** e confira o selo depois de publicar. Não substitua os arquivos da estável e não anexe o instalador online, o manifesto ou o blockmap da beta. Confira se o link da última versão e o atualizador da estável não oferecem a beta.
