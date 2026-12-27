# Crate `dados`: estoque e histórico

Portas de `src/estoque.js`, `estoque-monitor.js`, `estoque-resumo.js`, `history.js`,
`history-command.js` e `period-summary.js`. `js.rs` e `tempo.rs` são apoio (semântica de
JavaScript e calendário civil). Relógio, fuso, disco, preferências e envio entram por parâmetro.

## Testes

`cargo test -p dados` só lê os JSON congelados em `tests/fixtures/`. Para regenerar, rode cada
`tests/gerar-*.cjs` com Node. `period-stats-legado.json` e `period-stats-1.3.json` não são
regenerados: foram gravados uma vez pelo `period-summary.js` de `c6b49ff` (formato anterior ao
histórico) e de `release/1.3`.

Para o JS abrir o que o Rust grava (fora do `cargo test`):

    DADOS_SAIDA=/tmp/saida cargo test -p dados --test compatibilidade
    node rust/crates/dados/tests/conferir-js.cjs /tmp/saida

## O que NÃO é igual

Entrada e JSON
- O `serde_json` recusa o que o `JSON.parse` aceita: número fora do alcance (`1e400`), meio par
  substituto (`"\ud800"`) e mais de 128 níveis. No histórico o resultado é o mesmo (arquivo
  recusado); em `estoque::desserializar` o Rust devolve o estado vazio e o JS aproveitaria o resto.
- Corte de texto que partiria um par substituto (nome > 80, resumo > 300) descarta o caractere;
  o JS deixa a metade.
- Objetos hostis do JS (getter que lança, Proxy) não existem em valores vindos de JSON.

Estoque e monitor
- Número impresso em notação exponencial pelo Rust pode arredondar o último dígito de outro jeito
  num empate: `1099511627776.03125` sai `.0312` no JS e `.0313` aqui (`js::numero`). Relido, é o
  mesmo `double`; só o texto serializado deixa de ser byte a byte igual. O CSV do histórico
  herda o mesmo empate nas taxas enormes (ex.: `135782159664257.62` no JS e `.63` aqui); com
  valores plausíveis (tempo ligado ≥ 1 minuto) a fixture não cai no empate.
- `localeCompare` virou `comparar_ids`, válido só para o alfabeto dos IDs (`A-Za-z0-9_.-`).
- `sessao` é `Symbol()` no JS; aqui é um valor comparado por igualdade: **quem monta a entrada
  precisa dar um número único por conexão**.
- `resultado_resumo` recebe a função de confirmação na hora, em vez de guardar o contrato da
  tentativa. No app é o mesmo controle.
- `ligado`, `ativo` e afins são `bool`: a conversão por "truthiness" é de quem chama.

Histórico
- `valid_day` não consulta o fuso: um dia civil que o fuso pulou inteiro (Samoa, 30/12/2011) é
  recusado pelo JS e aceito aqui.
- "Agora" é obrigatório (não há `new Date()` padrão). `privado` é `bool`.

Comando de histórico
- Duas fases (`iniciar`, `concluir`) em vez de `async`. A autorização (`command-guard`) é
  respondida por quem chama.

Resumo por período
- **Divergência deliberada:** o tempo ligado é limitado a `MAX_VALUE` também nas duas parcelas da
  meia-noite. O `period-summary.js` soma sem limite, grava o valor acima do teto e depois recusa o
  arquivo inteiro. Aqui o dia cheio fica no teto e o arquivo continua legível.
- `flush` confere o texto com a mesma leitura do histórico antes de gravar; se for recusado, devolve
  `Erro::Invalido` e não toca no arquivo (o JS grava sem conferir).
- Horários são `i64` em ms: não dá para passar `NaN` (no JS criaria o dia `NaN-NaN-NaN`).
- O silêncio (`quiet-hours`) é calculado por quem chama.
- O envio é por passos (`iniciar`, `proxima`, `encerrar`), para o app usar envio assíncrono.
- O `TypeError` de leitura mais antiga que a retenção virou `Erro::ForaDaRetencao`.
- A biblioteca não traz implementação de `Disco`: quem a fizer precisa criar o temporário com
  0600 (há um exemplo em `tests/compatibilidade.rs`).

## Comportamentos do original mantidos de propósito (candidatos a corrigir nos dois)

- O resumo por período é reservado **antes** do envio: se o envio falhar, não sai de novo.
- `period-stats.json.tmp` tem nome fixo e não é exclusivo; um temporário esquecido com permissão
  aberta não volta a 0600.
- No histórico, o total de uma conta soma só os dias que têm leitura: uma semana com dias sem XP
  mostra a soma parcial, sem aviso.
- `estoque::ler_entrada`/`registrar` (caminho que o monitor não usa) tratam quantidade ausente
  como zero e saturam a soma em 1e12. O monitor usa só `registrar_confirmado`, que recusa.
