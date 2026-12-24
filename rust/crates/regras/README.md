# regras

Portas do lote B (regras e segurança de endereços), uma arquivo por módulo de `src/`, com
fixtures congeladas geradas pelo JS original (`tests/gerar-<modulo>.cjs` → `tests/fixtures/`)
e um único arquivo de testes (`tests/paridade.rs`) que só lê o JSON.

## Arquivos de apoio (não são módulos do lote)

- `jsval.rs` — comportamentos de Number/String do JS (isSafeInteger, .length em UTF-16, trim).
- `jsurl.rs` — leitor de endereço no jeito do `new URL()` para o subconjunto usado aqui.
- `url_policy.rs` — `gameURL` (de backup.js) e `webURL`/`isTwitchURL` (de browser-links.js).
- `twitch_farm_rules.rs`, `kick_rules.rs`, `mobile_rules.rs`, `quiet_hours_rules.rs`,
  `varias_rules.rs` — validadores de outros módulos que command-guard e lives-policy usam.
  `kick_rules.rs` duplica `validPriority` do crate kick de propósito (este crate não pode
  depender de outro); as duas fixtures cruzam a mesma lista de casos.
- `game_clock.rs` — relógio de Brasília do jogo (usado por objectives.js).

## Diferenças documentadas (de propósito; nada foi aproximado)

1. **IDNA/punycode não é reproduzido** (`jsurl.rs`): o JS aplica UTS-46 no host. Host
   não-ASCII é RECUSADO aqui. Exemplo real de divergência: `https://bücher.pokeidle.io/` →
   JS lê `xn--bcher-kva.pokeidle.io` e aceita como subdomínio do jogo; a porta recusa (lado
   seguro). Para hosts ASCII o comportamento é igual, inclusive os estranhos: percent-decode
   antes do host (`%70okeidle.io` → `pokeidle.io`), tab/quebra de linha removidas de
   qualquer lugar, barras invertidas como barras (`https:\\pokeidle.io`), `@` com
   credenciais vazias não conta (`https://@pokeidle.io` entra), porta vazia/443 somem,
   65536 e `443abc` lançam (falso aqui também), ponto final e rótulos vazios passam
   (o Node é leniente: `pokeidle.io.` fica com o ponto; `pok.eidle..io` entra; `_` é
   aceito — verificado no Node 24).
2. **Contas IPv4 estranhas** (`999.1`, `pokeidle.io.1`, `0x7f.1`) não fazem a conta IPv4;
   como todo host aceito pelas regras tem letras, o resultado final das regras é o mesmo.
3. **activity.group_by_day**: zonas suportadas = `UTC` e `America/Sao_Paulo` (UTC−3 fixo
   desde 2019, exatamente a que o app usa). Outros nomes IANA devolvem `None` (o JS lança
   RangeError). `timeZone` ausente é tratado como UTC. `createActivityView` (DOM) não é
   portado.
4. **permissions**: `installAccountPermissions` e `blockAccountDownloads` são da sessão do
   Electron (handlers e WeakSet) e não têm porta aqui.
5. **site-policy**: `guardAccount` foi portado como decisão pura (`check` e `janela_nova`);
   os ouvintes `will-navigate`/`will-redirect`/`setWindowOpenHandler` ficam no Electron.
6. **account-health**: o JS lê `Date.now()` dentro do agendamento; aqui o relógio entra por
   `Ctx::agora`. Temporizadores são injetados (`agendar`/`cancelar`); `unref()` não existe
   aqui. Nos testes os ids começam em 1, como os timers do Node (id 0 é falsy no
   `if (timer)` do JS — peculiaridade preservada).
7. **rare-tracker**: `open(file, fs)` não portado como E/S: o tamanho e o conteúdo do arquivo
   entram por parâmetro (`Leitor::abrir`), e a gravação sai como texto pronto
   (`flush_json`/`reset`). O arquivo temporário exclusivo com 0600 e o rename ficam para a
   camada de E/S do app. `describe` reproduz `toLocaleString('pt-BR')` (grupos com ponto,
   vírgula decimal, 3 casas com halfExpand).
8. **command-guard.allowed** no JS pode devolver o próprio valor falsy (ex.: schedule-save
   com `0`/`null`/`undefined`); a porta devolve sempre `bool` — o app só usa o valor em
   contexto booleano, e a fixture guarda `Boolean(saida)`.
9. **surrogates soltos** de texto JS não existem no JSON lido pela porta (serde_json recusa);
   as fixtures não os usam.

## Como rodar

Gerar as fixtures (uma vez, com o JS original congelado) e testar:

    cd /home/node/.openclaw/workspace/pokeidle-openclaw
    node ../rust-regras/rust/crates/regras/tests/gerar-<modulo>.cjs   # para cada módulo
    source /home/node/.openclaw/workspace/ferramentas-rust.sh
    cd ../rust-regras/rust && cargo test -p regras
