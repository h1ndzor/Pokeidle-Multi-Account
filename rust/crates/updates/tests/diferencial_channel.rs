//! Diferencial aleatório de `update-channel`: semente fixa (20261225), fixture
//! gerada por `gerar-diferencial-channel.cjs` rodando o JS original.
use serde_json::Value;
use updates::js::Js;
use updates::update_channel::{flags, resolve, valid};

fn para_js(v: &Value) -> Js {
    serde_json::from_value(v.clone()).unwrap()
}

#[test]
fn diferencial_igual_ao_original() {
    let dados: Value = serde_json::from_str(include_str!("fixtures/diferencial_update_channel.json")).unwrap();
    assert_eq!(dados["seed"].as_u64(), Some(20261225));
    let casos = dados["lista"].as_array().unwrap();
    assert!(casos.len() >= 5000, "casos: {}", casos.len());
    for (i, caso) in casos.iter().enumerate() {
        let tipo = caso["tipo"].as_str().unwrap_or("");
        if tipo == "valid" {
            assert_eq!(
                valid(&para_js(&caso["entrada"])),
                caso["valid"].as_bool().unwrap(),
                "caso {i}: {caso}"
            );
        } else if tipo == "resolve" {
            assert_eq!(
                resolve(&para_js(&caso["entrada"]), &para_js(&caso["versao"])),
                caso["resolve"].as_str().unwrap(),
                "caso {i}: {caso}"
            );
        } else {
            let tido = flags(&para_js(&caso["canal"]));
            let esperado = &caso["flags"];
            assert_eq!(
                tido.get("allowPrerelease").map(|j| j.as_bool()),
                esperado.get("allowPrerelease").map(|j| j.as_bool()),
                "caso {i}: {caso}"
            );
            assert_eq!(
                tido.get("allowDowngrade").map(|j| j.as_bool()),
                esperado.get("allowDowngrade").map(|j| j.as_bool()),
                "caso {i}: {caso}"
            );
        }
    }
}
