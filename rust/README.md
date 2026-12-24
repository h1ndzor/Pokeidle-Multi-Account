# Núcleo do PokeIdle em Rust (em migração; o app que se usa continua sendo o Electron)

Regras de cada porta:
- Um crate por grupo em `crates/<grupo>`, um arquivo por módulo JS, mesmo comportamento (inclusive os estranhos).
- Lógica pura: relógio, sorteio e E/S entram por parâmetro. Sem dependências além de `serde` e `serde_json`.
- Paridade: `tests/fixtures/<modulo>.json` é gerado rodando o JS original com entradas sintéticas
  (script em `tests/gerar-<modulo>.cjs`) e fica congelado no repositório. O teste Rust só lê o JSON.
- Cobrir zero x ausente, tipos errados, limites, datas e texto com acento.
- Não dá para portar igual? Escreva no README do crate; não invente.
