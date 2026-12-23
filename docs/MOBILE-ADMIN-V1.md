# Acesso pelo celular — administração local v1 (beta)

Contrato para Ajustes no **PC**, não para a PWA. Use `await window.poke.command(nome, valor)` na interface principal. Não passar segundo argumento quando indicado “sem valor”. O principal valida remetente, frame principal, URL exata, bloqueio e formato. Não há comandos administrativos na rede nem ponte nova no preload.

## Estado e apresentação

- `state.mobileAccess = {available, enabled}` (booleanos). Só vem no estado desbloqueado. Mostrar a seção se `available` (beta instalada e empacotada; não depende do canal escolhido). Exigir também `state.passwordLock.enabled` para ligar. Sem senha: “Configure uma senha do aplicativo para ligar o acesso pelo celular.”
- Use **mobile-status** ao abrir a seção; enquanto visível e ligada, consulte sem sobreposição (1 s durante pareamento). Não usar o estado publicado para guardar ou recuperar código. Descartar respostas tardias ao trocar de tela, bloquear, sair ou concluir uma operação mais recente. Limpar conteúdo sensível também no evento `window.poke.onClearPasswords`, em erro e ao vencer o prazo. Nunca copiar para logs, URL, armazenamento, telemetria, QR ou área de transferência.
- Exceto `mobile-serve-check`, os comandos resolvem com o status local atualizado. Erros rejeitam a Promise; exibir mensagens simples, sem stack ou eco de entrada, e reler o status quando possível. Não repetir comandos automaticamente.
- Status: `{available, enabled, origin, port, devices, pair, actions}` (ações: ver [MOBILE-ACTIONS-V1](MOBILE-ACTIONS-V1.md)). Origem textual ou string vazia. Porta numérica em 127.0.0.1 (destino local, **não** a porta pública da origem), ou null desligado. O status não cria nem verifica uma rota HTTPS. “Ligado” significa apenas o servidor local, não conectividade pelo celular.
- `devices`: até quatro registros `{id, issuedAt, lastUsedAt, expiresAt}`. ID curto opaco de 12 caracteres; datas em ms Unix, expiração estimada pelo primeiro limite (30 min sem uso ou 24 h desde a aprovação).
- `pair`: null, `{code, expiresIn}` (string de 8 dígitos, inclusive zeros à esquerda, até 90 s) ou `{id, fingerprint, expiresIn}` (até 60 s, impressão como ABCD-1234-5678-9ABC). Prazo em segundos restantes, arredondado para cima. O código some ao ser consumido. Impressão não é a chave. Mostrar a impressão para comparação visual no PC e celular. Não aprovar por tempo, por mera posse do código ou ao atualizar o status.

## Comandos

- `mobile-status` — sem valor. Consulta local, não gera código nem altera a inatividade.
- `mobile-set-origin` — string canônica, por exemplo `https://meu-pc.minha-rede.ts.net` ou `https://meu-pc.minha-rede.ts.net:8443`. Exigir confirmação explícita do endereço pelo usuário. Letras minúsculas, dígitos e hífens internos, dois rótulos antes de ts.net; sem caminho (nem barra final), IP, localhost, credenciais, consulta, fragmento, porta 0 ou :443 explícita. Mudança desliga e revoga antes de salvar. Validação de formato, não prova de domínio ou verificação do proxy.
- `mobile-start` — sem valor. Confirmação nativa no PC com a origem. Acesso de leitura; com a opção de ações ligada, o celular também pode pedir ações da lista fechada, sempre com confirmação no PC. Não há ativação automática nem mesmo após desbloquear.
- `mobile-stop` — sem valor. Fecha e apaga aparelhos, pareamento e eventos. Também ocorre ao bloquear, suspender, trocar/remover senha, restaurar backup, mudar origem ou sair.
- `mobile-pair-open` — sem valor. Confirmação nativa no PC. Novo código substitui o anterior e cancela eventual aprovação pendente.
- `mobile-pair-approve` — **somente** `{id, fingerprint, approve}`, os dois primeiros do pedido exibido, sem expiresIn. Booleano true pede nova confirmação nativa com a impressão; false nega imediatamente. Cancelar o diálogo não equivale a negar o pedido; use false para descartá-lo.
- `mobile-revoke` — string id do aparelho, sem objeto.
- `mobile-revoke-all` — sem valor. Remove inclusive o pareamento pendente, mantendo o servidor ligado.
- `mobile-actions-opt-in` — booleano. Preferência local própria das ações nomeadas, desligada por padrão; `true` pede confirmação nativa no PC, `false` não pede e apaga o pedido pendente. Ver [MOBILE-ACTIONS-V1](MOBILE-ACTIONS-V1.md).

Exemplos de mensagens: “Operação cancelada.”, “Configure e desbloqueie a senha do aplicativo.”, “Ligue o acesso pelo celular primeiro.”, “Pedido vencido. Faça o pareamento novamente.”, “Aparelho não encontrado.” Para origem recusada, orientar “Use https://maquina.rede.ts.net sem barra no final.” Não mostrar erros brutos de IPC.

Só a origem é reutilizada localmente. O arquivo de preferências não autoriza ativação. A origem não é exportada nem importada por backup. Os eventos seguem as opções de tipo dos avisos remotos (shiny, drop, quedas, estoque), permissão por conta, Não incomodar e privacidade, sem exigir ou ligar canal externo. Não expor nomes, mensagens ou dados das contas na seção de administração.

## Serve — verificação manual na beta

Botão **Verificar Tailscale**: `await window.poke.command('mobile-serve-check')`, **sem valor**, apenas UI principal, beta instalada com senha desbloqueada. Funciona antes de ligar. Não é o status do painel nem entra em publish. Não consultar em loop: aguarde a resposta, desative o botão enquanto isso e descarte resultados anteriores ao mudar origem, sessão, porta, tela ou bloqueio. Renderize só texto, nunca HTML. A consulta pode levar até cerca de 10 s (duas leituras de até 5 s e 1 MiB cada). Não registrar o resultado.

- `checkedAt`: ms Unix no início da leitura, não garantia de estado atual.
- `installed`, `connected`, `magicDNS`, `https`, `funnel`, `conflict443`: true / false / null (não confirmado; **não** mostrar como falso). Instalação no caminho padrão do Windows; conexão Running com tailnet e Self online não expirado; MagicDNS da rede; HTTPS indica o nome próprio em CertDomains, não emissão de certificado. Funnel indica permissão de publicação na configuração em qualquer porta, não mera capacidade do plano. Qualquer rota TCP/Web 443 é tratada como ocupada, inclusive uma iniciada manualmente. Considera Foreground e Services presentes no JSON. Não testa ACL, celular, outros processos, todos os Services ou disponibilidade externa.
- `suggestedOrigin`: string HTTPS canônica sem porta ou null. Exibir para revisão, **nunca** salvar ou ligar automaticamente. Só o clique de confirmação do usuário chama `mobile-set-origin`. Mesmo uma sugestão válida não supera alertas. Após confirmar, ligar com `mobile-start` e verificar novamente.
- `instructions`: array de frases em português, na ordem de exibição. `command`: string PowerShell ou null; mostrar abaixo das instruções apenas quando presente e com o status local ainda correspondente. Não executar. Só aparece com verificações positivas, sem Funnel ou conflito, origem confirmada igual à sugestão e porta local da sessão ativa. Se já houver rota, não oferecer substituição. O diagnóstico não intercepta o início do servidor local.
- Mostrar aviso permanente: **Antes de desligar, bloquear ou sair, encerre o Serve no terminal com Ctrl+C.** Ver [guia e limites](MOBILE-SETUP.md). Não há serveManaged nem IPC de iniciar/parar Serve. Só o usuário controla o proxy.
