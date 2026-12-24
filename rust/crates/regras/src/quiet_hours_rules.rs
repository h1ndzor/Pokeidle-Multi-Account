//! Pedaco de src/quiet-hours.js usado pelo command-guard: validOptions (optionsOf).
use serde_json::Value;

/// minutesOf: minutos depois da meia-noite de um "HH:MM" válido; None para o resto.
/// Regex ^([01]\d|2[0-3]):([0-5]\d)$ aplicada a dedo.
pub fn minutes_of(value: &Value) -> Option<i64> {
    let Some(s) = value.as_str() else { return None };
    let b = s.as_bytes();
    if b.len() != 5 || b[2] != b':' {
        return None;
    }
    let d = [b[0], b[1], b[3], b[4]];
    if !d.iter().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let hh_ok = (b'0'..=b'1').contains(&b[0]) || (b[0] == b'2' && b[1] <= b'3');
    let mm_ok = b[3] <= b'5';
    if !hh_ok || !mm_ok {
        return None;
    }
    let hh = ((b[0] - b'0') as i64) * 10 + (b[1] - b'0') as i64;
    let mm = ((b[3] - b'0') as i64) * 10 + (b[4] - b'0') as i64;
    Some(hh * 60 + mm)
}

/// optionsOf: objeto com uma ou mais chaves conhecidas, cada uma com o valor certo;
/// devolve o objeto ou None.
pub fn options_of(value: &Value) -> Option<Value> {
    let map = value.as_object()?;
    let tipos: &[(&str, bool)] = &[
        ("enabled", false),
        ("start", true),
        ("end", true),
        ("privacy", false),
    ];
    let mut out = serde_json::Map::new();
    for key in map.keys() {
        let Some((_, eh_texto)) = tipos.iter().find(|(k, _)| k == key) else {
            return None;
        };
        let item = &map[key];
        let ok = if *eh_texto {
            minutes_of(item).is_some()
        } else {
            item.is_boolean()
        };
        if !ok {
            return None;
        }
        out.insert(key.clone(), item.clone());
    }
    if out.is_empty() {
        None
    } else {
        Some(Value::Object(out))
    }
}

/// validOptions: optionsOf !== null.
pub fn valid_options(value: &Value) -> bool {
    options_of(value).is_some()
}
