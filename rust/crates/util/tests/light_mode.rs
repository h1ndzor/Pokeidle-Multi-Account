use serde_json::Value;
use util::light_mode::{card_of, normalize_light, normalize_pinned, plan_grid};

#[test]
fn igual_ao_original() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("fixtures/light-mode.json")).unwrap();
    assert!(cases.len() >= 90);
    for case in cases {
        match case["op"].as_str().unwrap() {
            "normalizeLight" => assert_eq!(normalize_light(&case["entrada"]), case["normalizeLight"].as_bool().unwrap(), "{case}"),
            "normalizePinned" => assert_eq!(serde_json::json!(normalize_pinned(&case["entrada"])), case["normalizePinned"], "{case}"),
            "planGrid" => {
                let saida = plan_grid(&case["entrada"]);
                assert_eq!(saida, case["planGrid"], "{case}");
            }
            "cardOf" => {
                let obtido = card_of(&case["entrada"]);
                assert_eq!(obtido, case["cardOf"], "{case} | obtido={}", obtido);
            }
            outra => panic!("op desconhecida: {outra}"),
        }
    }
}
