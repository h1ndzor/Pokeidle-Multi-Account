//! Diferencial aleatório do leitor de JSON do registro contra o `JSON.parse`
//! do Node: semente fixa (20261225), fixture gerada por
//! `gerar-diferencial-numeros.cjs`. Saída `null` = o original lançou.
use registro::js::Js;
use serde_json::Value;

#[test]
fn diferencial_numeros_igual_ao_json_parse() {
    let dados: Value = serde_json::from_str(include_str!("fixtures/diferencial_numeros.json")).unwrap();
    assert_eq!(dados["seed"].as_u64(), Some(20261225));
    let casos = dados["lista"].as_array().unwrap();
    assert!(casos.len() >= 2000, "casos: {}", casos.len());
    for (i, caso) in casos.iter().enumerate() {
        let texto = caso["texto"].as_str().unwrap();
        let lido = Js::parse(texto);
        match caso["saida"].as_str() {
            Some(esperado) => {
                let js = lido.unwrap_or_else(|e| panic!("caso {i}: {texto} falhou: {e}"));
                assert_eq!(js.stringify(), esperado, "caso {i}: {texto}");
            }
            None => assert!(lido.is_err(), "caso {i}: {texto} devia falhar, saiu {}", lido.unwrap().stringify()),
        }
    }
}

/// O original lê números fora da faixa como ±Infinity e underflow como zero.
#[test]
fn numero_fora_da_faixa_vira_infinity() {
    let js = Js::parse("{\"a\":1e999,\"b\":-1e999,\"c\":1e-999,\"d\":1e308}").unwrap();
    assert_eq!(js.stringify(), "{\"a\":null,\"b\":null,\"c\":0,\"d\":1e+308}");
}

/// Aninhamento fundo lê sem estourar a pilha (leitor iterativo, como o `JSON.parse`,
/// que o pré-revisor viu ler 5 milhões de níveis no Node 24).
#[test]
fn aninhamento_fundo_nao_estoura_a_pilha() {
    let fundo = format!("{}1{}", "[".repeat(100_000), "]".repeat(100_000));
    let js = Js::parse(&fundo).unwrap();
    assert!(matches!(js, registro::js::Js::Arr(_)));
}

/// Os três casos adversários da pré-revisão de 25/12: JSON inválido continua
/// inválido (número como chave), texto igual ao marcador que houve não vira
/// `null` e chave repetida fica com o último valor.
#[test]
fn casos_adversarios_da_prerevisao() {
    use registro::js::ErroJson;
    let marcador = "\\u00070:0\\u0007"; // texto escapado no JSON, como no JS
    assert_eq!(
        Js::parse(&format!("{{1e999:\"{marcador}\"}}")),
        Err(ErroJson::Sintaxe)
    );
    let js = Js::parse(&format!("{{\"a\":1e999,\"a\":1,\"b\":\"{marcador}\"}}")).unwrap();
    assert_eq!(js.stringify(), "{\"a\":1,\"b\":\"\\u00070:0\\u0007\"}");
    let js = Js::parse("{\"a\":1e999,\"a\":1}").unwrap();
    assert_eq!(js.stringify(), "{\"a\":1}");
}
