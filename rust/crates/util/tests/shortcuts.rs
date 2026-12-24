use serde_json::Value;
use util::shortcuts::{accelerator, chord, defaults, keys, local_action, normalize, valid};

#[test]
fn igual_ao_original() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("fixtures/shortcuts.json")).unwrap();
    assert!(cases.len() >= 70);
    for case in cases {
        match case["op"].as_str().unwrap() {
            "keys" => {
                assert_eq!(keys(), case["keys"], "{case}");
                assert_eq!(defaults(), case["defaults"], "{case}");
            }
            "normalize" => {
                let esperado = case["normalize"].as_str().map(str::to_string);
                assert_eq!(normalize(&case["entrada"]), esperado, "{case}");
            }
            "valid" => assert_eq!(valid(&case["entrada"]), case["valid"].as_bool().unwrap(), "{case}"),
            "chord" => {
                let esperado = case["chord"].as_str().map(str::to_string);
                assert_eq!(chord(&case["key"], case["ctrl"].as_bool().unwrap(), case["alt"].as_bool().unwrap(), case["shift"].as_bool().unwrap(), case["meta"].as_bool().unwrap()), esperado, "{case}");
            }
            "localAction" => {
                let esperado = case["localAction"].as_str().map(str::to_string);
                assert_eq!(local_action(&case["pref"], &case["combo"]).map(str::to_string), esperado, "{case}");
            }
            "accelerator" => {
                let esperado = case["accelerator"].as_str().map(str::to_string);
                assert_eq!(accelerator(&case["entrada"]), esperado, "{case}");
            }
            outra => panic!("op desconhecida: {outra}"),
        }
    }
}
