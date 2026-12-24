use serde_json::Value;
use updates::js::Js;
use updates::update_channel::{flags, resolve, valid};

#[test]
fn igual_ao_original() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("fixtures/update-channel.json")).unwrap();
    assert!(cases.len() >= 200);
    for case in cases {
        if let Some(e) = case.get("valid") {
            assert_eq!(valid(&de_value(&case["entrada"])), e.as_bool().unwrap(), "{case}");
            continue;
        }
        if let Some(r) = case.get("resolve") {
            assert_eq!(resolve(&de_value(&case["entrada"]), &de_value(&case["versao"])), r.as_str().unwrap(), "{case}");
            continue;
        }
        if let Some(f) = case.get("flags") {
            // Comparação por campo: a ordem das chaves no JSON de entrada não é contrato.
            let tido = flags(&de_value(&case["canal"]));
            assert_eq!(tido.get("allowPrerelease"), f.get("allowPrerelease").map(de_value_ref).as_ref(), "{case}");
            assert_eq!(tido.get("allowDowngrade"), f.get("allowDowngrade").map(de_value_ref).as_ref(), "{case}");
        }
    }
}

fn de_value(v: &Value) -> Js {
    serde_json::from_value(v.clone()).unwrap()
}

fn de_value_ref(v: &Value) -> Js {
    de_value(v)
}
