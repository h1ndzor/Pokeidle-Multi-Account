# torre — decisões da Torre

## O crate tem duas partes

1. **`escolha`**: porta fiel de `src/torre-escolha.js` (as seções "política
   pura", mais abaixo).
2. **As decisões da Torre** (entrada diária, troca de pokémon, escolha por
   andar e lembrete): **não são porta**. O JavaScript foi reprovado quatro vezes, e
   aqui elas foram refeitas com uma regra só: **na dúvida o app não age**.

Nada disso está ligado ao app, à página do jogo ou ao disco.

# Decisões da Torre

| Módulo | O que decide |
| --- | --- |
| `retrato` | a fotografia estrita do jogo que entra nas máquinas |
| `sessao` | de quem é a conta agora e desde quando cada leitura vale |
| `entrada` | conferir, ir ao Centro, curar, entrar uma vez e voltar para a hunt |
| `troca` | trocar de pokémon durante a subida e devolver o escolhido no fim |
| `escolha_andar` | quando dá para aplicar a política `escolha` |
| `lembrete` | avisar que a Torre de hoje não foi feita |
| `registro` | o que já foi tentado ou feito, por jogador e dia |
| `torre` | junta tudo: uma intenção por vez, reconferida antes de virar ordem |

## Como usar

```text
retrato novo ─► passo() ─► Intencao ─► retrato lido DE NOVO ─► autorizar() ─► Ordem ─► executar
     ▲                                                                                   │
     └───────────── o efeito só conta quando aparece num retrato posterior ◄─────────────┘
```

- `Torre::passo(retrato, registro)` propõe no máximo uma `Intencao`, que vence
  em 2 s (1 s para o "Sim"). Uma leitura que falhou entra como `None`: isso
  invalida o que estava em curso.
- `Torre::autorizar(intencao, retrato, registro)` refaz a decisão inteira com
  um retrato novo. Só sai `Ordem` se a página foi lida de novo e a resposta for a
  mesma ação, da mesma sessão e sem toque da pessoa. A ordem vale uma vez.
- `Torre::pedir(pedido, sessao, …)`: `sessao` é a que `Torre::sessao()` devolvia
  quando o botão foi desenhado. Se a conta mudou desde então, o pedido é recusado.
- Bloquear, desligar, mudar qualquer opção, trocar de jogador, reconectar,
  recarregar a página, ficar 60 s sem estado ou voltar o relógio muda a geração:
  tudo o que estava em curso morre, e só vale o que o jogo disser depois.
- `GravarEnsaio`, `GravarTentativa` e `GravarFeita`: grave no disco o `Registro` devolvido por
  `Registro::com` e **só depois** passe a usá-lo. A máquina espera ver a própria
  marca antes do "Sim"; se o disco falhar, não há "Sim". O ensaio grava antes de
  a conta sair da hunt e não conta como tentativa.

## Quem autoriza o gasto

- **Automática:** `preferencias.entradaDe` guarda o jogador que estava na conta
  quando a pessoa ligou a opção. Ausente ou de outro jogador, a automática não
  entra e avisa. Quem desligar e ligar de novo grava o jogador atual.
- **Botão:** vale para a sessão da tela, uma vez.
- **Repetir depois de dúvida:** `Entrar { apesarDe }` leva o nome da tentativa que a
  pessoa viu. Se a marca do dia for outra, ou nenhuma, é recusado.
- Troca de pokémon, escolha e lembrete continuam valendo por conta: não gastam.

### Obrigações de quem ligar isto ao jogo

O crate não enxerga a página. Estas garantias dependem de quem monta o retrato e
executa a ordem, e **ainda não existem**:

- `Lido.em` e `hpEm` são a hora em que o **jogo** disse aquilo, nunca a da
  releitura. HP é datado por pokémon.
- `None` é "não sei". Campo vindo inválido não pode repetir o valor antigo.
- `abertaPor` e `criadaPor` só recebem o número da ordem se a janela ou caixa
  surgiu dela, sem existir antes. `id` muda se o miolo for trocado.
- `Controle::Livre` é só para o controle único, visível, habilitado e no topo.
- `textos` leva **todos** os textos da caixa, inclusive os que não se esperava.
- Quem executa reconfere sessão, toques, validade e os campos da ação no mesmo
  instante do clique, dentro da página. Entre a ordem e o clique ainda há um
  intervalo que este crate não elimina.
- Um só `Registro` para todas as contas, e uma gravação por vez. Nome com outra
  maiúscula ou espaço é o mesmo jogador; duas grafias no mesmo dia deixam o
  registro em dúvida, e ninguém entra.
- `entradaDe` é gravado junto com o clique que liga a opção, com o jogador da
  sessão da tela, e nunca preenchido depois por conta própria.

## Indisponível até alguém ver o jogo real

- **Entrada paga.** Cada `Homologacao` traz a versão do jogo e o preço de cada
  andar, conferidos por uma pessoa. A versão é reconferida em cada passo:
  se mudar, mesmo para outra homologada, a tentativa para. Ela vai também na ordem
  do "Sim", para quem executa conferir no clique. Preço diferente não é pago. `VERSOES_HOMOLOGADAS` está vazia, então `Torre::nova` nunca
  chega a "Sim", nem no automático nem no botão: nem sai da hunt. Os textos da
  caixa foram lidos no cliente público 1.572.14, em português; tela, preço
  cobrado, débito e traduções **não foram confirmados** no jogo. `com_versoes`
  existe para ensaio e para a homologação.
- **Fechar recompensa.** Não existe essa ação. O app não tem como provar que um
  painel é novo e não o mesmo redesenhado, então avisa e deixa para a pessoa.
- **Apertar "Não".** Não existe. Caixa estranha fica como está.
- Conferir, trocar, escolher e lembrar decidem sem essa trava, mas também só
  foram exercitados com dados inventados.

## Divergências do JavaScript, de propósito

"Repositório" é o `src/` desta branch. "Última tentativa" é
`feat/v14-torre-opus` (c4f5023), reprovada em 24/12.

| Assunto | Repositório | Última tentativa | Aqui |
| --- | --- | --- | --- |
| Caixa de confirmação | título que fale em Torre | título exato e valores compatíveis | todos os textos idênticos aos esperados para andar, custo e saldo |
| Preço ou saldo ilegível ou que muda | seguia | cancela | cancela; ilegível nem sai da hunt |
| Marca do dia | por conta, depois de entrar | por jogador, antes do "Sim" | por jogador, antes do "Sim" |
| `torreAuto.done` de versões 1.x | feita para a conta | feita para a conta | data sem dono: ninguém entra sozinho naquele dia, em conta nenhuma |
| Quem autoriza a automática | quem estiver na conta | quem estiver na conta | só o jogador que ligou |
| Teto de preço | não há | não há | tabela conferida na homologação |
| Repetir depois de dúvida | sozinho, 10 min depois | botão Entrar | só para a tentativa que a pessoa viu |
| Falha depois de sair da hunt | de 10 em 10 min, sem limite | de 10 em 10 min, sem limite | cinco vezes por dia, por jogador |
| Entrada manual perto das 18h | aceita | aceita | não começa nos 5 minutos finais e para nos 30 segundos finais |
| Equipe | clicava em curar e seguia | conferia, mas aceitava prova parcial | todos com vida cheia, dita há no máximo 2 min, até a ordem do "Sim" |
| Desligar durante a subida | ainda voltava | ainda voltava | encerra tudo, inclusive a volta |
| Pessoa mexe durante a subida | volta assim mesmo | volta assim mesmo | volta depois de um minuto sem toque |
| Recompensas no fim | até 20 cliques | até 24 cliques | nenhum clique, e tela aberta cancela a volta |
| Página recarregada depois da subida | ainda voltava | ainda voltava | não volta: um toque pode ter se perdido |
| App aberto no meio da subida | trocava | trocava | troca só a partir do próximo andar |
| Vida zerada que chega depois da troca feita pelo jogo | tolerava 5 s | tolerava 5 s | vira escolha da pessoa; não devolve |
| Devolver o escolhido | insistia a cada 10 s | insistia a cada 10 s | um pedido só, em até 3 min, e só com a hunt ou o Centro na tela |
| AoE pedido e sem selo | supunha coberto | abstinha-se uma vez | abstém-se até o jogo mostrar o selo |

O custo dessa regra é fazer menos: o app vai deixar de agir em casos em que
teria dado certo.

## Onde cada achado virou teste

Prefixo do nome: `a` auditoria de 23/12, `g1`/`g2` revisões G8, `d` D2, `o1`/`o2`
Opus r1/r2, `p` pré-revisão deste crate, `r` revisão final. Além destes, `entrada.rs` tem duas matrizes (13 invalidações em 8
passos, antes e depois de cada um, e toque em 7 passos), e `aleatorio.rs` roda
4.000 roteiros sorteados contra um juiz que não olha a máquina.

| Achado da auditoria | Testes |
| --- | --- |
| 1 · "Sim" de outra operação | `a01_*`, `g2_caixa_que_apareceu…`, `o2_a2_*` |
| 2 · desligar ou reduzir | `a02_*`, `g1_desligar_e_religar…`, as duas matrizes |
| 3 · conta reciclada | `a03_*`, `g1_marca_de_ana…`, `g1_aviso_de_ana…`, `o1_a3_*` |
| 4 · estado antigo | `a04_*`, `d_4_*`, `o1_a4_*`, `o2_a4_*` |
| 5 · fim da subida | `a05_*`, `d_5_*`, `o1_m1_*`, `o2_m1_*`, `o2_m2_*` |
| 6 · bloqueio | `a06_*` (entrada, troca, escolha), `d_6_*`, `g2_n5_bloqueio…` |
| 7 · equipe parcial | `a07_*`, `d_7_*`, `retrato_estrito…` |
| 8 · nota atrasada | `a08_*`, `d8_*`, `intervalo_minimo…` |
| 9 · linha errada | `a09_*` |
| 10 · cura | `a10_*`, `o1_a1_*` |
| 11 · recompensa repetida | `a11_*` (a ação não existe) |
| 12 · conteúdo que muda | `a12_*` |
| 13 · AoE incerto | `a13_*` |
| 14 · devolução | `a14_*` |
| 15 · painel tardio | `a15_*` |

| Achado das revisões | Testes |
| --- | --- |
| Confirmação incerta ou em voo | `a05_confirmacao_atrasada…`, `d_confirmacao_em_voo…`, `g2_n4_*` |
| N1 · "Não" em caixa alheia | `g2_n1_*`, `o2_a2_andar_preco…` |
| N2 · consulta que cruza as 18h | `g2_n2_*` (entrada e lembrete) |
| N3 · opção desligada na subida | `g2_n3_*` (decisão diferente, tabela acima) |
| N5 e M3 · lembrete | `g2_n5_*`, `d3_o1_m3_*`, `d_desligar_ou_trocar…` |
| Conta presa em "entrando" | `g1_nunca_fica_preso_ocupado` |
| Entrar manual perde a volta | `g1_entrada_manual…` |
| M2 · tela aberta no fim | `o2_m2_*` |
| M4 · janela substituta | `o1_m4_*` |
| N1 da r2 · Entrar é pago | `o2_n1_*` |
| Pré-revisão A1, A2 | `p_a1_*`, `p_a2_*` |
| Pré-revisão M1 a M5 | `p_m1_*` a `p_m5_*` |
| Pré-revisão B1 a B8 | `p_b*`; B3 em `o1_m1_*`; B5 em `disco_que_falha…` |
| Revisão final 1 · devolver sem prova da saída | `r1_*` |
| Revisão final 2 · versão muda para outra homologada | `r2_*` |
| Revisão final 3 · ordem que passa das 18h | `r3_*` |
| Revisão final 4 · marca com outra grafia | `r4_*` |
| D2 · script que não abre a janela na página isolada | `d_conferir_abre…` cobre só a decisão; o script não existe aqui |

# Política pura (`escolha`)

Porta em Rust de `src/torre-escolha.js`, sem DOM, relógio, rede ou estado de
conta. A entrada e a saída são JSON puro (`serde_json::Value`).

| Módulo Rust | JS original | Fixture |
| --- | --- | --- |
| `escolha` | `src/torre-escolha.js` | `tests/fixtures/torre_escolha.json` |

## O que a porta expõe

- `decidir(&Value) -> Value`: a única função exportada pelo JS. Devolve sempre
  um objeto com `opcao` (`padrao`, `aoe`, `reviver`, `cura`, `dano` ou
  `defesa`) e `motivo`; `alvoId` só aparece em `aoe` e `reviver`. Entrada
  ilegível ou inconsistente devolve `{ opcao: "padrao", motivo }` e nunca
  autoriza ação.
- `POLITICA_PADRAO`: o `politicaPadrao` congelado (`limiarDefesaPct: 35`,
  `vivosMinimosParaAoE: 3`), exposto como struct `Politica`.

Regras reproduzidas, incluindo as estranhas: só `chefe`/`comum` exatos; id
inteiro seguro maior que zero e sem repetição; `hp`/`hpMax` finitos com
`0 <= hp <= hpMax` e `hpMax > 0`; `caido` booleano igual a `hp === 0`; média
dos percentuais incluindo caídos no andar comum; `temAoE` booleano só no
chefe; `vivosMinimosParaAoE` inteiro seguro >= 1; alvo por `poder`, depois
`nivel` (só quando todos os empatados têm a métrica conhecida e > 0), depois
`principalId` estrito, depois menor id; `politica` ausente usa o padrão, mas
`null` explícito é inválido.

## Leitura de JSON (decimais como no JS)

O crate liga a feature `float_roundtrip` do `serde_json`: decimais longos são
arredondados para o double mais próximo, como `JSON.parse`. Sem ela, o parse
padrão de `3.00000000000000023` devolve `3.0` e o id viraria inteiro válido;
com ela devolve `3.0000000000000004`, que `idValido` recusa. A feature é
unificada pelo Cargo para quem depende deste crate neste workspace.

A garantia vale para o texto JSON lido pelo `serde_json` com essa feature.
Quem entrega um `Value` já parseado por outra biblioteca (ou por um build sem
a feature) precisa garantir o mesmo arredondamento na própria leitura.

## Fixture e prova

A fixture é gerada rodando o JS original com entradas sintéticas e fica
congelada no repositório:

```sh
node rust/crates/torre/tests/gerar-torre.cjs
node rust/crates/torre/tests/gerar-torre-bruto.cjs
. /home/node/.openclaw/workspace/ferramentas-rust.sh
cd rust && cargo test --locked -p torre
```

O gerador cobre 2.203 entradas diretas (válidas, vazias, limites, tipos
errados, duplicadas, métricas ausentes, desempates, ids grandes, política
inválida, `temAoE` inválido) e registra à parte as entradas com getters que o
JS captura. A fixture não contém resultados calculados no Rust.

`tests/fixtures/torre_escolha_bruto.json` (~13 casos) guarda o texto JSON
original, que `JSON.stringify` normalizaria: id `3.00000000000000023` e
variações perto do arredondamento (`100.00000000000001`, `12345.000000000001`),
limites nos dois lados, expoente, `.0` em id grande, `principalId`, `hp` e
`hpMax`. O teste `json_bruto_arredonda_decimais_como_o_js` lê cada texto com
`serde_json::from_str` e compara a saída com a do JS.

## O que NÃO é igual

- JSON não carrega `undefined`, `NaN`, `Infinity`, funções nem getters.
  `JSON.stringify` transforma `NaN`/`Infinity` em `null` e omite `undefined`;
  para todas as verificações deste módulo o resultado é o mesmo (por exemplo
  `Number.isFinite(null)` e `Number.isFinite(NaN)` são ambos falsos), e o
  gerador grava a entrada já normalizada pelo JSON.
- Getters que lançam exceção (testados no JS) não existem em JSON. Em
  `decidir` o JS captura a exceção e devolve `padrao`; no Rust o campo
  simplesmente não está no objeto e também só pode sair `padrao`. Nunca há
  ação autorizada em nenhum dos lados.
- `null` no topo é especial: no JS o destructuring do parâmetro de `avaliar`
  lança e `decidir` devolve `Entrada ilegível.`. No Rust `Value::Null` devolve
  essa mesma resposta; `undefined` (ausência de argumento) não é
  representável e cai no mesmo caso.
- A saída é `serde_json::Value`; a ordem das chaves no JSON bruto segue o
  `serde_json::Map` (ordenado), não a ordem de inserção do JS. A igualdade é
  semântica (JSON parseado), como nos outros crates.
- O crate é puro e não foi ligado ao app Electron/Tauri; não toca no jogo,
  na tela nem no disco.
