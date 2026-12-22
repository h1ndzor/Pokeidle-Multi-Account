# Painel no celular — ensaio manual no Windows

Este guia é para a beta instalada com a tela de Ajustes e o cliente móvel integrados. O painel é só para leitura. O PC precisa ficar ligado e o aplicativo desbloqueado. Não abra portas no roteador. **Não use Funnel**: ele pode publicar o serviço na internet.

## Prepare a rede uma vez

1. Instale o [Tailscale oficial](https://tailscale.com/download) no PC (pasta padrão) e no celular. Entre na mesma rede privada (tailnet) nos dois, aceite a conexão VPN no celular e confira os dois aparelhos conectados em **Machines** no console do Tailscale.
2. **Antes de emitir certificados**, escolha um nome neutro para o PC, como `painel`, e confira o nome da rede. O nome completo, incluindo o da rede, aparece nos [registros públicos de certificados](https://tailscale.com/kb/1153/enabling-https). Não inclua nome pessoal ou de conta. Isso não torna o painel público.
3. Em **DNS** no console, ative **MagicDNS** para localizar o PC pelo nome e **HTTPS Certificates** para permitir a conexão segura. Se o celular tem opção de DNS do Tailscale, mantenha-a ligada. Não aceite habilitar Funnel.
4. Em **Access controls**, peça ao administrador para permitir **somente o celular do Yuri → PC, TCP 443**. Use os IPs Tailscale dos dois aparelhos exibidos em Machines, não os do Wi-Fi nem apenas o usuário (que pode ter outros aparelhos). Exemplo de uma entrada em `grants`, com IPs fictícios, **não** uma política inteira:

   ```json
   { "src": ["100.90.0.11"], "dst": ["100.90.0.22"], "ip": ["tcp:443"] }
   ```

   As permissões se somam. Uma regra ampla, inclusive a padrão que libera todos, pode continuar dando acesso. Revise grants e ACLs existentes, IPv6 e compartilhamentos; preserve acessos não relacionados. Confirme na prévia/testes da política que outro aparelho não pode chegar ao PC na 443. Revise se trocar ou recadastrar os aparelhos. Se não conseguir garantir a restrição, pare aqui. [Sintaxe das regras](https://tailscale.com/docs/reference/syntax/grants).

## Inicie a cada sessão

1. Configure a senha do aplicativo e desbloqueie-o. Em **Ajustes → Acesso pelo celular**, use **Verificar Tailscale**. A consulta só lê o estado. Se faltar algum requisito, houver Funnel, rota na 443 ou resultado desconhecido, não prossiga. Não apague rotas de outros serviços.
2. Compare o endereço sugerido com o nome completo do PC em Machines. Confirme a origem, por exemplo `https://painel.rede.ts.net`, sem barra no final. Ligue o acesso e confirme no diálogo do PC. Isso abre uma porta temporária **só em 127.0.0.1**, não publica o painel.
3. Verifique novamente. Abra o PowerShell normal e execute **o comando atual mostrado pelo app**. Exemplo se a porta for 52123:

   ```powershell
   & "C:\Program Files\Tailscale\tailscale.exe" serve --https=443 http://127.0.0.1:52123
   ```

   É o comando `tailscale serve` em primeiro plano, com o caminho completo para não depender do PATH. Ele recebe HTTPS na porta 443 da rede privada e encaminha para a porta local. Nunca reutilize o exemplo ou um comando antigo. Não aceite trocar outra rota nem habilitar publicação pública.
4. Confira **Available within your tailnet**, o mesmo endereço HTTPS e `/ proxy http://127.0.0.1:PORTA` com a porta atual. Se algo diferir, pressione **Ctrl+C** e pare. Mantenha o terminal aberto. Agora uma nova verificação pode acusar a 443 ocupada: não inicie outra instância.
5. No celular conectado ao Tailscale, abra o endereço HTTPS, não o destino local. Não ignore erros de certificado. Confirme que outro dispositivo da rede não abre a página antes de parear.

## Instale e pareie

- **Android:** no Chrome, menu ⋮ → Adicionar à tela inicial → Instalar aplicativo (ou criar atalho).
- **iPhone/iPad:** no Safari, Compartilhar → Adicionar à Tela de Início → Abrir como App da Web, se disponível → Adicionar.
- Abra pelo ícone **antes** de parear: o armazenamento pode ser diferente do navegador. No PC, gere o código e confirme. Digite os oito dígitos no celular em até 90 segundos. Compare os quatro grupos da impressão nos dois aparelhos e só aprove no PC se forem idênticos e você tiver feito o pedido. Caso contrário, negue. Não compartilhe códigos.
- Para cortar o acesso de um aparelho, revogue o identificador em Ajustes no PC. Na dúvida, revogue todos. Remover o ícone ou desparear só no telefone não substitui a revogação no PC. Revogar não encerra o proxy.

## Encerre antes de bloquear, suspender, desligar ou sair

1. No terminal do Serve, pressione **Ctrl+C**. Confira em outra janela do PowerShell que a rota sumiu:

   ```powershell
   & "C:\Program Files\Tailscale\tailscale.exe" serve status
   ```

2. Desligue o acesso no aplicativo. Ele fecha a porta e esquece as autorizações. Na próxima sessão, verifique a nova porta e pareie novamente.
3. Se o PC bloquear, suspender ou o app cair primeiro, interrompa o Serve assim que possível e confira a rota antes de continuar. Se persistir, não reutilize a porta nem reinicie o acesso; peça ajuda ao administrador. Não faça reset global.

**Por que manual?** O app não controla o terminal. Fechar o servidor local não garante a retirada da rota no serviço Tailscale do Windows. Outro processo pode ocupar a porta liberada. Ainda não foi comprovada a limpeza em bloqueio, falha ou saída abrupta sem afetar outras rotas; por isso não há modo gerenciado. A verificação é uma foto do momento, não monitora mudanças, não testa ACL nem garante que o proxy preserve Host e Origin. Não use para distribuição sem validar esses casos no Windows.

Referências oficiais: [Serve, requisitos e Ctrl+C](https://tailscale.com/kb/1312/serve) e [CLI, HTTPS, proxy, status JSON e persistência](https://tailscale.com/kb/1242/tailscale-serve). Use cliente atualizado: a sintaxe mudou na versão 1.52. O status JSON pode diferir da listagem normal para Services.
