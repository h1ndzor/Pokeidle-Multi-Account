# Gerar, instalar e testar uma versão no Windows

Uma **versão de teste é um pré-lançamento**. Pode ter bugs. Teste primeiro no seu PC ou numa máquina de teste. Troque `<versão>` pela versão a testar (ex.: a que está em `package.json`).

## Baixar o instalador pelo GitHub (sem PowerShell)

Enviar uma branch `build/...` ao GitHub também gera o instalador automaticamente.

1. No repositório, abra **Actions → Instalador Windows → Run workflow**. Escolha a branch com a versão `<versão>` e confirme em **Run workflow**. Se alguém já gerou o instalador, vá direto ao passo 2.
2. Abra a execução concluída com sucesso. No fim da página, em **Artifacts**, baixe **instalador-windows-<versão>** em até 14 dias e extraia o ZIP. Use **`PokeIdle Multi Setup <versão>.exe`**, não o instalador online.
3. Antes de abrir o EXE, se tiver o 7-Zip, clique nele com o botão direito e escolha **CRC SHA → SHA-256** (no Windows 11, talvez precise de **Mostrar mais opções**). Compare os 64 caracteres com o arquivo `.txt` e o resumo da execução no GitHub. Se não coincidirem, não instale.
4. Feche o app e instale por cima, com o mesmo usuário e na mesma pasta. Para voltar, antes de fechar a versão de teste escolha **Estável** em **Ajustes → Atualizações**, depois feche o app e rode o instalador completo da versão anterior, sem apagar os dados. Veja a seção 2 para voltar à estável anterior. Pule a seção 1: ela é só para gerar o instalador no próprio PC.

## 1. Gerar o instalador

1. No Windows x64, instale o **Node.js LTS** (inclui npm) se ainda não estiver instalado. Esta etapa precisa de internet. Quem só vai usar o instalador não precisa de Node.js nem de Git.
2. Extraia o ZIP em uma pasta **nova**, por exemplo `C:\pokeidle-<versão>`. Abra a pasta interna `pokeidle-multi-<versão>`, onde aparecem `package.json` e `electron-builder.config.cjs`. No Explorador, clique na barra de endereço, digite `powershell` e pressione Enter para abrir nessa pasta.
3. Rode os comandos abaixo, um por vez. Se o primeiro der erro, não rode o segundo; guarde a mensagem do PowerShell.

   ```powershell
   npm.cmd ci
   npm.cmd run dist
   ```

4. Nessa mesma pasta, abra **dist**. O instalador completo é **`PokeIdle Multi Setup <versão>.exe`**. O comando não publica nada. Não use `PokeIdle-Multi-Install.exe`: ele baixa a estável.

## 2. Instalar no PC do amigo

1. Copie só o instalador completo para um **pendrive**. No PC do amigo, execute o EXE e instale **por cima de uma versão anterior**, usando o mesmo local e usuário do Windows. O instalador tenta fechar a versão aberta; se pedir, escolha **Sair** no ícone da bandeja e continue. Não apague os dados do app: as contas e os logins ainda válidos são mantidos.
2. Se o **SmartScreen** avisar, não desative a proteção. Confirme quem gerou o EXE e compare o SHA-256 com o do original. No PowerShell, na pasta do EXE, use:

   ```powershell
   Get-FileHash -Algorithm SHA256 -LiteralPath '.\PokeIdle Multi Setup <versão>.exe'
   ```

   Só se a origem for conhecida e o hash inteiro coincidir, e se o Windows permitir, escolha **Mais informações → Executar assim mesmo**. Se o hash não bater, a origem for incerta ou o PC bloquear a execução por política, pare.
3. Abra o app e vá a **Ajustes → Sobre**. Confira **`<versão>`** e veja se as contas conhecidas continuam lá.
4. Para voltar, primeiro abra **Ajustes → Atualizações** e escolha **Estável**. Depois feche a versão de teste e reinstale a **estável anterior** pelo instalador completo indicado nas [releases oficiais](https://github.com/h1ndzor/Pokeidle-Multi-Account/releases). Se o instalador não aceitar voltar direto, desinstale a versão de teste e rode o instalador da estável anterior. A desinstalação padrão preserva os dados; não remova a pasta de dados. Ao abrir, confira a versão e os logins em **Ajustes → Sobre** e confira o canal de novo em **Ajustes → Atualizações**: se ficou **Beta**, escolha **Estável** outra vez. A escolha salva continua valendo depois de reinstalar; sem escolha salva, o canal acompanha a versão instalada. Mudar o canal não rebaixa a versão instalada: só deixa de oferecer versões de teste na próxima verificação. Se você importar um backup feito com **Beta**, confira o canal outra vez depois de reiniciar.

## 3. Checklist de teste manual no Windows

- [ ] Confira **`<versão>`** em Ajustes → Sobre, os quatro logins e o modo de quatro contas.
- [ ] Com quatro contas em caça, compare os jogos e as taxas após duas consultas (cerca de 40 s). Abra as contas **3 e 4** em Foco, volte à grade, mude a ordem e recolha o trilho: a conta certa deve continuar progredindo.
- [ ] No topo e no **Painel**, confira XP/h e Gold/h de cada conta: zero é **0**, sem leitura é **—**. Confira de novo com modo leve e economia, se usados.
- [ ] Em um perfil sem preferências anteriores, confira que não existe nenhuma opção de automação: nem Torre, Passe, ULTRA, Auto-hunt, extensões, agenda ou recarga automática.
- [ ] Em Ajustes → **Backup**, exporte as configurações; em **Registro de erros**, confira as linhas de origem “vigia” por número de conta. Se falhar, anote a hora, o modo e se o jogo parou ou só os números pararam.

- [ ] No Gerenciador de Tarefas → Detalhes, selecione “Working set (privado)” (não commit nem working set total). Some os KiB dos PIDs do app, inclusive GPU e utilitários, uma vez cada; divida por 1024. Com o jogo parado, compare ao total em MB da barra e do monitor após 20 segundos. Os instantes de coleta podem diferir.
- [ ] Em Ajustes → Desempenho, aplique um perfil e use Desfazer. Em Sobre, confira a versão e dispense Novidades se aparecer. Sem versão vista anterior, a primeira execução apenas marca a versão atual.

Para as opções novas da 1.1 (Lives no app, Auto hunt v2, modo estrito, ocultar jogos e aviso de live encerrada), siga o [checklist da 1.1](CHECKLIST-WINDOWS-1-1.md).

Se algo falhar, anote a **versão**, a **tela**, a **escala do Windows**, **o que você fez** em ordem, o que esperava e o que aconteceu. Tire um **print da janela inteira** (oculte dados pessoais antes de compartilhar). Se foi erro do instalador ou do PowerShell, inclua a mensagem completa.

## 4. Publicar um patch da beta (automático)

1. **Alpha:** na branch da beta, fora da `main`, avance para a próxima versão, por exemplo `<próxima-versão>` (no formato `1.0.0-beta.N`). Use `npm version <próxima-versão> --no-git-tag-version` para sincronizar `package.json` e `package-lock.json`. Adicione no topo de [ATUALIZACOES.md](../ATUALIZACOES.md) a seção `## <próxima-versão> — pré-lançamento` com pelo menos um item de lista (`- novidade`).
2. Rode `npm test`, faça o commit dos três arquivos e teste o instalador no Windows. Enviar uma branch `build/**` ou executar **Run workflow** só gera artefatos, sem publicar.
3. **Só com autorização para publicar**, no commit testado que contém este workflow, rode `git tag v<versão> HEAD` e `git push origin refs/tags/v<versão>`. Troque `<versão>` pelo número da versão em todos os passos. Não mova nem reutilize tags.
4. Confira **Actions → Instalador Windows** e **Releases**: selo **Pre-release**, nunca **Latest**. Os quatro anexos são o instalador completo (espaços viram hífens), seu `.blockmap`, seu `.sha256.txt` e `beta.yml` (o manifesto local `dist/latest.yml` renomeado). A última estável deve permanecer inalterada.

**No PC do amigo:** com o app instalado e desbloqueado, em **Ajustes → Atualizações**, escolha **Beta** e clique em **Verificar**. Se houver versão mais nova, o download é automático. Quando aparecer **Atualizar**, clique para reiniciar e instalar, ou escolha **Reiniciar agora** no painel.

**Para retirar:** em **Releases**, abra apenas o pré-lançamento afetado e volte-o a rascunho, se disponível, ou exclua a release. Isso não reverte cópias já baixadas ou instaladas. Publique a correção com número maior ou reinstale manualmente a versão anterior (seção 2). Antes de fechar a beta, escolha **Estável** em **Ajustes → Atualizações**; depois de reinstalar, confira o canal de novo.
