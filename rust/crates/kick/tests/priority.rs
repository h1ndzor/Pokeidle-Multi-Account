use kick::priority::{choose_live, valid_priority};
use serde_json::Value;

#[test]
fn igual_ao_original() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("fixtures/kick_priority.json")).unwrap();
    assert!(cases.len() >= 90);
    for case in cases {
        let names: Vec<&str> = case["names"].as_array().unwrap().iter().map(|n| n.as_str().unwrap()).collect();
        assert_eq!(valid_priority(&case["list"]), case["valid"].as_bool().unwrap(), "{case}");
        let chosen = case["chosen"].as_u64().map(|i| i as usize);
        assert_eq!(choose_live(&names, &case["list"]), chosen, "{case}");
    }
}
