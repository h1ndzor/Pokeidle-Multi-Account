//! Porta de `src/setup.js`: assistente de primeira execução, reusando os comandos normais.
use serde_json::{json, Value};

/// Número como o JSON do JS o escreveria: inteiro sem casa decimal.
fn num_json(x: f64) -> Value {
    if x.fract() == 0.0 && x.abs() < 9.0e15 {
        serde_json::Number::from(x as i64).into()
    } else {
        serde_json::Number::from_f64(x).into()
    }
}

fn js_truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().map(|f| f != 0.0).unwrap_or(false),
        Value::String(s) => !s.is_empty(),
        Value::Array(_) | Value::Object(_) => true,
    }
}

/// Arquivo antigo sem marca: não interromper quem já usa o aplicativo.
pub fn completed(exists: bool, saved: &Value) -> bool {
    exists && saved.get("setupDone") != Some(&Value::Bool(false))
}

/// O rascunho que o assistente mostra: contas ativas primeiro, na ordem proposta.
pub fn draft(state: &Value) -> Value {
    let accounts = state.get("accounts").and_then(Value::as_array).cloned().unwrap_or_default();
    let account_count = state.get("accountCount").and_then(Value::as_f64).unwrap_or(f64::NAN);
    let ativo = |a: &Value| {
        a.get("id").and_then(Value::as_f64).map(|id| id < account_count).unwrap_or(false)
            && js_truthy(a.get("manualEnabled").unwrap_or(&Value::Null))
    };
    let mut active: Vec<Value> = Vec::new();
    let mut rest: Vec<Value> = Vec::new();
    for a in &accounts {
        if ativo(a) {
            active.push(a.clone());
        } else {
            rest.push(a.clone());
        }
    }
    let count = if active.is_empty() { 1 } else { active.len() };
    let order: Vec<Value> = active.iter().chain(rest.iter()).map(|a| a.get("id").cloned().unwrap_or(Value::Null)).collect();
    let names: Vec<Value> = accounts.iter().map(|a| a.get("name").cloned().unwrap_or(Value::Null)).collect();
    json!({
        "count": count,
        "order": order,
        "names": names,
        "alerts": state.get("alerts").cloned().unwrap_or(Value::Null),
        "profile": state.get("profile").cloned().unwrap_or(Value::Null),
    })
}

/// A lista de comandos normais para aplicar o rascunho. Err replica o TypeError do JS
/// (conta 3 sem índice 3, nome faltando).
pub fn changes(state: &Value, data: &Value) -> Result<Value, String> {
    let accounts = state.get("accounts").and_then(Value::as_array).cloned().unwrap_or_default();
    let account_count = state.get("accountCount").and_then(Value::as_f64).unwrap_or(f64::NAN);
    let order = data.get("order").and_then(Value::as_array).cloned().unwrap_or_default();
    let data_count = data.get("count").and_then(Value::as_f64).unwrap_or(f64::NAN);
    let corta = data_count.max(0.0) as usize;
    let ids: Vec<Value> = order.into_iter().take(corta).collect();
    let mut result: Vec<Value> = Vec::new();
    let mut count: f64 = account_count;
    if ids.iter().any(|i| i.as_f64() == Some(3.0)) {
        count = 4.0;
    } else if data_count == 3.0 {
        let terceira = accounts.get(3).ok_or_else(|| "TypeError".to_string())?;
        if js_truthy(terceira.get("manualEnabled").unwrap_or(&Value::Null)) {
            count = 3.0;
        }
    }
    if count != account_count {
        result.push(json!(["account-count", num_json(count)]));
    }
    for enabled in [true, false] {
        for a in &accounts {
            let Some(id) = a.get("id").and_then(Value::as_f64) else { continue };
            if id >= count {
                continue;
            }
            let incluido = ids.iter().any(|i| i.as_f64() == Some(id));
            if incluido != enabled {
                continue;
            }
            let manual = js_truthy(a.get("manualEnabled").unwrap_or(&Value::Null));
            if manual != enabled && !(id == 3.0 && count != account_count) {
                result.push(json!(["enabled", { "id": a.get("id").cloned().unwrap_or(Value::Null), "enabled": enabled }]));
            }
            let nome_idx = id as usize;
            let Some(nome) = data.get("names").and_then(Value::as_array).and_then(|n| n.get(nome_idx)) else {
                return Err("TypeError".into());
            };
            let Some(nome_txt) = nome.as_str() else { return Err("TypeError".into()) };
            let aparado = nome_txt.trim();
            if enabled && aparado != a.get("name").and_then(Value::as_str).unwrap_or_default() {
                result.push(json!(["identity", { "id": a.get("id").cloned().unwrap_or(Value::Null), "name": aparado, "color": a.get("color").cloned().unwrap_or(Value::Null) }]));
            }
        }
    }
    if data.get("alerts").cloned().unwrap_or(Value::Null) != state.get("alerts").cloned().unwrap_or(Value::Null) {
        result.push(json!(["health-options", {
            "alerts": data.get("alerts").cloned().unwrap_or(Value::Null),
            "autoRecover": state.get("autoRecover").cloned().unwrap_or(Value::Null),
        }]));
    }
    let perfil = data.get("profile").cloned().unwrap_or(Value::Null);
    if js_truthy(&perfil) && Some(&perfil) != state.get("profile") {
        result.push(json!(["profile-apply", perfil]));
    }
    Ok(Value::Array(result))
}
