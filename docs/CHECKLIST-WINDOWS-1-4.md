# Teste no Windows — 1.4.0-beta.1

Yuri, instale o build da beta por cima da 1.3 (sem apagar os dados) e confirme a versão no app. Esta versão junta a segurança das preferências, a fila de avisos revalidada e o resumo de estoque. Nada aqui controla o jogo.

## 1. Preferências continuam abrindo e salvando

- [ ] Abra o app com os dados que já existiam: contas, senha, bloqueio e opções devem estar como antes.
- [ ] Mude uma opção em **Ajustes** (por exemplo, um aviso do Windows), feche o app e abra de novo. A mudança deve continuar.
- [ ] No PowerShell, rode `icacls "$env:APPDATA\PokeIdleMulti\preferences.json"` e anote a saída. **Não envie o conteúdo do arquivo.** O esperado é que só o seu usuário apareça com permissão; se aparecerem outros usuários ou grupos (ex.: `Users`, `Everyone`), relate.

## 2. Rascunho do link/token dos avisos

- [ ] Em **Ajustes → Avisos no celular**, digite um texto qualquer no campo de link/token. Não precisa ser um link de verdade.
- [ ] Tente salvar ou remover a senha local com a senha atual errada: o rascunho do campo de avisos deve continuar lá.
- [ ] Bloqueie o app e desbloqueie: o campo de link/token deve estar vazio.

## 3. Fila de avisos revalidada

- [ ] Com os avisos no celular configurados, use **Testar** e confirme que a mensagem chega ao canal escolhido.
- [ ] Desligue um tipo de aviso (por exemplo, **Drops raros**) e confira que ele não chega mais; religue depois.
- [ ] Troque o canal, o chat ou o link/token: avisos que estavam esperando para o destino antigo não devem sair no destino novo. Desligar **Avisos no celular** de uma conta deve impedir os avisos dessa conta.

## 4. Resumo do estoque (a cada 6 h)

- [ ] Em **Ajustes → Avisos no celular**, confira a opção **Resumo do estoque (a cada 6 h)**: ela começa desligada e mostra o aviso de que ainda não há leitura confirmada do estoque no jogo.
- [ ] Deixe desligada e confira que nenhum resumo é enviado.
- [ ] Se ligar, espere o período; **não estranhe se nada chegar**, porque a leitura do estoque no jogo ainda não foi confirmada. Se chegar, anote o canal, o horário e o texto. Desligue a opção e reinicie o app para confirmar que ela continua desligada.

**Se falhar:** mande a versão do app e do Windows, o passo que falhou, a hora aproximada e a mensagem exibida. Se puder, envie uma captura com nomes, endereço e dados de conta ocultos. Não envie senha, código, impressão de pareamento, chave ou o conteúdo de `preferences.json`.

Mais detalhes: [Guia de release](GUIA-RELEASE.md) e [Checklist da 1.3](CHECKLIST-WINDOWS-1-3.md).
