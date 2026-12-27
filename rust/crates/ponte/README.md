# ponte

Junta os crates e atende às telas de `src/*.html`. Não abre janela, página nem rede: devolve `Efeito`s, e `rust/app` executa.

| Módulo | O que faz | Origem |
| --- | --- | --- |
| `telas` | As 10 telas da janela e o relatório, o nome de cada webview e o único endereço que cada uma pode ter | conferência de origem do `main.js` |
| `catalogo` | Os 131 pedidos: 85 funcionam, 46 respondem "ainda não disponível" | `main.js`, `command-guard.js` |
| `nucleo` | Atende os pedidos e guarda o estado | `ipcMain.handle('command')` |
| `leitura` | Mensagens do jogo e consulta a cada 20 s, por conta. Só lê | a parte de leitura de `createMonitor` (`monitor.js`) |
| `guardados` | Histórico por dia e contadores de raros no disco | `flushRare`, `history-command.js` |
| `estado` | O que as telas recebem | `state()`, `publishRail`, `publishCards` |
| `bloqueio` | Senha do app: arquivo, sorteio e o que muda com ele travado | `password-lock.js`, `enterLock()` |
| `desenho` | Onde fica cada webview | `layout()` |
| `uso` | CPU e memória do programa e de cada conta, a cada 3 s | `measureUsage`, `process-usage.js` |
| `relatorio` | Relatório flutuante: lugar da janela e modo mini | `report.js`, `openReport`, `changeMiniReport` |
| `monitores` | Lugar das janelas com monitores de escalas diferentes | nova; no Electron quem faz isso é o Chromium |
| `vaga` | A janela do relatório não entra depois que o app começou a fechar | nova |
| `config` | Padrões e carga campo a campo das preferências | `let config` até `config = loaded` |
| `preferencias_app`, `disco` | Abrir, preservar, gravar e recriar o arquivo | `save()`, `offerPreferencesReset()` |
| `navegacao` | O que cada webview pode abrir | app de teste revisado (`9b39f8c`) |

Fixtures: `node tests/gerar-config.cjs` e depois `node tests/gerar-estado.cjs`. Os dois executam trechos reais do `main.js`.
`node --test ../../app/ci/sonda.test.cjs` roda a consulta de verdade em documentos falsos, dentro e fora do jogo.
`node tests/gerar-leitura.cjs` roda o `createMonitor` real com mensagens sintéticas, e `node tests/gerar-relatorio.cjs`, o `report.js`.

## Diferenças conhecidas

- Preferências com tipos impossíveis pela tela (uma lista no lugar de uma cor, por exemplo) são recusadas; o JavaScript às
  vezes as converte em texto e aceita.
- O endereço salvo passa pelo leitor de `regras`, que recusa servidores com letras fora do ASCII.
- As chaves do arquivo saem em ordem alfabética.
- Antes da primeira leitura a conta fica "aguardando" (`game` nulo); o JavaScript mostra "em jogo" com campos vazios.
- Um voto só é anotado se o jogo estava na tela antes e depois. No JavaScript, sair para o login também conta como voto.
- A consulta não roda em páginas de login nem enquanto outra página abre, e o texto que roda confere o endereço de novo
  dentro da própria página, antes de ler ou escutar algo (`CONSULTA`; o `PROBE` vai dentro dela sem mudança). Só a conexão de `pokeidle.io` é lida.
- A memória é lida junto com a CPU, a cada 3 s; o JavaScript a renova a cada 20 s. Nos dois, a CPU é a parte da máquina
  inteira (medido no Electron 44: um núcleo ocupado em 4 dá 25%), embora o painel Desempenho diga "100% equivale a um núcleo".
- A recarga automática por memória não existe: `memory-options` é recusado e a opção abre sempre desligada, mesmo que o
  arquivo diga "ligada". O que falta para ela existir está em `rust/montagem-plano.md`.
- Quando o Windows recusa a bandeja ou o "manter acordado", a tela recebe o motivo como erro; o JavaScript responde sucesso.
- O modo econômico é gravado na hora, mas os argumentos do WebView2 só valem na abertura; no JavaScript vale na hora.
- "Abrir no navegador" usa sempre o navegador padrão; a escolha por conta (`browsers`) é da etapa 4 e a tela mostra "padrão".
  Um endereço salvo com espaços, aspas ou acentos vira o oficial antes de sair do app.
- O que ainda não existe aparece desligado, mesmo que o arquivo diga "ligado". O valor do arquivo é preservado.
- Backup: a exportação só leva campos da lista de permissão, inclusive dentro de objetos aninhados (ao contrário do app atual, que ainda leva, por exemplo, `notify.token`; a fixture `preferencias` foi ajustada para essa diferença). Ao restaurar, `startWithWindows`, `autoHunt`, `passeAuto`, `torreAuto`, `torreSwap` e o atalho global ficam desligados mesmo que o arquivo diga o contrário; `autoRecover`, `keepAwake`, `memory.enabled`, `periodSummary.daily/weekly`, `alerts`, `notify`, `accountAlerts`, `alertRules`, `torreAuto.remind`, `passeRemind` e `enabled` nunca ligam o que estava desligado; `privateAlerts`, `quietHours` e agenda ligados não são desligados. A aplicação continua tudo ou nada, com a cópia em `preferences.antes-do-backup.json`.
