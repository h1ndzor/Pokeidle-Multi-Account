//! Comportamentos de valores JavaScript (Number/String) que o JSON cru não mostra.
use serde_json::Value;

/// Number.isSafeInteger: inteiro finito dentro de ±(2^53−1), lido como double.
pub fn safe_integer(v: &Value) -> bool {
    let Some(f) = as_f64(v) else { return false };
    f.fract() == 0.0 && f.abs() <= 9007199254740991.0
}

/// Number.isInteger: inteiro finito (aceita -0, recusa 1.5 e não números).
pub fn is_integer(v: &Value) -> bool {
    let Some(f) = as_f64(v) else { return false };
    f.fract() == 0.0
}

/// Converte o Value em f64 do jeito do JS: só números.
pub fn as_f64(v: &Value) -> Option<f64> {
    match v {
        Value::Number(n) => n.as_f64(),
        _ => None,
    }
}

/// Inteiro do JS já validado (usar depois de is_integer/safe_integer).
pub fn int_of(v: &Value) -> Option<i64> {
    as_f64(v).map(|f| f as i64)
}

/// Comprimento em unidades UTF-16 (o .length do JS). Emoji vale 2, ao contrário do chars() do Rust.
pub fn js_len(s: &str) -> usize {
    s.chars().map(|c| if (c as u32) > 0xFFFF { 2 } else { 1 }).sum()
}

/// Caracteres que o trim() do JS remove (espaço Unicode + terminadores de linha + U+FEFF).
fn js_space(c: char) -> bool {
    matches!(c, '\u{9}' | '\u{a}' | '\u{b}' | '\u{c}' | '\u{d}' | '\u{20}'
        | '\u{a0}' | '\u{1680}' | '\u{2000}'..='\u{200a}' | '\u{2028}' | '\u{2029}'
        | '\u{202f}' | '\u{205f}' | '\u{3000}' | '\u{feff}')
}

pub fn js_trim(s: &str) -> &str {
    s.trim_matches(js_space)
}

/// Regex \s do JS: a mesma lista acima (sem o U+0085, que o Rust consideraria espaço).
pub fn regex_s(c: char) -> bool {
    js_space(c)
}

/// field dos módulos JS: propriedade própria, sem herança, recusa array.
pub fn field<'a>(v: &'a Value, key: &str) -> Option<&'a Value> {
    match v {
        Value::Object(m) => m.get(key),
        _ => None,
    }
}

/// Object.keys: chaves próprias; para arrays devolve os índices como texto.
pub fn keys_of(v: &Value) -> Vec<String> {
    match v {
        Value::Object(m) => m.keys().cloned().collect(),
        Value::Array(a) => (0..a.len()).map(|i| i.to_string()).collect(),
        _ => Vec::new(),
    }
}

/// Objeto simples (não array) do JSON.
pub fn is_plain_object(v: &Value) -> bool {
    matches!(v, Value::Object(_))
}

/// Divisão com arredondamento para baixo (o Math.floor da divisão do JS).
pub fn floor_div(a: i64, b: i64) -> i64 {
    let q = a / b;
    if (a % b != 0) && ((a < 0) != (b < 0)) {
        q - 1
    } else {
        q
    }
}

/// Resto sempre não negativo para divisores positivos.
pub fn rem_euclid_pos(a: i64, b: i64) -> i64 {
    a.rem_euclid(b)
}
