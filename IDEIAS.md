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
