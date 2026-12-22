# Teste no Windows — 1.3.0-beta.1

Yuri, instale o build da beta e confirme a versão no app. O painel só consulta dados; não controla o jogo.

- [ ] Instale o Tailscale no PC e no celular e conecte os dois à mesma rede privada. No console do Tailscale, habilite **MagicDNS** e **HTTPS Certificates**. Confira no [guia de instalação](MOBILE-SETUP.md) como restringir o acesso à porta 443 do PC só ao celular. Não use Funnel nem abra portas no roteador.
- [ ] Configure a senha do app e desbloqueie-o. Em **Ajustes → Celular → Verificar Tailscale**, confira o resultado. Se faltar algum requisito ou já houver rota na porta 443, pare e anote o aviso. Informe a origem HTTPS do PC (ex.: `https://painel.rede.ts.net`, sem barra no fim), salve, ligue o acesso e confirme no PC.
- [ ] Verifique de novo. Copie o comando do **Serve** que o app mostrar e rode-o manualmente no PowerShell. Confira se diz que está disponível só na rede privada e aponta para a porta local atual. Deixe o terminal aberto.
- [ ] No celular conectado ao Tailscale, abra a origem HTTPS sem ignorar alertas de certificado. Instale o painel pela opção **Adicionar à tela inicial** do Chrome (Android) ou do Safari (iPhone) e abra pelo ícone.
- [ ] Gere o código no PC. Digite os 8 dígitos no celular em até 90 segundos. Compare os quatro grupos da impressão nos dois aparelhos. Se forem iguais e o pedido for seu, aprove no PC; se não, negue.
- [ ] No **Resumo** e nas abas de cada conta, confira equipe, local, XP/h, drops e avisos com o PC. Veja se trocar de conta mostra os dados certos e se o estoque segue “ainda não disponível”.
- [ ] Bloqueie o app no PC e confira se o celular limpa os dados e mostra **Bloqueado no PC**. Se aparecer erro de conexão, anote a mensagem exata e se ainda há dados visíveis. Encerre o Serve com **Ctrl+C** e verifique se a rota sumiu, como no guia.
- [ ] Desbloqueie o app; se o acesso tiver encerrado, repita a configuração da sessão e pareie de novo. Com o painel aberto no celular, use **Revogar** no PC. Confirme que os dados somem e que reabrir o painel não recupera o acesso sem novo pareamento.
- [ ] Para terminar, encerre o Serve com **Ctrl+C**, confira se a rota sumiu e desligue o acesso no app.

**Se falhar:** mande a versão do app, do Windows e do Tailscale, o modelo/sistema do celular e navegador, o passo que falhou, a hora aproximada e a mensagem exibida. Se puder, envie uma captura com nomes, endereço da rede e dados de conta ocultos. Não envie senha, código, impressão de pareamento ou chaves.

Mais detalhes: [Guia de instalação e encerramento](MOBILE-SETUP.md) e [Segurança do acesso móvel](MOBILE-SECURITY.md).
