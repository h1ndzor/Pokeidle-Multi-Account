# Núcleo do PokeIdle em Rust (em migração; o app que se usa continua sendo o Electron)

Regras de cada porta:
- Um crate por grupo em `crates/<grupo>`, um arquivo por módulo JS, mesmo comportamento (inclusive os estranhos).
- Lógica pura: relógio, sorteio e E/S entram por parâmetro. Sem dependências além de `serde` e `serde_json`.
  Exceção aprovada pelo Yuri: cripto do crate `remoto` com a RustCrypto (`p256`, `sha2`, `subtle`) e o sorteio do
  sistema (`rand` sobre `getrandom`), em versão exata (`=x.y.z`) e com o porquê em `crates/remoto/README.md`.
  A segunda, de 26/12: `scrypt` no crate `preferencias`, para a senha do app.
  Nunca escrever primitiva de cripto à mão.
- Paridade: `tests/fixtures/<modulo>.json` é gerado rodando o JS original com entradas sintéticas
  (script em `tests/gerar-<modulo>.cjs`) e fica congelado no repositório. O teste Rust só lê o JSON.
- Cobrir zero x ausente, tipos errados, limites, datas e texto com acento.
- Não dá para portar igual? Escreva no README do crate; não invente.
