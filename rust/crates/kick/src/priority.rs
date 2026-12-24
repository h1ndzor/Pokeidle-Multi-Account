//! Prioridade manual de canais. O monitor entrega só lives oficiais no ar, por audiência decrescente.
use serde_json::Value;

/// Até dez slugs únicos, de 2 a 25 caracteres em `a-z 0-9 _ -`.
pub fn valid_priority(list: &Value) -> bool {
    let Some(items) = list.as_array() else { return false };
    if items.len() > 10 {
        return false;
    }
    let mut seen: Vec<&str> = Vec::with_capacity(items.len());
    for item in items {
        let Some(s) = item.as_str() else { return false };
        let slug = s.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_' || b == b'-');
        if !slug || s.len() < 2 || s.len() > 25 || seen.contains(&s) {
            return false;
        }
        seen.push(s);
    }
    true
}

/// Índice da live escolhida: a primeira da lista que estiver no ar; senão a primeira elegível.
pub fn choose_live(eligible: &[&str], list: &Value) -> Option<usize> {
    if valid_priority(list) {
        for slug in list.as_array().into_iter().flatten().filter_map(Value::as_str) {
            if let Some(i) = eligible.iter().position(|name| name.to_lowercase() == slug) {
                return Some(i);
            }
        }
    }
    (!eligible.is_empty()).then_some(0)
}
