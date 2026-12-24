# torre — política pura de escolha da Torre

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

## Fixture e prova

A fixture é gerada rodando o JS original com entradas sintéticas e fica
congelada no repositório:

```sh
node rust/crates/torre/tests/gerar-torre.cjs
. /home/node/.openclaw/workspace/ferramentas-rust.sh
cd rust && cargo test --locked -p torre
```

O gerador cobre 2.203 entradas diretas (válidas, vazias, limites, tipos
errados, duplicadas, métricas ausentes, desempates, ids grandes, política
inválida, `temAoE` inválido) e registra à parte as entradas com getters que o
JS captura. A fixture não contém resultados calculados no Rust.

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
