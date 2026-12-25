//! Conversão entre o JSON dos crates (`registro::js::Js`) e o `serde_json::Value` que as telas usam.
use registro::js::{Js, MAX_SEGURO};
use serde_json::{Map, Number, Value};

/// Número como o JSON do JavaScript o escreve: inteiro sem casa decimal.
pub fn numero(x: f64) -> Value {
    if x.fract() == 0.0 && x.abs() <= MAX_SEGURO {
        Value::from(x as i64)
    } else {
        Number::from_f64(x).map_or(Value::Null, Value::Number)
    }
}

pub fn para_valor(v: &Js) -> Value {
    match v {
        Js::Null => Value::Null,
        Js::Bool(b) => Value::Bool(*b),
        Js::Num(n) => numero(*n),
        Js::Str(s) => Value::String(s.clone()),
        Js::Arr(a) => Value::Array(a.iter().map(para_valor).collect()),
        Js::Obj(c) => Value::Object(c.iter().map(|(k, v)| (k.clone(), para_valor(v))).collect::<Map<_, _>>()),
    }
}

pub fn para_js(v: &Value) -> Js {
    match v {
        Value::Null => Js::Null,
        Value::Bool(b) => Js::Bool(*b),
        Value::Number(n) => n.as_f64().map_or(Js::Null, Js::Num),
        Value::String(s) => Js::Str(s.clone()),
        Value::Array(a) => Js::Arr(a.iter().map(para_js).collect()),
        Value::Object(o) => Js::Obj(o.iter().map(|(k, v)| (k.clone(), para_js(v))).collect()),
    }
}

/// `valor === true`.
pub fn sim(v: &Value) -> bool {
    *v == Value::Bool(true)
}

/// Inteiro (`Number.isInteger`) dentro da faixa.
pub fn inteiro(v: &Value, min: i64, max: i64) -> Option<i64> {
    let n = v.as_f64()?;
    (n.fract() == 0.0 && n >= min as f64 && n <= max as f64).then_some(n as i64)
}

/// Número de conta (0 a 3).
pub fn conta(v: &Value) -> Option<usize> {
    inteiro(v, 0, 3).map(|n| n as usize)
}
