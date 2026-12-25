#![allow(dead_code)]
use serde_json::Value;

pub fn fixture(texto: &str) -> Value {
    serde_json::from_str(texto).expect("fixture válida")
}

pub fn lista<'a>(v: &'a Value, chave: &str) -> &'a [Value] {
    v.get(chave).and_then(Value::as_array).unwrap_or_else(|| panic!("sem a lista {chave}"))
}

pub fn texto(v: &Value) -> &str {
    v.as_str().unwrap_or_else(|| panic!("esperava texto: {v}"))
}

pub fn num(v: &Value) -> f64 {
    v.as_f64().unwrap_or_else(|| panic!("esperava número: {v}"))
}

/// Igualdade de JSON com o número do JavaScript (1 e 1.0 são o mesmo).
pub fn mesmo(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(x), Value::Number(y)) => x.as_f64() == y.as_f64(),
        (Value::Array(x), Value::Array(y)) => x.len() == y.len() && x.iter().zip(y).all(|(x, y)| mesmo(x, y)),
        (Value::Object(x), Value::Object(y)) => {
            x.len() == y.len() && x.iter().all(|(k, v)| y.get(k).is_some_and(|w| mesmo(v, w)))
        }
        _ => a == b,
    }
}

pub fn igual(obtido: &Value, esperado: &Value, contexto: &str) {
    assert!(mesmo(obtido, esperado), "{contexto}\n obtido:   {obtido}\n esperado: {esperado}");
}
