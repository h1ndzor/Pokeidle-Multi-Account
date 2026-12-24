#![allow(dead_code)]
use serde_json::Value;

/// Igualdade de JSON com números comparados como double (o JS não distingue 1 de 1.0).
pub fn same(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(x), Value::Number(y)) => x.as_f64() == y.as_f64(),
        (Value::Array(x), Value::Array(y)) => x.len() == y.len() && x.iter().zip(y).all(|(a, b)| same(a, b)),
        (Value::Object(x), Value::Object(y)) => x.len() == y.len() && x.iter().all(|(k, v)| y.get(k).is_some_and(|w| same(v, w))),
        _ => a == b,
    }
}

pub fn base64(s: &str) -> Vec<u8> {
    const A: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = Vec::new();
    let (mut bits, mut n) = (0u32, 0);
    for b in s.bytes().filter(|b| *b != b'=') {
        bits = bits << 6 | A.iter().position(|c| *c == b).expect("base64") as u32;
        n += 6;
        if n >= 8 {
            n -= 8;
            out.push((bits >> n) as u8);
            bits &= (1 << n) - 1;
        }
    }
    out
}

pub fn hex(s: &str) -> Vec<u8> {
    (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).expect("hex")).collect()
}

/// Texto em unidades UTF-16 (como o gerador grava) para texto Rust, com U+FFFD na metade solta.
pub fn units(v: &Value) -> String {
    let u: Vec<u16> = v.as_array().expect("unidades").iter().map(|x| x.as_u64().expect("unidade") as u16).collect();
    String::from_utf16_lossy(&u)
}
