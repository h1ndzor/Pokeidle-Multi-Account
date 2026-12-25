use serde_json::Value;
use suporte::mobile_policy::*;

fn casos(f: &Value, nome: &str) -> Vec<Value> {
    let c = f[nome].as_array().unwrap().clone();
    assert!(!c.is_empty());
    c
}

#[test]
fn origem_e_comandos_iguais_ao_js() {
    let f: Value = serde_json::from_str(include_str!("fixtures/mobile_policy.json")).unwrap();
    for c in casos(&f, "origens") {
        assert_eq!(c["v"].as_str().is_some_and(valid_origin), c["sai"] == true, "{c}");
        assert_eq!(preferences(Some(&serde_json::json!({ "origin": c["v"], "enabled": true }))), c["salva"], "{c}");
    }
    for c in casos(&f, "comandos") {
        assert_eq!(valid_command(c["nome"].as_str().unwrap(), c.get("v")), c["sai"] == true, "{c}");
    }
    assert_eq!(preferences(None), "");
}
