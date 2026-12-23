# Ver o PokeIdle pelo celular — guia simples

Este guia é para quem nunca configurou nada parecido. Ele mostra, passo a passo,
como **ver** o painel do PokeIdle no celular, com o PC perto de você.

> **Importante:** o celular só **olha**. Ele não controla o jogo nem muda nada
> no PC (na versão 1.3 o acesso é **somente leitura**). O PC precisa ficar
> **ligado** e com o aplicativo **desbloqueado** (com a senha colocada).
> O acesso funciona pela sua rede privada do **Tailscale** — não abre portas no
> roteador e **não use o Funnel** (isso publicaria o painel na internet).

Exemplos deste guia usam nomes fictícios, como `https://meu-pc.tailnet-exemplo.ts.net`.
Use sempre os nomes **reais** que o seu Tailscale mostrar.

---

## O que você vai precisar

- O PC com a beta 1.3 do PokeIdle instalada.
- Um celular (Android ou iPhone) e o mesmo computador por perto.
- Uns 15 minutos.

---

## Passo 1 — Instalar o Tailscale no PC e no celular

1. No PC, instale o Tailscale oficial: https://tailscale.com/download
2. No celular, instale o aplicativo do Tailscale (loja de aplicativos).
3. Entre com a **mesma conta** nos dois aparelhos.
4. No celular, aceite o aviso de conexão VPN.

**O que você deve ver:** no site do Tailscale (console), em **Machines**, os
dois aparelhos aparecem como conectados.

> ⚠️ **Antes de continuar:** no console do Tailscale, dê ao PC um nome neutro
> (exemplo: `painel`). O nome completo aparece em registros públicos de
> certificados — não use seu nome ou e-mail nele.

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

---

## Passo 3 — Ligar o acesso pelo celular no PC

1. No PokeIdle, configure a **senha do aplicativo** e desbloqueie.
2. Vá em **Ajustes → Celular** e toque em **Verificar Tailscale** (pode demorar
   uns segundos).

**O que você deve ver:** a verificação diz se está tudo certo (instalado,
conectado, MagicDNS, HTTPS, sem Funnel, porta 443 livre).

3. Confirme a origem sugerida, por exemplo `https://meu-pc.tailnet-exemplo.ts.net`
   (**sem barra no final**) e salve.
4. Toque em **ligar o acesso** e confirme na janela que abrir no PC.

**O que você deve ver:** o acesso aparece como **ligado**, e o app mostra um
comando do Tailscale para copiar.

> ⚠️ Se a verificação apontar qualquer problema (ou Funnel, ou porta 443
> ocupada), **não prossiga**. Resolva o aviso primeiro.

---

## Passo 4 — Rodar o comando do Tailscale Serve no PC

1. Copie o comando que o app mostra (nunca use um comando antigo ou de exemplo).
2. Abra o **PowerShell** normal e cole o comando. Ele fica parecido com:

   ```powershell
   & "C:\Program Files\Tailscale\tailscale.exe" serve --https=443 http://127.0.0.1:52123
   ```

   (o número da porta sai do **seu** app — não copie este exemplo).

3. **Deixe essa janela aberta.**

**O que você deve ver:** o Tailscale responde que o endereço está disponível
"somente na sua tailnet", apontando para a porta local. Se algo aparecer
diferente, pressione **Ctrl+C** e pare.

---

## Passo 5 — Abrir o endereço no celular

1. No celular **conectado ao Tailscale**, abra o navegador e digite o endereço
   HTTPS do seu PC (exemplo: `https://meu-pc.tailnet-exemplo.ts.net`).

**O que você deve ver:** a página do painel pedindo o código de pareamento.
Se aparecer algum **aviso de certificado, não ignore** — pare e revise o passo 2.

---

## Passo 6 — Parear com o código (aprovando no PC)

1. No PC, gere o código em **Ajustes → Celular** (botão de parear; o PC pede
   uma confirmação).
2. No celular, digite o código de **8 dígitos**. Você tem **90 segundos** — se
   expirar, gere outro e tente de novo.
3. Os **dois aparelhos** vão mostrar uma "impressão" com **4 grupos de letras
   e números** (exemplo fictício: `ABCD-1234-5678-9ABC`).
4. **Compare nos dois aparelhos.** Só toque em **Aprovar no PC** se:
   - os quatro grupos forem **idênticos**, e
   - **você mesmo** acabou de pedir o pareamento.

   Caso contrário, toque em **Negar**.

**O que você deve ver:** o painel abre no celular mostrando o **Resumo**.

> ⚠️ Nunca compartilhe o código nem a impressão com ninguém.

---

## Passo 7 — Instalar o painel na tela inicial (PWA)

- **Android (Chrome):** menu ⋮ → **Adicionar à tela inicial** → **Instalar
  aplicativo**.
- **iPhone/iPad (Safari):** botão Compartilhar → **Adicionar à Tela de Início**
  → Adicionar.

Abra o painel **pelo ícone** da tela inicial antes de parear (se ainda não
pareou nesse app). *(No Windows não confirmado pelo teste — ver pendências no
[CHECKLIST-WINDOWS-1-3.md](CHECKLIST-WINDOWS-1-3.md).)*

---

## O que dá para ver no celular

Na versão 1.3, o painel é **somente leitura**:

- **Resumo** geral e uma aba por conta.
- Equipe, local, XP/h, drops e avisos — igualzinho ao que o PC mostra.
- Trocar de conta para ver os dados de cada uma.

**Não dá para:** controlar o jogo, mudar ajustes ou enviar comandos. Se o app
do PC for **bloqueado**, o celular limpa tudo e mostra **"Bloqueado no PC"**.

---

## Como revogar (cortar o acesso de um aparelho)

1. No PC, em **Ajustes → Celular**, veja a lista de aparelhos e toque em
   **Revogar** no que quiser (ou **Revogar todos**, na dúvida).
2. O aparelho revogado perde o acesso na hora e só volta com um novo pareamento.

> ⚠️ Apagar o ícone ou "desparear" só no celular **não** corta o acesso — a
> revogação precisa ser feita **no PC**. Revogar não desliga o proxy.

---

## Antes de bloquear ou desligar o PC

1. Na janela do PowerShell, pressione **Ctrl+C** para encerrar o Serve.
2. Desligue o acesso em **Ajustes → Celular** no app.
3. Só depois bloqueie, suspenda ou desligue o PC.

---

## Se algo der errado

| O que apareceu | O que provavelmente é | O que fazer |
| --- | --- | --- |
| **"Endereço não permitido"** (erro 403 ou 421) | O celular abriu um endereço diferente do confirmado no PC | Confira se o endereço no celular é **exatamente** a origem salva no PC, sem barra no final; revise o passo 3 e o Serve (passo 4) |
| **"Código expirou"** ou pareamento negado | Passaram os 90 segundos, ou o código foi substituído | Gere um **novo** código no PC e digite rapidinho; confira a impressão antes de aprovar |
| **"Muitas tentativas"** (erro 429) | O celular fez pedidos demais | **Espere** o tempo que o painel indicar antes de tentar de novo; não fique apertando o botão |
| **"Indisponível"** ou página não abre | PC desligado, app bloqueado, Tailscale desconectado ou Serve encerrado | Confirme: PC ligado, app **desbloqueado**, Tailscale conectado nos dois, janela do PowerShell aberta com o Serve rodando |
| **Aviso de certificado no navegador** | MagicDNS ou HTTPS Certificates desligados | Refaça o **passo 2**; nunca ignore o aviso |
| **"Bloqueado no PC"** | A senha do app foi bloqueada | Normal: desbloqueie no PC e reconecte/repares se o acesso tiver encerrado |

Ainda com problema? Veja os guias técnicos abaixo e o checklist de teste.

---

## Documentos técnicos (para quem quiser os detalhes)

- [MOBILE-SETUP.md](MOBILE-SETUP.md) — instalação do Tailscale, restrição de
  acesso e encerramento.
- [MOBILE-PWA.md](MOBILE-PWA.md) — como o painel celular funciona por dentro.
- [MOBILE-SECURITY.md](MOBILE-SECURITY.md) — segurança do acesso móvel.
- [MOBILE-ADMIN-V1.md](MOBILE-ADMIN-V1.md) — comandos de administração no PC.
- [CHECKLIST-WINDOWS-1-3.md](CHECKLIST-WINDOWS-1-3.md) — teste manual no Windows.
