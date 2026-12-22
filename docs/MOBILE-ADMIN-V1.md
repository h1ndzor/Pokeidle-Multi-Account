# Acesso pelo celular — administração local v1 (beta)

Contrato para Ajustes no **PC**, não para a PWA. Use `await window.poke.command(nome, valor)` na interface principal. Não passar segundo argumento quando indicado “sem valor”. O principal valida remetente, frame principal, URL exata, bloqueio e formato. Não há comandos administrativos na rede nem ponte nova no preload.

## Estado e apresentação

- `state.mobileAccess = {available, enabled}` (booleanos). Só vem no estado desbloqueado. Mostrar a seção se `available` (beta instalada e empacotada; não depende do canal escolhido). Exigir também `state.passwordLock.enabled` para ligar. Sem senha: “Configure uma senha do aplicativo para ligar o acesso pelo celular.”
- Use **mobile-status** ao abrir a seção; enquanto visível e ligada, consulte sem sobreposição (1 s durante pareamento). Não usar o estado publicado para guardar ou recuperar código. Descartar respostas tardias ao trocar de tela, bloquear, sair ou concluir uma operação mais recente. Limpar conteúdo sensível também no evento `window.poke.onClearPasswords`, em erro e ao vencer o prazo. Nunca copiar para logs, URL, armazenamento, telemetria, QR ou área de transferência.
- Todos os comandos resolvem com o status local atualizado. Erros rejeitam a Promise; exibir mensagens simples, sem stack ou eco de entrada, e reler o status quando possível. Não repetir comandos automaticamente.
- Status: `{available, enabled, origin, port, devices, pair}`. Origem textual ou string vazia. Porta numérica em 127.0.0.1 (destino local, **não** a porta pública da origem), ou null desligado. Esta rodada não cria nem verifica uma rota HTTPS. “Ligado” significa apenas o servidor local, não conectividade pelo celular.
- `devices`: até quatro registros `{id, issuedAt, lastUsedAt, expiresAt}`. ID curto opaco de 12 caracteres; datas em ms Unix, expiração estimada pelo primeiro limite (30 min sem uso ou 24 h desde a aprovação).
- `pair`: null, `{code, expiresIn}` (string de 8 dígitos, inclusive zeros à esquerda, até 90 s) ou `{id, fingerprint, expiresIn}` (até 60 s, impressão como ABCD-1234-5678-9ABC). Prazo em segundos restantes, arredondado para cima. O código some ao ser consumido. Impressão não é a chave. Mostrar a impressão para comparação visual no PC e celular. Não aprovar por tempo, por mera posse do código ou ao atualizar o status.

## Comandos

- `mobile-status` — sem valor. Consulta local, não gera código nem altera a inatividade.
- `mobile-set-origin` — string canônica, por exemplo `https://meu-pc.minha-rede.ts.net` ou `https://meu-pc.minha-rede.ts.net:8443`. Exigir confirmação explícita do endereço pelo usuário. Letras minúsculas, dígitos e hífens internos, dois rótulos antes de ts.net; sem caminho (nem barra final), IP, localhost, credenciais, consulta, fragmento, porta 0 ou :443 explícita. Mudança desliga e revoga antes de salvar. Validação de formato, não prova de domínio ou verificação do proxy.
- `mobile-start` — sem valor. Confirmação nativa no PC com a origem. Acesso somente leitura. Não há ativação automática nem mesmo após desbloquear.
- `mobile-stop` — sem valor. Fecha e apaga aparelhos, pareamento e eventos. Também ocorre ao bloquear, suspender, trocar/remover senha, restaurar backup, mudar origem ou sair.
- `mobile-pair-open` — sem valor. Confirmação nativa no PC. Novo código substitui o anterior e cancela eventual aprovação pendente.
- `mobile-pair-approve` — **somente** `{id, fingerprint, approve}`, os dois primeiros do pedido exibido, sem expiresIn. Booleano true pede nova confirmação nativa com a impressão; false nega imediatamente. Cancelar o diálogo não equivale a negar o pedido; use false para descartá-lo.
- `mobile-revoke` — string id do aparelho, sem objeto.
- `mobile-revoke-all` — sem valor. Remove inclusive o pareamento pendente, mantendo o servidor ligado.

Exemplos de mensagens: “Operação cancelada.”, “Configure e desbloqueie a senha do aplicativo.”, “Ligue o acesso pelo celular primeiro.”, “Pedido vencido. Faça o pareamento novamente.”, “Aparelho não encontrado.” Para origem recusada, orientar “Use https://maquina.rede.ts.net sem barra no final.” Não mostrar erros brutos de IPC.

Só a origem é reutilizada localmente. O arquivo de preferências não autoriza ativação. A origem não é exportada nem importada por backup. Os eventos seguem as opções de tipo dos avisos remotos (shiny, drop, quedas, estoque), permissão por conta, Não incomodar e privacidade, sem exigir ou ligar canal externo. Não expor nomes, mensagens ou dados das contas na seção de administração.
