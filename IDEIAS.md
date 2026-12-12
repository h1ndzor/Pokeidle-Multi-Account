# Ideias (a fazer)

## Ainda falta na UI v3

- **T4 — Atividade e Objetivos:** renovar as duas páginas. O histórico da sessão e as tarefas já existem.
- **T5 — Ajustes:** adicionar busca e uma seção de **Aparência**. Por enquanto, a paleta fica em Desempenho.
- **T6 — Farming e Automação:** renovar as páginas; a beta 3 reaproveita os controles existentes.
- **T7 — Paleta de comandos:** abrir ações e páginas com **Ctrl+K**.

## Fila pós-UI

- Perfis de desempenho (como Noite e Jogando).
- Resumo diário, histórico com gráficos e cálculo de lucro líquido.
- Medida de RAM comparável à do Gerenciador de Tarefas do Windows.

## A fazer

- **Auto hunt (XP):** por conta, olha na extensão /hunt qual é a melhor hunt de XP/h para o pokémon em campo e leva a conta sozinha para lá (o app já volta para uma hunt pelo atalho `?hunt=` do jogo).
- **Auto farm (Outland):** por conta, leva a conta para o Outland mais alto que ela aguenta, para farmar drops (os degraus de cima multiplicam a chance dos fragmentos). "Aguenta" = continua abatendo sem ficar parada no Centro; se travar (sem abates, desmaios), desce um degrau.
- **Kick: priorizar os canais seguidos.** Na troca automática de live, ir primeiro para as lives oficiais de canais que a conta da Kick segue (ou de uma lista de prioridade escolhida no app), em vez da mais vista, para os pontos não se espalharem: os pontos da Kick são de cada canal. Só cair para outra live oficial quando nenhum canal seguido estiver no ar.
- **Estoque de pokébola, poção e revive:** por conta, avisar antes de acabar. Sem poção e revive a conta fica parada no Centro, porque o "Voltar à hunt" do jogo só volta enquanto houver um dos dois na mochila.
  - **De onde vem (estudado no código do jogo):** o app já recebe tudo pelo WebSocket, sem clicar em nada. O estado da conta traz `balls` (quantidade por bola), `items` (quantidade por item) e `automation` (o que cada automação usa: `ballIds`, `reviveIds`, `potionIds`, e se "Lançar", "Usar Revive" e "Usar Poções" estão ligados). Os nomes vêm no `welcome` (`catalogoBolas` e `itensNossos`, com categoria `revive` ou `heal`).
  - **Conta certa:** somar só o que a automação da conta usa e medir o gasto por hora, para mostrar quanto tempo dura (ex.: "bolas: 9 dias"). Número solto engana: a Rezix gasta umas 2.000 Ultra Balls por hora com "Lançar sem Parar" (medido em 08/12; 469 mil dão uns 9 a 10 dias), e poção e revive quase não mexem.
  - **Avisos:** na hora, quando um grupo for durar menos de 24 h, zerar, ou a automação desligar; e um resumo a cada 6 h com a duração de bolas, poções e revives de cada conta (no celular também).
  - **No painel:** duração do estoque por conta no Resumo e na página Por conta.
  - **Depois, se quiser:** repor sozinho na loja do NPC (o jogo compra com `shop.buy`), com teto de gold por dia. Só com o seu ok.

## Para decidir depois

- **Modo leve sem navegador** (só a conexão com o servidor do jogo): estudo de viabilidade. Riscos: falar direto com o servidor e mexer nos logins/tokens. Fere a regra de agir só pelos botões do jogo; só com decisão do Yuri.
- **Limite de FPS por conta:** o `webContents.setFrameRate` do Electron 44 só vale com renderização offscreen ([documentação oficial da v44.12.0](https://github.com/electron/electron/blob/v44.12.0/docs/api/web-contents.md#contentssetframeratefps)); não serve nas views normais. Procurar outro jeito seguro.

- **Histórico de drops e sessões:** registro por conta que não some ao fechar o app, resumo do dia e exportar CSV.
- **Miniaturas ao vivo:** com uma conta ampliada, mostrar as outras três pequenas, com clique para trocar.
- **Alerta de preço no mercado:** avisar quando um item ficar abaixo do preço escolhido (depende dos dados do mercado que o jogo manda).
- **Painel no celular em tempo real:** ver pelo celular, ao vivo, tudo das 4 contas que hoje só aparece no PC: Resumo (onde está, XP/h, Gold/h, abates, capturas, shinies, drops), últimos avisos, Diárias, Torre, pokémon em campo e equipe (nível, XP/h, inclusive quem sobe com Exp. Share) e anúncios do mercado.

## Do Hubzy (hubzy.io) — ideias para copiar

Pode se inspirar na organização das telas; nunca copiar código, textos, imagens ou o visual idêntico deles.

- **Farm de Twitch e Kick dentro do app, 24 h:** pontos, baús, qualidade mínima (160p), várias lives ao mesmo tempo e resgate dos bônus do jogo. A2a e A2b feitas: login e leitura isolados, com tela nas Configurações. Etapa B parcialmente feita: baú automático opcional no canal assistido, ainda sem teste real do clique. Faltam bônus do PokeIdle, vários canais, 160p e Kick interna. A qualidade de 160p via configuração do player ficou de fora porque exigiria escrever no armazenamento da página.
- **Avisos novos:** venda concluída no mercado, mensagem privada (DM), live parou; shiny com espécie e IV.

## Feito

- Painel com atenção imediata, pulso das contas, objetivos, monitor local e histórico recente.

- Contas: barra única com Grid/Colunas/Foco, engrenagem por conta, coluna direita recolhível no Foco e cartão de recuperação no quadrante com falha.
- Casca da UI v3: trilho por página, contas numeradas agrupadas, barra de status e paletas Gelo, Brasa e Névoa.
- Início: resumo das contas em painel, monitor de recursos e atividade recente.

- Trilho lateral recolhível e barra de status com acesso ao relatório flutuante.
- Iniciar com o Windows, com abertura escondida quando a bandeja está ligada.

- **Visual Pulso:** Configurações em cinco grupos, com diagnóstico de versões em Sobre (feito). Barra e Configurações renovadas, com fontes e ícones livres.
- **Grid, Colunas e Foco:** escolha na barra entre grade, contas lado a lado ou uma conta ampliada.
- **Atividade e Objetivos:** histórico de avisos da sessão com filtros; tarefas diárias e semanais, com progresso e horários de reinício. A virada semanal acontece no domingo às 00:00 (Brasília).
- **Avisos:** lembrete de objetivo próprio pendente na última hora e botão para testar a notificação do Windows.

- **Relatório flutuante:** pulso e números por conta, RAM total e clique para ampliar. Para depois: shinies vistos/capturados por mapa, mochila e pontos de Twitch/Kick.

- **Fechar = esconder na bandeja:** opção desligada por padrão para manter as contas caçando ao fechar a janela, com Abrir e Sair no ícone perto do relógio.

- **Modo leve (cartões):** no grid, as contas fora de foco mostram cartões com números legíveis e avisos, mas em **Por conta** dá para escolher quais continuam mostrando o jogo. Um clique no cartão troca o foco. A página continua rodando para manter a caça, por isso a memória não cai.

- **Recarga automática nunca na conta em foco:** a recarga de memória/agendada pula a conta ampliada e espera sair do foco, sem bloquear as demais (`src/monitor.js`). A recarga agendada oferece intervalos de 30 min a 24 h.
- **Passe de Batalha: lembrete ou pegar sozinho.** Botão 🎟 Passe, opção "Pegar sozinho" por conta e lembrete às 21h (`src/passe.js`).
- **Escolha por andar da Torre:** implementada por conta, desligada por padrão, com sondagem local e abstenção quando a decisão não é segura. Validação real no Windows pendente (ver checklist).
- **Desafio da Torre: lembrete ou entrar sozinho.** Entrada diária automática por conta, com andar escolhido, e lembrete às 16h (`src/torre-auto.js`).
- **Avisos no celular:** Discord, Telegram ou ntfy, por tipo (`src/remote-alerts.js`).
- **Conta parada ou lenta:** sem abates na hunt há 8 min e ritmo caindo para menos de 40% da hora anterior (`src/game-watch.js`, `src/monitor.js`).
- **Diárias:** lista de voto, Passe e Torre por conta, com botão para cada item.
- **Conta principal da Torre:** troca e entrada automáticas saíram das Contas 2 e 3 e foram para a Conta 4.
- **Torre: horário e lembrete por conta:** entrada a partir do horário escolhido e lembrete com liga/desliga e horário (`src/torre-auto.js`).
- **Torre: o escolhido volta depois de desmaiar:** desmaio não muda a escolha; no fim, depois da cura, ele volta ao campo (`src/torre-swap.js`).
- **Página Por conta:** todas as opções de cada conta num lugar só, no estilo do Rotom Sniper.
- **Lugar de cada conta na grade:** escolhido pelo app (a ordem vale para a grade, a barra e as listas); nome e cor já existiam.
- **Telegram:** botão "Descobrir meu chat".
- **Alerta falso do GitHub:** token de mentira trocado nos testes.
- **Vigia da Kick:** script no Firefox (Violentmonkey) manda live, player, login e pontos para o app (127.0.0.1); avisos quando para e troca sozinha para outra live oficial quando a atual acaba (`src/kick-*.js`). A conferir ao vivo: de onde sai o saldo de pontos na página da Kick.
- **Avisos separados:** "Últimos avisos das contas" e "📺 Avisos da Kick" em quadros separados, com rolagem (até 150 de cada).
- **Kick: Daily Reward sozinho:** a aba mais antiga abre o Daily Reward e resgata quando liberar (script 1.2.0).
- **Kick: pontos parados e recarga:** o aviso de pontos só conta desde que a aba chegou no canal; aba em segundo plano não é mais recarregada em ciclo.
- **Sniper:** aviso de compra sem "N×" repetido no nome e sem "por 0".

- Torre: implementada distribuição do AoE por chefe, com prioridade de resgate quando restam menos de três vivos e bônus de 15% na troca contra múltiplos oponentes.
- **Registro de erros:** arquivo rotativo com o que deu errado no app e nas contas, com senhas, cookies e endereços mascarados; tela em Ajustes → Registro de erros com Atualizar, Copiar, Abrir pasta e Limpar (`src/app-log.js`). Para pedir ajuda, a pessoa copia as últimas linhas e as envia.
- **Relatório de problema:** em Ajustes → Registro de erros, o botão **Copiar relatório de problema** gera um texto de diagnóstico sem dados pessoais (versões, sistema, RAM, contas só pelo número e pelo estado, opções de desempenho, tamanho da janela e os últimos 50 eventos do registro) e copia para a área de transferência; o texto inteiro passa pelo filtro do registro e a pasta do usuário vira `%USERPROFILE%` (`src/problem-report.js`).
- **Backup das configurações:** exporta as configurações para um arquivo JSON e importa de volta, sem senhas, logins das contas nem avisos do celular; tela em Ajustes → Backup com confirmação, cópia `preferences.antes-do-backup.json` para desfazer e reinício para valer (`src/backup.js`, `src/backup-session.js`).
- **Não incomodar e modo privacidade:** em Ajustes → Alertas, uma janela de horário (relógio do computador, pode atravessar a meia-noite) em que os avisos do Windows e do celular ficam só na Atividade, marcados como silenciado, menos shiny e lendário; e o modo privacidade, que faz os avisos saírem sem detalhes da conta (`src/quiet-hours.js`).
- **Novidades da versão:** depois de uma atualização, Ajustes → Sobre mostra uma vez as novidades da versão instalada (a seção dela no `ATUALIZACOES.md`), com indicador **nova** na aba e botão **Dispensar**; na primeira execução nada antigo aparece (`src/release-notes.js`).
