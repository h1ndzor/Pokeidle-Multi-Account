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

/// Profundidade acima do limite próprio de segurança falha; dentro dele, lê.
#[test]
fn profundidade_acima_do_limite_falha() {
    let fundo = format!("{}1{}", "[".repeat(1001), "]".repeat(1001));
    assert!(Js::parse(&fundo).is_err());
    let borda = format!("{}1{}", "[".repeat(1000), "]".repeat(1000));
    assert!(Js::parse(&borda).is_ok());
}
