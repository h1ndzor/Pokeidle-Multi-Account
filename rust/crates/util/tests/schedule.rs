use serde_json::Value;
use util::schedule::{decision, inside, normalize, valid};

#[test]
fn igual_ao_original() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("fixtures/schedule.json")).unwrap();
    assert!(cases.len() >= 130);
    for case in cases {
        match case["op"].as_str().unwrap() {
            "valid" => assert_eq!(valid(&case["entrada"]), case["valid"].as_bool().unwrap(), "{case}"),
            "normalize" => assert_eq!(Value::Array(normalize(&case["entrada"])), case["normalize"], "{case}"),
            "inside" => {
                let d = &case["date"];
                let saida = inside(&case["pref"], d["wd"].as_u64().unwrap() as u32, d["h"].as_u64().unwrap() as u32, d["m"].as_u64().unwrap() as u32);
                assert_eq!(saida, case["inside"].as_bool().unwrap(), "{case}");
            }
            "decision" => {
                let saida = decision(
                    &case["pref"], &case["date"], &case["mono"], &case["until"],
                    case["locked"].as_bool().unwrap(), case["manual"].as_bool().unwrap(),
                    case["awake"].as_bool().unwrap(), case["busy"].as_bool().unwrap(),
                );
                match case.get("erro").and_then(Value::as_str) {
                    Some(e) => assert_eq!(saidas_err(&saida), Some(e.to_string()), "{case}"),
                    None => assert_eq!(saidas_ok(&saida), case.get("decision").cloned().unwrap_or(Value::Null), "{case}"),
                }
            }
            outra => panic!("op desconhecida: {outra}"),
        }
    }
}

fn saidas_err(s: &Result<Option<Value>, String>) -> Option<String> {
    s.as_ref().err().cloned()
}

fn saidas_ok(s: &Result<Option<Value>, String>) -> Value {
    match s {
        Ok(Some(v)) => v.clone(),
        Ok(None) => Value::Null,
        Err(_) => Value::Null,
    }
}
