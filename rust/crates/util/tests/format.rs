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

/// Contraprovas da revisão (24/12): acima de 2^53 o Intl usa os dígitos curtos do
/// double — sem erro de divisão em f64 (1e35) e sem saturação de i128 (1e51).
/// Valores conferidos no Node com src/format.js.
#[test]
fn contraprovas_da_revisao() {
    let entrada = |v: f64| Value::Number(serde_json::Number::from_f64(v).unwrap());
    assert_eq!(compact(&entrada(999.94)), "999,9"); // controle da revisão
    assert_eq!(compact(&entrada(1e35)), "100.000.000.000.000.000.000.000 tri");
    assert_eq!(compact(&entrada(9.99e35)), "999.000.000.000.000.000.000.000 tri");
    assert_eq!(compact(&entrada(1e51)), "1.000.000.000.000.000.000.000.000.000.000.000.000.000 tri");
    assert_eq!(
        compact(&entrada(1e100)),
        "10.000.000.000.000.000.000.000.000.000.000.000.000.000.000.000.000.000.000.000.000.000.000.000.000.000.000.000.000.000 tri"
    );
    assert_eq!(full(&entrada(1e33)), "1.000.000.000.000.000.000.000.000.000.000.000");
    assert_eq!(full(&entrada(1e51)), "1.000.000.000.000.000.000.000.000.000.000.000.000.000.000.000.000.000");
}
