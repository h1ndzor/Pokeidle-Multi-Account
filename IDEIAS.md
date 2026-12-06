# Ideias (a fazer)

## Para decidir depois

- **Histórico de drops e sessões:** registro por conta que não some ao fechar o app, resumo do dia e exportar CSV.
- **Miniaturas ao vivo:** com uma conta ampliada, mostrar as outras três pequenas, com clique para trocar.
- **Alerta de preço no mercado:** avisar quando um item ficar abaixo do preço escolhido (depende dos dados do mercado que o jogo manda).
- **Perfis:** "Noite" (ULTRA e automações ligadas) e "Jogando" (tudo desligado) com um clique.

## Feito

- **Passe de Batalha: lembrete ou pegar sozinho.** Botão 🎟 Passe, opção "Pegar sozinho" por conta e lembrete às 21h (`src/passe.js`).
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
