//! Diferencial aleatório: entradas geradas com semente fixa (20261225) pelo
//! `gerar-diferencial-escolha.cjs`, que rodou o JS original. A fixture guarda
//! cada entrada e a saída do original; aqui só reproduzimos no Rust.
use serde_json::Value;
use torre::escolha::decidir;

#[test]
fn diferencial_igual_ao_original() {
    let dados: Value = serde_json::from_str(include_str!("fixtures/diferencial_escolha.json")).unwrap();
    assert_eq!(dados["seed"].as_u64(), Some(20261225));
    let casos = dados["lista"].as_array().unwrap();
    assert!(casos.len() >= 3000, "casos: {}", casos.len());
    for (i, caso) in casos.iter().enumerate() {
        let entrada = caso.get("entrada").unwrap_or(&Value::Null);
        let esperado = caso.get("saida").unwrap_or(&Value::Null);
        let saida = decidir(entrada);
        assert_eq!(&saida, esperado, "caso {i}: entrada {entrada}");
    }
}
