# Ver o PokeIdle pelo celular — guia simples

Este guia é para quem nunca configurou nada parecido. Ele mostra, passo a passo,
como **ver** o painel do PokeIdle no celular, com o PC perto de você.

> **Importante:** por padrão, o celular só **olha** (o acesso é **somente
> leitura**). A beta 1.4 tem uma chave opcional, **Permitir ações pelo
> celular**, em **Ajustes → Celular**; ela vem **desligada** e, mesmo ligada,
> a página do celular ainda **não tem botões de ação**: a interface não
> oferece ações sobre o jogo nem sobre os avisos do PC. O PC precisa ficar
> **ligado** e com o aplicativo **desbloqueado** (com a senha colocada).
> O acesso funciona pela sua rede privada do **Tailscale** — não abra portas no
> roteador e **não use o Funnel** (isso publicaria o painel na internet).

Exemplos deste guia usam nomes fictícios, como `https://meu-pc.tailnet-exemplo.ts.net`.
Use sempre os nomes **reais** que o seu Tailscale mostrar.

---

## O que você vai precisar

- O PC com a beta 1.4 do PokeIdle instalada (1.4.0-beta.1).
- Um celular (Android ou iPhone) e o mesmo computador por perto.
- Uns 15 minutos.

---

## Passo 1 — Instalar o Tailscale no PC e no celular

1. No PC, instale o Tailscale oficial: https://tailscale.com/download
2. No celular, instale o aplicativo do Tailscale (loja de aplicativos).
3. Entre na **mesma rede privada (tailnet)** nos dois aparelhos. Em rede
   administrada por outra pessoa, use as contas que o administrador autorizou.
4. No celular, aceite o aviso de conexão VPN.

**O que você deve ver:** no site do Tailscale (console), em **Machines**, os
dois aparelhos aparecem conectados na mesma rede. Em rede administrada, peça
ao administrador para confirmar que os dois aparelhos estão associados a ela.

> ⚠️ **Antes de emitir certificados (passo 2):** no console do Tailscale, dê ao
> PC um nome neutro (exemplo: `painel`) e **confira também o nome da sua rede**
> (a "tailnet"). O nome completo — máquina **e** rede — aparece em registros
> públicos de certificados. Não use seu nome ou e-mail em nenhum dos dois.

---

## Passo 2 — Ligar duas opções no site do Tailscale (uma vez só)

No console do Tailscale, na aba **DNS**:

1. Ative **MagicDNS** (para achar o PC pelo nome).
2. Ative **HTTPS Certificates** (para a conexão segura funcionar).

**O que você deve ver:** os dois interruptores ligados. No celular, mantenha a
opção de DNS do Tailscale ativa.

> ⚠️ **Nunca aceite ativar o Funnel.** Ele publica o serviço na internet.

Peça ao administrador da rede para permitir **apenas** o celular → PC na porta
TCP 443 (detalhes técnicos em [MOBILE-SETUP.md](MOBILE-SETUP.md)). Se não dá
para garantir isso, **pare aqui**.

> ⚠️ **Estar na rede privada não quer dizer que só você entra.** As permissões
> do Tailscale se **somam**: uma regra antiga ou muito ampla (inclusive a
> padrão, que libera todo mundo) pode continuar deixando outros aparelhos
> chegarem ao PC. Peça ao administrador para **testar** a regra nova e, antes
> do pareamento, conferir que **outro aparelho** da rede **não abre** a página
> (passo 5). Se outro aparelho abrir, **pare** e chame o administrador.

---

## Passo 3 — Ligar o acesso pelo celular no PC

1. No PokeIdle, configure a **senha do aplicativo** e desbloqueie.
2. Vá em **Ajustes → Celular** e toque em **Verificar Tailscale** (pode demorar
   uns segundos).

**O que você deve ver:** a verificação diz se está tudo certo (instalado,
conectado, MagicDNS, HTTPS, sem Funnel, porta 443 livre).

3. Confira a **origem sugerida** (exemplo:
   `https://meu-pc.tailnet-exemplo.ts.net`, **sem barra no final**) contra o
   **nome completo do PC** na lista **Machines** do console do Tailscale. Os
   dois têm de ser **iguais**. Se aparecer um nome **desconhecido**, **não
   prossiga**. Estava igual? Toque em **Usar este endereço**.
4. Toque em **Ligar acesso pelo celular** e confirme no PC.
5. **Verifique de novo** (botão **Verificar Tailscale**) **antes de copiar** o
   comando do passo 4.

**O que você deve ver:** o acesso aparece como **ligado**, e o app mostra um
comando do Tailscale para copiar.

> ⚠️ Se a verificação apontar qualquer problema (Funnel, porta 443 ocupada,
> resultado desconhecido), **não prossiga**. Resolva o aviso primeiro.
>
> A verificação é uma **fotografia do momento**: ela não fica vigiando nada e
> **não testa a ACL** (as permissões da rede). Ela não diz se outro aparelho
> consegue abrir o painel; essa conferência é separada e precisa ser feita
> pelo administrador antes do pareamento (passo 5).

---

## Passo 4 — Rodar o comando do Tailscale Serve no PC

1. Copie o comando que o app mostra (nunca use um comando antigo ou de exemplo).
2. Abra o **PowerShell** normal e cole o comando. Ele fica parecido com:

   ```powershell
   & "C:\Program Files\Tailscale\tailscale.exe" serve --https=443 http://127.0.0.1:52123
   ```

   (o número da porta sai do **seu** app — não copie este exemplo).

3. **Deixe essa janela aberta.**

**O que você deve ver:** o Tailscale responde **"Available within your
tailnet"** com o **mesmo endereço HTTPS** confirmado no passo 3 (sem barra
no final) e a linha `/ proxy http://127.0.0.1:PORTA`, com a porta local atual
(a mesma que o app mostra). Se o endereço, a porta ou qualquer outra coisa
aparecer diferente — ou se ele pedir para **trocar uma rota que já existe**
ou **publicar na internet** — pressione **Ctrl+C** e pare.

---

## Passo 5 — Abrir o endereço no celular

1. No celular **conectado ao Tailscale**, abra o navegador e digite o endereço
   HTTPS do seu PC (exemplo: `https://meu-pc.tailnet-exemplo.ts.net`).

**O que você deve ver:** a página do painel pedindo o código de pareamento.
Se aparecer algum **aviso de certificado, não ignore**: confira se o endereço
digitado está certo e revise o passo 2; se o aviso continuar, pare.

> Antes de parear, confirme (ou peça ao administrador para confirmar) que
> **outro aparelho** da rede **não consegue abrir** essa página.

---

## Passo 6 — Instalar o painel na tela inicial (PWA)

**Instale primeiro e pareie depois** (no passo 7): o app instalado e a aba do
navegador podem guardar dados em lugares diferentes.

- **Android (Chrome):** menu ⋮ → **Adicionar à tela inicial** → **Instalar
  aplicativo**.
- **iPhone/iPad (Safari):** botão Compartilhar → **Adicionar à Tela de Início**
  →, se aparecer a opção, **Abrir como App da Web** → Adicionar.

Depois de instalar, **abra o painel pelo ícone** da tela inicial (e não pela
aba do navegador) e deixe a página de pareamento aberta nele. *(A instalação
da PWA ainda não foi confirmada em teste no Windows — veja os roteiros no
[CHECKLIST-WINDOWS-1-4.md](CHECKLIST-WINDOWS-1-4.md) e no
[CHECKLIST-WINDOWS-1-3.md](CHECKLIST-WINDOWS-1-3.md).)*

> Se você já tinha pareado **na aba do navegador** e não vai usar a aba, peça
> no PC (**Ajustes → Celular**) para **revogar** o registro desse aparelho —
> assim só o app instalado fica com acesso.

---

## Passo 7 — Parear com o código (aprovando no PC)

1. No PC, gere o código em **Ajustes → Celular** (botão **Gerar código**; o
   PC pede uma confirmação).
2. No celular, digite o código de **8 dígitos**. Você tem **90 segundos** — se
   expirar, gere outro e tente de novo.
3. Os **dois aparelhos** vão mostrar uma "impressão" com **4 grupos de letras
   e números** (exemplo fictício: `ABCD-1234-5678-9ABC`).
4. **Compare nos dois aparelhos.** Só aperte **Aprovar** no PC se:
   - os quatro grupos forem **idênticos**, e
   - **você mesmo** acabou de pedir o pareamento.

   Caso contrário, aperte **Negar**.

**O que você deve ver:** o painel abre no celular mostrando o **Resumo**.

> ⚠️ Nunca compartilhe o código nem a impressão com ninguém.

---

## O que dá para ver no celular

Na beta 1.4, o painel no celular é **somente leitura**:

- **Resumo** geral e uma aba por conta.
- Equipe, local, XP/h, drops e avisos — igualzinho ao que o PC mostra.
- Trocar de conta para ver os dados de cada uma.

**Pela página, não dá para:** controlar o jogo, mudar ajustes ou silenciar
avisos do PC. A interface não oferece ações sobre o jogo nem sobre os avisos
do PC; o único botão que age é o **Desparear este aparelho**, que muda só o
estado do telefone (veja **Como revogar**).

> A beta 1.4 tem em **Ajustes → Celular** a chave opcional **Permitir ações
> pelo celular**. Ela vem **desligada** e pede confirmação no PC para ligar.
> Mesmo ligada, a página do celular **ainda não tem botões de ação**: as
> ações só existem na **API** opcional, e só enquanto a chave estiver ligada
> — pausar ou retomar o Auto-hunt e silenciar ou reativar avisos de uma
> conta, sempre com confirmação no PC. Detalhes no
> [MOBILE-ACTIONS-V1.md](MOBILE-ACTIONS-V1.md).
>
> ⚠️ O **diálogo** de ação no PC, o **efeito** e a **auditoria** dessas ações
> em **Windows, telefone e Tailscale reais** seguem **não confirmados** em
> teste (roteiro no [CHECKLIST-WINDOWS-1-4.md](CHECKLIST-WINDOWS-1-4.md);
> ele ainda não os cobre).

---

## Se o app do PC for bloqueado

Quando o app do PC é bloqueado (ou o PC suspende), o bloqueio **fecha o
serviço no PC** e o painel no celular para de receber dados. Pode aparecer a
tela **"Bloqueado no PC"** — mas também pode aparecer um **erro de conexão**.

> O bloqueio **não apaga** o que já foi entregue ao celular: dados que já
> apareceram na tela podem continuar na memória do aparelho, em capturas ou
> em cópias. O bloqueio apenas corta o envio de dados novos.

**Desbloquear o PC não religa o acesso sozinho.** Para voltar a usar, refaça
uma sessão nova, do começo:

1. Encerre o Serve antigo e confira que a rota sumiu (veja **Antes de bloquear
   ou desligar o PC** e **Se o app ou o PC parar antes**; se
   o `serve status` falhar ou der uma resposta que você não entenda, pare e
   chame o administrador; se não achar a janela original, siga o que está
   escrito lá).
2. No PC, refaça o **passo 3** inteiro: **Verificar Tailscale**, conferir a
   origem, **ligar o acesso** e **verificar de novo**.
3. Rode o **novo comando** que o app mostrar (passo 4) e deixe a janela aberta.
4. **Feche e abra o painel pelo ícone** na tela inicial do celular.
5. **Antes de parear**, repita a conferência do **passo 5**: confirme (ou peça
   ao administrador para confirmar) que **outro aparelho** da rede **não
   consegue abrir** a página. As permissões podem ter mudado desde a última
   sessão, e a verificação do app não testa a ACL.
6. **Pareie o celular de novo** (passo 7).

---

## Como revogar (cortar o acesso de um aparelho)

1. No PC, em **Ajustes → Celular**, veja a lista de aparelhos e toque em
   **Revogar** no que quiser (ou **Revogar todos**, na dúvida).
2. O aparelho revogado perde o acesso na hora e só volta com um novo pareamento.

> ⚠️ Apagar o ícone ou tocar **Desparear este aparelho** na página do celular
> **não** corta o acesso: esse botão muda **só o estado do telefone** — a
> revogação precisa ser feita **no PC**. Revogar não desliga o proxy.

---

## Antes de bloquear ou desligar o PC

Encerrar direito tem duas partes: fechar o Serve **e conferir que a rota
realmente sumiu**.

1. Na janela do PowerShell **onde o Serve está rodando**, pressione **Ctrl+C**
   para encerrar o Serve.
2. Em **outra** janela do PowerShell, confira que a rota sumiu:

   ```powershell
   & "C:\Program Files\Tailscale\tailscale.exe" serve status
   ```

   (mesmo caminho do passo 4). A rota do painel (a porta 443) **não pode mais
   aparecer** aí. Só considere que ela sumiu quando a resposta mostrar isso com
   clareza. Se o comando **falhar** ou a resposta vier em branco, com erro ou
   de um jeito que você não entenda, isso **não** confirma que a rota sumiu:
   **pare aqui**, não desligue o acesso e chame o administrador (veja o item 3).
3. Se a rota **continuar aparecendo** depois do Ctrl+C — ou se a consulta
   `serve status` falhar ou não der para confirmar que ela sumiu: **não rode de
   novo o comando do passo 4**, **não religue** o acesso, **não use** essa porta
   e **não faça reset global** do Tailscale por conta própria. **Chame o
   administrador** e pare aqui.
4. Com a rota sumida, desligue o acesso em **Ajustes → Celular** no app.
5. Só depois bloqueie, suspenda ou desligue o PC.

### Se o app ou o PC parar antes (queda, suspensão, bloqueio)

1. Interrompa o Serve **assim que puder**, na **janela original** dele (onde
   ele está rodando): vá até ela e pressione **Ctrl+C**. **Não rode o comando
   do passo 4 de novo** para tentar encerrar — esse comando **inicia** um
   proxy novo; rodá-lo pode republicar uma porta antiga ocupada por outro
   programa, falhar por conflito e deixar a rota antiga no lugar.
2. Confira a rota **sem criar outra**, em **outra** janela do PowerShell, com
   o `serve status` do item 2 acima.
3. Se a rota **continuar aparecendo**, se o `serve status` **falhar** ou der
   resposta que você não entenda — ou se você **não encontrar** a janela
   original para interromper o Serve (por exemplo, o PC reiniciou): **não
   religue** o acesso, **não use** essa porta de novo, **não rode** o comando
   do passo 4 e **não faça reset global** do Tailscale por conta própria.
   **Chame o administrador.**
4. Só se você **achou a janela original**, conseguiu interromper o Serve e a
   consulta do item 2 **confirmou que a rota sumiu** — ou seja, se **nenhuma**
   das paradas do item 3 vale no seu caso —, refaça uma sessão nova (seção
   **Se o app do PC for bloqueado**), incluindo a conferência de que
   **outro aparelho não abre** a página (passo 5) antes de parear.

> Fechar o servidor do app **não garante** que a rota saia do Tailscale do
> Windows, e outro programa pode ocupar a porta — por isso a conferência
> manual é sempre necessária (esse comportamento ainda não foi todo testado
> no Windows).
>
> ⚠️ **Não distribua este guia antes de validar no Windows** os casos de
> encerramento normal, bloqueio, suspensão e queda do app ou do PC.

---

## Se algo der errado

| O que apareceu | O que provavelmente é | O que fazer |
| --- | --- | --- |
| **"Endereço não permitido"** (erro 403 ou 421) | O PC recebeu uma identificação que não bate: no **421**, o endereço (Host) chegou diferente ou não chegou; no **403**, a origem chegou errada, faltou (em pedido que a exige) ou veio de um contexto recusado. Também pode ser a rede descartando esses dados no caminho | Confira se o celular abriu **exatamente** o endereço salvo no PC (passo 3) e revise o Serve (passo 4). Ainda falha? **Pare** e chame o administrador |
| **"Código expirou"** ou pareamento negado | Passaram os 90 segundos do código, um código **novo** substituiu o antigo, a aprovação ficou pendente e venceu (cerca de 1 minuto) — ou alguém recusou o pedido **no PC** | Gere um **novo** código no PC e digite rapidinho; confira a impressão antes de aprovar |
| **"Muitas tentativas"** (erro 429) | O celular fez pedidos demais | **Espere alguns minutos** sem tentar de novo — a tela pode mostrar só "Aguarde um pouco", sem o tempo exato; não fique apertando o botão |
| **"Indisponível"** ou página não abre | PC desligado, app bloqueado, Tailscale desconectado ou Serve encerrado | Confirme: PC ligado, app **desbloqueado**, Tailscale conectado nos dois, janela do PowerShell aberta com o Serve rodando |
| **Aviso de certificado no navegador** | Algo na conexão segura não confere — pode ser MagicDNS ou HTTPS Certificates desligados (passo 2), mas também endereço digitado errado; o aviso sozinho não diz qual é | Não siga adiante no aviso: confira o **endereço** e refaça o **passo 2**; persistindo, **pare** e chame o administrador |
| **"Bloqueado no PC"** ou erro de conexão de repente | O app do PC foi bloqueado e o serviço **fechou** | Normal: desbloqueie no PC e refaça a sessão **desde o começo** (seção "Se o app do PC for bloqueado"): encerre o Serve antigo, confira a rota (só siga com a resposta clara de que sumiu; falha ou resposta confusa = pare e chame o administrador), repita o **passo 3**, rode o novo comando do **passo 4**, confirme que **outro aparelho não abre** a página (**passo 5**), reabra o painel pelo ícone e **pareie de novo** — a sessão anterior não volta sozinha |

Ainda com problema? Veja os guias técnicos abaixo e o checklist de teste.

---

## Documentos técnicos (para quem quiser os detalhes)

- [MOBILE-SETUP.md](MOBILE-SETUP.md) — instalação do Tailscale, restrição de
  acesso e encerramento.
- [MOBILE-PWA.md](MOBILE-PWA.md) — como o painel celular funciona por dentro.
- [MOBILE-SECURITY.md](MOBILE-SECURITY.md) — segurança do acesso móvel.
- [MOBILE-ADMIN-V1.md](MOBILE-ADMIN-V1.md) — comandos de administração no PC.
- [MOBILE-ACTIONS-V1.md](MOBILE-ACTIONS-V1.md) — ações pelo celular (contrato
  da API opcional, que só aceita pedidos com a chave ligada; a PWA ainda não
  tem botões de ação).
- [CHECKLIST-WINDOWS-1-4.md](CHECKLIST-WINDOWS-1-4.md) — teste manual no
  Windows da 1.4 (1.4.0-beta.1).
- [CHECKLIST-WINDOWS-1-3.md](CHECKLIST-WINDOWS-1-3.md) — teste manual no
  Windows da 1.3, incluindo o painel celular.
