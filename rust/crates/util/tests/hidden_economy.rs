use serde_json::Value;
use util::hidden_economy::{apply, normalize, should_hide};

#[test]
fn igual_ao_original() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("fixtures/hidden-economy.json")).unwrap();
    assert!(cases.len() >= 30);
    for case in cases {
        match case["op"].as_str().unwrap() {
            "normalize" => assert_eq!(normalize(&case["entrada"]), case["normalize"].as_bool().unwrap(), "{case}"),
            "shouldHide" => {
                let saida = should_hide(&case["enabled"], case["visible"].as_bool().unwrap(), case["minimized"].as_bool().unwrap());
                assert_eq!(saida, case["shouldHide"].as_bool().unwrap(), "{case}");
            }
            "apply" => {
                let saida = apply(case["plannedVisible"].as_bool().unwrap(), case["hide"].as_bool().unwrap());
                assert_eq!(saida, case["setVisible"].as_bool().unwrap(), "{case}");
            }
            outra => panic!("op desconhecida: {outra}"),
        }
    }
}
