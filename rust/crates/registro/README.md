# registro

Porta de `src/app-log.js` (sanitização, textos de erro, carimbo, guarda de rajada e o registro
rotativo). Disco (`DiscoRegistro`), relógio, fuso e carimbo entram por parâmetro. O crate também
traz `js` (valor JSON com a semântica do JavaScript) e `tempo`, usados pelo `preferencias`.

Paridade: `tests/fixtures/*.json`, gerados pelos `tests/gerar-*.cjs` rodando o JS original com
entradas sintéticas. Sem dependência nova: as expressões regulares foram reescritas à mão.
Conferência pesada do `sanitize`, fora do repositório:

```sh
cd tests && CASOS=100000 SEMENTE=7 SAIDA=/tmp/x node gerar-sanitize.cjs
SANITIZE_CASOS=/tmp/x/sanitize.json cargo test --release -p registro arquivo_extra
```

## O que NÃO é igual (consciente)

- **Surrogate solitário**: `String` do Rust não o guarda. Onde o corte em UTF-16 partiria um par
  (linha de mais de 2000 unidades lida do disco), o caractere sai inteiro.
- **Fuso**: o deslocamento é em minutos inteiros. Datas anteriores à hora legal (São Paulo antes
  de 1914, com segundos no fuso) saem diferentes em alguns segundos.
- **Cópias**: `maxFiles` acima de 1000 é limitado a 1000.
- **Objetos hostis** (getters que lançam, `Proxy`, funções) não existem em JSON.
- Disco real não está aqui: quem implementar `ler` deve trocar bytes inválidos por U+FFFD, como o
  `readFileSync(..., 'utf8')`.
- `js.rs` repete a base de `crates/dados` (outro branch); unificar na junção.
