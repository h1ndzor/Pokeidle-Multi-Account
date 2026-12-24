use serde_json::Value;
use util::format::{compact, full};

/// Decodifica os marcadores de valores que o JSON não representa (NaN, infinitos, -0).
fn num(v: &Value) -> f64 {
    match v {
        Value::String(s) => match s.as_str() {
            "-0" => -0.0,
            "NaN" => f64::NAN,
            "Infinity" => f64::INFINITY,
            "-Infinity" => f64::NEG_INFINITY,
            _ => f64::NAN,
        },
        Value::Number(n) => n.as_f64().unwrap(),
        _ => f64::NAN,
    }
}

#[test]
fn igual_ao_original() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("fixtures/format.json")).unwrap();
    assert!(cases.len() >= 60);
    for case in cases {
        let v = num(&case["entrada"]);
        let entrada = serde_json::to_value(v).unwrap_or(Value::Null);
        // Não-finito vira null no JSON; o módulo trata como 0 em ambos os lados.
        let entrada = match case["entrada"].as_str() {
            Some(m) if m == "NaN" || m == "Infinity" || m == "-Infinity" => Value::String(m.to_string()),
            _ => entrada,
        };
        assert_eq!(compact(&entrada), case["compact"].as_str().unwrap(), "{case}");
        assert_eq!(full(&entrada), case["full"].as_str().unwrap(), "{case}");
    }
}
