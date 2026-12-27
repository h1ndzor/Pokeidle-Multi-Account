# Teste no Windows — 1.4.0-beta.1

> **Histórico — não execute.** Esta versão tem funções que agem no jogo sozinhas, proibidas pelos Termos do jogo desde 27/12/2026 e retiradas na 1.5.0-beta.1. Use o [checklist da 1.5](CHECKLIST-WINDOWS-1-5.md).

> **Só com um build 1.4 identificado:** este roteiro vale quando existe um build 1.4 para instalar. O `package.json` desta ponta declara `1.4.0-beta.1`; se o app mostrar a 1.3 (ou outra versão anterior), o build não é 1.4 e este teste não se aplica — pare e relate. Downgrade e migração no Windows não foram ensaiados.

Yuri, quando houver o build 1.4, instale-o por cima da 1.3 (sem apagar os dados) e confirme a versão no app. Esta versão junta a segurança das preferências, a fila de avisos revalidada, o resumo de estoque e, opcionalmente, as ações pelo celular. Nada aqui controla o jogo.

## 1. Preferências continuam abrindo e salvando

- [ ] Abra o app com os dados que já existiam: contas, senha, bloqueio e opções devem estar como antes.
- [ ] Mude uma opção em **Ajustes** (por exemplo, um aviso do Windows), feche o app e abra de novo. A mudança deve continuar.
- [ ] No PowerShell, rode `icacls "$env:APPDATA\PokeIdleMulti\preferences.json"` e anote a saída. **Não envie o conteúdo do arquivo.** No Windows, o modo `0600` vale para POSIX (Linux/macOS); aqui o critério é o acesso efetivo de terceiros. A saída do `icacls` é só uma triagem da ACL (a lista de permissões), não prova de acesso efetivo. Entradas de administradores (`Administradores`, `Administrator`) e de sistema (`SYSTEM`, `NT SERVICE\...`) são esperadas; relate se houver outros usuários ou grupos com permissão (ex.: `Users`, `Everyone`, `Authenticated Users`) ou qualquer permissão ampla fora de administrador/sistema.
- [ ] Gere uma cópia de segurança em **Ajustes → Backup → Exportar configurações** e rode `icacls` no arquivo exportado. Se conseguir observar o temporário `preferences.json.<pid>.<...>.tmp` durante um salvamento (ele é trocado pelo arquivo final logo em seguida), rode `icacls` nele também. O mesmo critério vale para a cópia e para o temporário.
- [ ] Em **Ajustes → Backup → Importar configurações**, ao confirmar a importação o app grava antes as preferências atuais em `preferences.antes-do-backup.json` (por cima da anterior). Essa cópia automática de recuperação é distinta do arquivo exportado: rode `icacls "$env:APPDATA\PokeIdleMulti\preferences.antes-do-backup.json"` e aplique o mesmo critério.

## 2. Rascunho do link/token dos avisos

- [ ] Em **Ajustes → Avisos no celular**, digite um texto qualquer no campo de link/token. Não precisa ser um link de verdade.
- [ ] Tente salvar ou remover a senha local com a senha atual errada: o rascunho do campo de avisos deve continuar lá.
- [ ] Bloqueie o app e desbloqueie: o campo de link/token deve estar vazio.

## 3. Fila de avisos revalidada

- [ ] Com os avisos no celular configurados, use **Testar** e confirme que a mensagem chega ao canal escolhido.
- [ ] Desligue um tipo de aviso (por exemplo, **Drops raros**) e confira que os avisos desse tipo que ainda estavam esperando não chegam mais; religue depois. Um pedido já despachado (em trânsito) não é recolhido e ainda pode chegar.
- [ ] Troque o canal, o chat ou o link/token: avisos que estavam esperando para o destino antigo não devem sair no destino novo. Desligar **Avisos no celular** de uma conta deve impedir os avisos dessa conta que ainda estavam esperando; o que já foi despachado (em trânsito) não é recolhido.

## 4. Resumo do estoque (a cada 6 h)

- [ ] Em **Ajustes → Avisos no celular**, confira a opção **Resumo do estoque (a cada 6 h)**: ela começa desligada e mostra que o resumo usa poções e revives quando houver dados recentes, que bolas ainda estão indisponíveis e que grupos indisponíveis ficam de fora.
- [ ] Deixe desligada e confira que nenhum resumo é enviado.
- [ ] Se ligar, espere o período: com poções ou revives disponíveis o resumo deve chegar; se nenhum grupo estiver disponível, nada sai. A leitura ao vivo no jogo ainda não foi confirmada neste teste. Se chegar, anote o canal, o horário e o texto. Desligue a opção e reinicie o app para confirmar que ela continua desligada.

**Sobre o período:** o intervalo de 6 h conta a partir do último aceite gravado. Depois de uma tentativa que falhou, a nova tentativa espera 10 minutos contados de quando a tentativa foi **marcada, antes do envio** — não de quando o erro volta. Por isso, um resultado tardio pode consumir parte ou todo esse intervalo. Se a gravação falhar, o controle fica só na memória e o resumo pode se repetir depois de reiniciar.

## 5. Ações pelo celular (opcional; a PWA ainda não tem botões de ação)

- [ ] Em **Ajustes → Celular**, confira a chave **Permitir ações pelo celular**: ela começa desligada e o texto ao lado explica que pausas e silêncios são temporários e pertencem ao app.
- [ ] Ligue a chave: deve pedir confirmação nativa no PC; **Cancelar** mantém desligada e **Confirmar** liga. Feche e reabra o app: a escolha continua. Desligue: não pede confirmação e continua desligada ao reabrir.
- [ ] Confira que ligar ou desligar essa chave não mudou as opções de Auto hunt nem de avisos (o que estava ligado continua igual).
- [ ] Exporte em **Ajustes → Backup → Exportar configurações** e confira que o arquivo não tem `mobileActionsEnabled` (a opção fica fora do backup). Importe de volta e confira que a chave continua como estava.
- [ ] Esta versão ainda não tem botões de ação no painel do celular: com a chave ligada, não há como pedir uma ação pelo telefone. Se aparecer algo diferente, anote. O diálogo de ação, o efeito e a auditoria em Windows, telefone e Tailscale reais seguem **não confirmados**; este roteiro não os cobre.

**Se falhar:** mande a versão do app e do Windows, o passo que falhou, a hora aproximada e a mensagem exibida. Se puder, envie uma captura com nomes, endereço e dados de conta ocultos. Não envie senha, código, impressão de pareamento, chave ou o conteúdo de `preferences.json`.

Mais detalhes: [Guia de release](GUIA-RELEASE.md) e [Checklist da 1.3](CHECKLIST-WINDOWS-1-3.md).
