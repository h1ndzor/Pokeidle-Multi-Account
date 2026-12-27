# Checklist no Windows — PokeIdle Multi 1.1.0-beta.1

> **Histórico — não execute.** Esta versão tem funções que agem no jogo sozinhas, proibidas pelos Termos do jogo desde 27/12/2026 e retiradas na 1.5.0-beta.1. Use o [checklist da 1.5](CHECKLIST-WINDOWS-1-5.md).

Use **contas de teste**. As opções novas começam desligadas; ligue uma de cada vez e anote o que aconteceu. A versão instalada aparece em **Ajustes → Sobre**.

## 1. Atualizar da beta.9 para a 1.1.0-beta.1 pelo botão

1. Abra o app desbloqueado e vá a **Ajustes → Atualizações**. Confira que o canal é **Beta** e clique em **Verificar**.
2. Espere o download. Quando aparecer **Atualizar** (ou **Reiniciar agora** em Ajustes → Atualizações), clique para fechar, instalar e reabrir sozinho.
3. Se alguma conta estiver na arena do Boss, na Torre, no Místico ou no Safari, o app pergunta antes e pode esperar. Escolha esperar ou confirme quando nenhuma conta estiver nesses lugares.
4. Ao reabrir, confira em **Ajustes → Sobre** a versão **1.1.0-beta.1** e se as contas continuam logadas. O cartão **Novidades da versão** deve aparecer uma vez; dispense com o botão.
5. Se a atualização não aparecer ou falhar, anote a mensagem e a hora. Como alternativa, use o instalador completo pelo [guia de release](GUIA-RELEASE.md).

## 2. Lives no app (conta de teste)

1. Abra **Farming → Lives no app (experimental)**. Tudo deve começar desligado.
2. Leia o aviso, marque **Entendo o risco** e ligue **Ligar Lives no app**. Entre na Twitch ou na Kick pelo app, se ainda não tiver login nessas janelas.
3. Em **Quantas lives**, teste limites baixos (por exemplo, 1 na Twitch e 1 na Kick; o máximo é 2 e 4). Clique em **Abrir lives oficiais agora**.
4. Na lista, confira plataforma, canal, estado, saldo de pontos, baú pronto, último resgate e erro. Teste **Fechar** e **Recarregar**.
5. Em **Economia**, teste **Qualidade 160p** (as lives fecham e precisam ser abertas de novo), **Poupar dados** e **Esconder o chat** (pode esconder o botão do baú). Ligue o **Vigia de memória** e veja se o aviso de 85% aparece quando o PC passar desse uso.
6. Em **Recompensas**, ligue uma por vez: **Pegar o baú de pontos sozinho**, **Mostrar o saldo de pontos** e **Pegar o Daily Reward da Kick**. Observe se aparece erro na live e se a ação pausa depois de 3 falhas seguidas. **Não sabemos se os pontos contam neste modo**; confirme com a conta de teste.
7. Clique em **Sair da Twitch e da Kick**: deve aparecer a confirmação nativa, com **Cancelar** como padrão. Teste cancelar e depois confirmar. Depois de confirmar, o login das Lives deve ser apagado e as Lives desligadas.
8. Feche e abra o app: as opções das Lives devem voltar desligadas e o aceite do risco desfeito.

## 3. Auto hunt v2 só sugerir

1. Em **Ajustes → Por conta**, escolha uma conta que esteja caçando na grade e com a extensão **/hunt** carregada.
2. Na seção **Auto hunt v2 (experimental)**, confira que começa desligada. Ligue **Sugerir a melhor hunt** e mantenha o modo **Só sugerir**.
3. Espere alguns ciclos (o app consulta o jogo a cada 30 segundos). Veja se aparecem o evento de XP, a **melhor hunt** sugerida e os minutos de hoje. Quando não houver sinal, deve aparecer “Sem evento detectado” ou “Sem dados para sugerir”, sem trocar de hunt.
4. Confirme que, em **Só sugerir**, o app **nunca troca de hunt**. Se faltar sinal, anote só os nomes dos campos ou seletores envolvidos, sem dados da conta.
5. Só depois de validar a sugestão, teste **Trocar sozinho**: ele exige **Voltar à última hunt** ligado em **Ajustes → Contas** e uma confirmação por conta. Cancele o diálogo uma vez e depois aceite; confira uma troca, a limpeza do `?hunt=` e a confirmação de XP. Ao reiniciar o app, a autorização deve ser pedida de novo.

## 4. Modo estrito de sites (login e voto)

1. Em **Ajustes → Bloqueio**, confira que **Modo estrito de sites (experimental)** começa desligado e ligue. As contas recarregam.
2. Com o modo ligado, as contas só abrem o site do jogo e os logins conhecidos (Google, Discord, Twitch e Kick). Outros links vão para o navegador externo; com **No aplicativo**, devem ser bloqueados com aviso.
3. Em ambiente de teste, faça login (Google/Discord) e vote nas contas 2–4 pelo popup do jogo (IdleHub/TopIdle). Entre também na Twitch e na Kick para as Lives.
4. Se o login ou o voto não funcionar, desligue o modo estrito e anote o site e o endereço que falhou.

## 5. Ocultar jogos ao minimizar

1. Em **Ajustes → Desempenho**, confira que **Ocultar jogos ao minimizar ou esconder a janela (experimental)** começa desligado e ligue, com as quatro contas caçando.
2. Minimize a janela (e teste também com **Fechar = esconder na bandeja** ligado). As telas dos jogos devem sumir.
3. Espere alguns minutos: a caça deve continuar e as contas não podem cair nem desconectar. Compare CPU e RAM no Gerenciador de Tarefas antes e depois; a economia real depende do jogo e do PC.
4. Restaure a janela pelo ícone da bandeja: os jogos devem voltar ao normal.

## 6. Aviso de live encerrada (quando existir)

Esta opção pode ainda não estar nesta versão; quando aparecer, faça o teste abaixo.

1. Em **Ajustes → Alertas**, confira se a opção **Live oficial terminou** (Windows e/ou celular) começa desligada e ligue para uma conta de teste.
2. Com uma live oficial da Twitch ou da Kick no ar e duas contas acompanhando, espere o jogo confirmar o fim da live. Deve chegar **um aviso por canal**, sem nome de canal, nick ou conta no texto.
3. Veja se o aviso fica em **Atividade** e se não se repete na reconexão. O início da live é uma opção separada.
4. Com **Não incomodar** ligado, o aviso deve ficar só em **Atividade**, com a marca **🔕 silenciado**. No **Modo privacidade**, o texto passa a ser só “Aviso de uma conta”.
5. Se o jogo apenas remover a live da lista, sem confirmar o fim, o aviso não aparece. Anote se o jogo informa o fim de forma explícita.

## Também conferir na interface

- Barra a 100%, 125% e 150% de escala do Windows, perto de 1100 px de largura, com quatro contas, nomes e taxas compridos, Sniper e trilho aberto: veja se há corte ou sobreposição e se o foco do teclado (Tab) passa por todos os controles.
- Minimizar, esconder na bandeja e restaurar as telas; confira o consumo real e se a caça continua.
- Diálogos nativos: confirmação de saída da Twitch/Kick, menu de **Trocar sozinho** em **Por conta** e o aviso de memória na tela de Lives.

Se algo falhar, anote a **versão**, a **tela**, a **escala do Windows**, **o que você fez** em ordem, o que esperava e o que aconteceu. Tire um **print da janela inteira** (oculte dados pessoais antes de compartilhar). Para o relato, use **Ajustes → Registro de erros → Copiar relatório de problema** e confira o texto antes de enviar.
