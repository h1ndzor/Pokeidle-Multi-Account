use serde_json::Value;
use util::setup::{changes, completed, draft};

#[test]
fn igual_ao_original() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("fixtures/setup.json")).unwrap();
    assert!(cases.len() >= 25);
    for case in cases {
        match case["op"].as_str().unwrap() {
            "completed" => assert_eq!(completed(case["exists"].as_bool().unwrap(), &case["saved"]), case["completed"].as_bool().unwrap(), "{case}"),
            "draft" => assert_eq!(draft(&case["state"]), case["draft"], "{case}"),
            "changes" => match changes(&case["state"], &case["data"]) {
                Err(e) => {
                    assert_eq!(case["erro"].as_str(), Some(e.as_str()), "{case}");
                    assert!(case["changes"].is_null(), "{case}");
                }
                Ok(v) => {
                    assert!(case["erro"].is_null(), "{case}");
                    assert_eq!(v, case["changes"], "{case}");
                }
            },
            outra => panic!("op desconhecida: {outra}"),
        }
    }
}
