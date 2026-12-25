//! Diferencial aleatório de `kick-priority`: semente fixa (20261225), fixture
//! gerada por `gerar-diferencial-priority.cjs` rodando o JS original.
use serde_json::Value;
use kick::priority::{choose_live, valid_priority};

#[test]
fn diferencial_igual_ao_original() {
    let dados: Value = serde_json::from_str(include_str!("fixtures/diferencial_priority.json")).unwrap();
    assert_eq!(dados["seed"].as_u64(), Some(20261225));
    let casos = dados["lista"].as_array().unwrap();
    assert!(casos.len() >= 3000, "casos: {}", casos.len());
    for (i, caso) in casos.iter().enumerate() {
        let lista = caso.get("lista").unwrap_or(&Value::Null);
        assert_eq!(
            valid_priority(lista),
            caso["valida"].as_bool().unwrap(),
            "caso {i}: lista {lista}"
        );
        let esperado = caso["escolhida"].as_str();
        let nomes: Vec<String> = caso["nomes"].as_array().map(|a| {
            a.iter().map(|n| n.as_str().unwrap_or("").to_string()).collect()
        }).unwrap_or_default();
        let refs: Vec<&str> = nomes.iter().map(String::as_str).collect();
        let tido = choose_live(&refs, lista).map(|i| refs[i]);
        assert_eq!(tido, esperado, "caso {i}: nomes {nomes:?} lista {lista}");
    }
}
