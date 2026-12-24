use hunt::ranking::{eh_outland, melhor_outland, melhor_por, normalizar_ranking};
use serde_json::{json, Value};

fn fixture() -> Value {
    serde_json::from_str(include_str!("fixtures/hunt_ranking.json")).unwrap()
}

#[test]
fn igual_ao_original() {
    let dados = fixture();
    let casos = dados["casos"].as_array().unwrap();
    assert!(casos.len() >= 150);
    for caso in casos {
        let campos = &caso["campos"];
        let normalizado = normalizar_ranking(&caso["ranking"], Some(campos));
        assert_eq!(
            json!(normalizado),
            caso["normalizado"],
            "normalizar: {}",
            caso["ranking"]
        );
        assert_eq!(
            melhor_outland(&caso["ranking"], Some(campos)),
            caso["outland"],
            "melhorOutland: {}",
            caso["ranking"]
        );
        for obj in ["xp", "ouro", "abates", "shiny"] {
            assert_eq!(
                melhor_por(
                    &caso["ranking"],
                    &Value::String(obj.to_string()),
                    Some(campos)
                ),
                caso["melhores"][obj],
                "melhorPor({obj}): {}",
                caso["ranking"]
            );
        }
    }

    let objetivos = dados["objetivos"].as_array().unwrap();
    assert!(objetivos.len() >= 10);
    for objetivo in objetivos {
        assert_eq!(
            melhor_por(
                &objetivo["ranking"],
                &objetivo["objetivo"],
                None
            ),
            objetivo["esperado"],
            "objetivo: {}",
            objetivo["objetivo"]
        );
    }

    let flags = dados["ehOutland"].as_array().unwrap();
    assert!(flags.len() >= 15);
    for flag in flags {
        let linha = flag.get("linha").unwrap_or(&Value::Null);
        assert_eq!(
            eh_outland(linha),
            flag["esperado"].as_bool().unwrap(),
            "ehOutland: {}",
            flag
        );
    }
}
