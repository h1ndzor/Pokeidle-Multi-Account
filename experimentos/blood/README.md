# Piloto Blood (experimental)

Reescrita, como experiência, da peça pura `src/hunt-ranking.js` (169 linhas) em
[Blood](https://github.com/anomalyco/blood), linguagem nova em pré-alfa.
**O app não muda**: nada daqui é usado pelo PokeIdle. O objetivo do piloto é
provar que a portagem dá exatamente os mesmos resultados do original.

## O que tem aqui

- `hunt_ranking.blood` — a peça portada (mesma semântica: mapa de apelidos de
  campos, descarte de linhas inválidas/não liberadas/inviáveis, corte em 500
  linhas, deduplica por slug, melhor por xp/ouro/abates/shiny e melhor Outland).
- `fixturas.blood` e `paridade_tests.blood` — **GERADOS** por
  `gerar-paridade.cjs` (não editar à mão). São 29 casos com dados sintéticos
  determinísticos — incluindo entradas vazias, empates, cortes de 500 linhas,
  duplicatas em massa, nulos nas cadeias de apelidos, whitespace unicode,
  números por texto (vírgula, zeros à esquerda, sinal) e campos personalizados —
  cujas saídas esperadas foram calculadas rodando o **JS original** com Node.
- `hunt_ranking_tests.blood` — testes de sanidade escritos à mão.
- `package.blood` — manifesto mínimo do pacote Blood.

Rodar os testes (requer Blood 0.0.21 instalado):

    cd experimentos/blood
    blood test
    blood check

No CI (`.github/workflows/blood-piloto.yml`, só em push de `exp/blood-*`) o
Blood 0.0.21 é baixado do release oficial e só segue adiante se o SHA-256 do
arquivo baixado for IGUAL ao valor fixado no workflow (validado contra o
`SHA256SUMS.txt` do release, que é imutável). Antes dos testes, a paridade é
REGENERADA com o JS original e comparada com os arquivos versionados. Os dois
comandos rodam no `ubuntu-24.04`; erros e resumo são publicados como
anotações (`::error::` / `::notice::`), porque os logs completos exigem login.

## Estado da compilação e diferenças conhecidas

A porta JÁ compila e passa localmente: com o Blood 0.0.21 oficial (o mesmo
artefato fixado no workflow, SHA-256 conferido no download), `blood check` fica
verde e `blood test --engine vm` executa os 35 testes com 35 passes. O CI segue
como porte oficial, repetindo os dois passos em engine nativo (com Clang). A
porta segue o original nos casos cobertos, com estas ressalvas teóricas:

1. **Corte de texto**: o JS corta por unidades UTF-16; a porta corta por pontos
   de código. Igual para BMP (todos os casos); emoji/astrais podem divergir.
2. **Minúsculas da região**: só ASCII. Para sobrar `[a-z0-9-]`, diverge apenas
   no caso exótico do U+212A KELVIN SIGN (o JS o baixaria para `k`).
3. **JSON artesanado**: textos como `1e2`/`1.0` em campos inteiros, `1.0` em
   `liberada`, `1e0` em taxas ou chaves duplicadas num objeto se comportam como
   o JS quando os dados vêm de `JSON.stringify` (o caminho do app); em JSON
   escrito à mão podem divergir.
4. **Hostilidades só de JS** (getters que lançam, protótipos, `undefined`,
   `Object.is(-0, 0)`, listas inválidas em `listaCampos`) não existem aqui: em
   Blood a entrada é dado (`std.json.Value`) e os campos são tipados. Nulo,
   ausente e vazio — os efeitos práticos — estão cobertos.
5. `Infinity`/`NaN` não existem em JSON; via round-trip viram nulo/ausente e
   ambos os lados concordam.
6. **Inteiro textual com fração não toda zero**: o `Number()` do JS arredonda
   o texto para o double mais próximo — `"1.00000000000000001"` vira `1` e a
   linha é MANTIDA. A porta exige só zeros depois do ponto
   (`inteiro_do_corpo`) e DESCARTA a linha nesse caso. O comportamento da
   porta está fixado em `hunt_ranking_tests.blood`; dados reais do app não
   passam por aqui, porque `JSON.stringify` num campo inteiro nunca produz
   texto com ponto.
