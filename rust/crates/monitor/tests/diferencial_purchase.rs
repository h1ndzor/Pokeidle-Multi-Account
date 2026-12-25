//! Diferencial aleatório de `purchaseText` (gasto do Sniper): semente fixa
//! (20261225), fixture gerada por `gerar-diferencial-purchase.cjs` rodando o
//! JS original. Saída null = o original lançou (o Rust devolve None).
use serde_json::Value;
use monitor::game_watch::purchase_text;

#[test]
fn diferencial_igual_ao_original() {
    let dados: Value = serde_json::from_str(include_str!("fixtures/diferencial_purchase.json")).unwrap();
    assert_eq!(dados["seed"].as_u64(), Some(20261225));
    let casos = dados["lista"].as_array().unwrap();
    assert!(casos.len() >= 3000, "casos: {}", casos.len());
    for (i, caso) in casos.iter().enumerate() {
        let entrada = caso.get("entrada").unwrap_or(&Value::Null);
        let esperado = caso["saida"].as_str();
        let tido = purchase_text(entrada);
        assert_eq!(tido.as_deref(), esperado, "caso {i}: entrada {entrada}");
    }
}
