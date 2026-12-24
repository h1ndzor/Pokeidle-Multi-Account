//! Pedacos de src/mobile-policy.js usados pelo command-guard: validOrigin e validCommand.
use serde_json::Value;

/// validOrigin: só origem canônica https de *.ts.net, sem normalizar nada.
pub fn valid_origin(value: &Value) -> bool {
    let Some(s) = value.as_str() else { return false };
    if crate::jsval::js_len(s) > 267 {
        return false;
    }
    // ^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.ts\.net(?::[1-9]\d{0,4})?$
    let Some(rest) = s.strip_prefix("https://") else { return false };
    let sem_porta = match rest.find(':') {
        Some(i) => {
            let porta = &rest[i + 1..];
            let ok_porta = (1..=5).contains(&porta.len())
                && porta.chars().all(|c| c.is_ascii_digit())
                && porta.as_bytes()[0] != b'0';
            if !ok_porta {
                return false;
            }
            &rest[..i]
        }
        None => rest,
    };
    let labels: Vec<&str> = sem_porta.split('.').collect();
    if labels.len() != 4 || labels[2] != "ts" || labels[3] != "net" {
        return false;
    }
    if !labels[..2].iter().all(|l| {
        !l.is_empty()
            && l.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
    }) {
        return false;
    }
    let Ok(url) = crate::jsurl::parse(s) else { return false };
    if crate::jsurl::origin(&url) != s {
        return false;
    }
    url.hostname
        .split('.')
        .all(|label| {
            label.len() <= 63
                && !label.starts_with("xn--")
                && !label.starts_with('-')
                && !label.ends_with('-')
                && label != "localhost"
        })
}

fn valid_id(value: &Value) -> bool {
    let Some(s) = value.as_str() else { return false };
    s.chars().count() == 12
        && s.chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

/// validCommand do mobile-policy (comandos "mobile-*" do command-guard).
/// None = undefined do JS; Some(Value::Null) = null do JS (não é undefined).
pub fn valid_command(name: &str, value: Option<&Value>) -> bool {
    match name {
        "mobile-status" | "mobile-serve-check" | "mobile-start" | "mobile-stop"
        | "mobile-pair-open" | "mobile-revoke-all" => value.is_none(),
        "mobile-set-origin" => value.map(valid_origin).unwrap_or(false),
        "mobile-actions-opt-in" => value.map(|v| v.is_boolean()).unwrap_or(false),
        "mobile-revoke" => value.map(valid_id).unwrap_or(false),
        "mobile-pair-approve" => {
            let Some(v) = value else { return false };
            let Some(map) = v.as_object() else { return false };
            if map.len() != 3
                || !map.contains_key("id")
                || !map.contains_key("fingerprint")
                || !map.contains_key("approve")
            {
                return false;
            }
            if !valid_id(&map["id"]) || !map["approve"].is_boolean() {
                return false;
            }
            let Some(fp) = map["fingerprint"].as_str() else { return false };
            let grupos: Vec<&str> = fp.split('-').collect();
            grupos.len() == 4
                && grupos.iter().all(|g| {
                    g.len() == 4
                        && g.chars()
                            .all(|c| ('A'..='F').contains(&c) || c.is_ascii_digit())
                })
        }
        _ => false,
    }
}

/// preferences do mobile-policy (usa só validOrigin).
pub fn preferences(saved: &Value) -> Value {
    let origin_ok = valid_origin(&crate::jsval::field(saved, "origin").cloned().unwrap_or(Value::Null));
    serde_json::json!({
        "enabled": false,
        "origin": if origin_ok {
            crate::jsval::field(saved, "origin").cloned().unwrap_or(Value::Null)
        } else {
            Value::String(String::new())
        }
    })
}
