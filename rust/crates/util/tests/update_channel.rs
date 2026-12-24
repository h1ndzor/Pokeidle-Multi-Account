use serde_json::Value;
use util::update_channel::{flags, resolve, valid};

#[test]
fn igual_ao_original() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("fixtures/update-channel.json")).unwrap();
    assert!(cases.len() >= 200);
    for case in cases {
        match case["op"].as_str() {
            None => {}
            _ => {}
        }
        if let Some(e) = case.get("valid") {
            assert_eq!(valid(&case["entrada"]), e.as_bool().unwrap(), "{case}");
            continue;
        }
        if let Some(r) = case.get("resolve") {
            assert_eq!(resolve(&case["entrada"], &case["versao"]), r.as_str().unwrap(), "{case}");
            continue;
        }
        if let Some(f) = case.get("flags") {
            assert_eq!(flags(&case["canal"]), *f, "{case}");
        }
    }
}
