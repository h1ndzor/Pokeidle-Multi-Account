//! Cópia local de validPriority (de src/kick-priority.js), porque este crate não pode
//! depender do crate kick. O crate kick tem a mesma função com a mesma fixture; se uma
//! divergir, os dois testes reclamam.
use serde_json::Value;

pub fn valid_priority(list: &Value) -> bool {
    let Some(items) = list.as_array() else { return false };
    if items.len() > 10 {
        return false;
    }
    let mut seen: Vec<&str> = Vec::with_capacity(items.len());
    for item in items {
        let Some(s) = item.as_str() else { return false };
        let slug_ok = s
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_' || b == b'-');
        if !slug_ok || s.len() < 2 || s.len() > 25 || seen.contains(&s) {
            return false;
        }
        seen.push(s);
    }
    true
}
