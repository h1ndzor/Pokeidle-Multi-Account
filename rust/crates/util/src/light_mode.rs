//! Porta de `src/light-mode.js`: planeja o grid sem efeitos colaterais; o modo leve só liga com true.
//! Cartões recebem apenas campos escalares permitidos, nunca o estado completo.
//! O `pulseOf` espelha `src/pulse.js` (dependência do módulo original).
use serde_json::{json, Map, Value};

/// `value === true`.
pub fn normalize_light(value: &Value) -> bool {
    value == &Value::Bool(true)
}

/// Quatro bandeiras booleanas; só uma lista de exatamente 4 entra.
pub fn normalize_pinned(value: &Value) -> Vec<bool> {
    match value.as_array() {
        Some(itens) if itens.len() == 4 => itens.iter().map(|f| f == &Value::Bool(true)).collect(),
        _ => vec![false, false, false, false],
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

fn js_round(x: f64) -> f64 {
    let f = x.floor();
    if x - f >= 0.5 { f + 1.0 } else { f }
}

/// Texto sem marcação (`<[^>]*>`) e sem caracteres de controle, cortado em unidades UTF-16.
fn plain(value: &Value, limit: usize) -> String {
    let Some(s) = value.as_str() else { return String::new() };
    let mut sem_tags = String::with_capacity(s.len());
    let mut chars = s.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '<' {
            // O regex só casa com um '>' à frente; sem ele, o '<' fica.
            let mut fechou = false;
            for prox in chars.by_ref() {
                if prox == '>' {
                    fechou = true;
                    break;
                }
            }
            if !fechou {
                sem_tags.push('<');
            }
        } else {
            sem_tags.push(c);
        }
    }
    let sem_controle: String = sem_tags.chars().filter(|c| !((*c as u32) <= 0x1f || *c as u32 == 0x7f)).collect();
    let unidades: Vec<u16> = sem_controle.encode_utf16().take(limit).collect();
    String::from_utf16_lossy(&unidades)
}

/// Inteiro não negativo como número JSON (acima de 2^53 o JS segue em double);
/// qualquer outra coisa vira 0.
fn integer(value: &Value) -> Value {
    match value.as_f64() {
        Some(n) if n.is_finite() && n >= 0.0 => {
            let f = n.floor();
            if f <= 9.0e15 {
                serde_json::Number::from(f as i64).into()
            } else {
                serde_json::Number::from_f64(f).into()
            }
        }
        _ => serde_json::Number::from(0).into(),
    }
}

fn numero_objeto(v: &Value) -> Option<f64> {
    v.as_f64().filter(|n| n.is_finite())
}

/// Cor "#rrggbb"; qualquer outra coisa vira "#888888".
fn cor(value: &Value) -> String {
    let Some(s) = value.as_str() else { return "#888888".into() };
    let ok = s.len() == 7
        && s.starts_with('#')
        && s[1..].bytes().all(|b| b.is_ascii_hexdigit());
    if ok { s.to_string() } else { "#888888".into() }
}

/// Espelha `pulseOf` de `src/pulse.js`.
fn pulse_of(state: &Value) -> &'static str {
    if state.is_null() {
        return "waiting";
    }
    let problema = state.get("problem").and_then(Value::as_str).map(|p| !p.trim().is_empty()).unwrap_or(false);
    if problema {
        return "problem";
    }
    if state.get("slow") == Some(&Value::Bool(true)) {
        return "slow";
    }
    if state.get("place") == Some(&json!("hunt")) { "ok" } else { "busy" }
}

/// `flags[id]` do JS: índice numérico canônico (0–3) olha a lista; o resto é ausente.
fn flag_em(flags: &[bool], id: &Value) -> bool {
    if let Some(i) = id.as_i64() {
        return (0..4).contains(&i) && flags[i as usize];
    }
    if let Some(s) = id.as_str() {
        if let Ok(i) = s.parse::<usize>() {
            return i.to_string() == s && (0..4).contains(&i) && flags[i];
        }
    }
    false
}

/// O plano do grid no modo leve: o que desenhar, o que vira cartão e quem tem o foco.
pub fn plan_grid(pedido: &Value) -> Value {
    let light = pedido.get("light").unwrap_or(&Value::Null);
    let order = pedido.get("order").cloned().unwrap_or(Value::Null);
    let enabled = pedido.get("enabled").cloned().unwrap_or(Value::Null);
    let focus = pedido.get("focus").cloned().unwrap_or(Value::Null);
    let pinned = pedido.get("pinned").cloned().unwrap_or(Value::Null);
    let Some(ordem) = order.as_array() else {
        // `[...new Set(order)]` com order não-iterável lança no JS; fixtures só usam listas.
        return json!({ "draw": [], "cards": [], "focus": null });
    };
    let permite = |id: &Value| enabled.as_array().map(|a| a.contains(id)).unwrap_or(false);
    let mut disponiveis: Vec<Value> = Vec::new();
    for id in ordem {
        if !disponiveis.contains(id) && permite(id) {
            disponiveis.push(id.clone());
        }
    }
    let selecionado = if disponiveis.contains(&focus) { Some(focus.clone()) } else { None };
    if !normalize_light(light) {
        return json!({ "draw": Value::Array(disponiveis.clone()), "cards": [], "focus": selecionado.unwrap_or(Value::Null) });
    }
    let efetivo = selecionado.or_else(|| disponiveis.first().cloned()).unwrap_or(Value::Null);
    let flags = normalize_pinned(&pinned);
    let draw: Vec<Value> = disponiveis.iter().filter(|id| **id == efetivo || flag_em(&flags, id)).cloned().collect();
    let cards: Vec<Value> = disponiveis.iter().filter(|id| !draw.contains(id)).cloned().collect();
    json!({ "draw": Value::Array(draw), "cards": Value::Array(cards), "focus": efetivo })
}

/// O cartão escalar de uma conta.
pub fn card_of(input: &Value) -> Value {
    let id = input.get("id").unwrap_or(&Value::Null);
    let name = input.get("name").unwrap_or(&Value::Null);
    let color = input.get("color").unwrap_or(&Value::Null);
    let state = input.get("state").unwrap_or(&Value::Null);
    let summary = state.get("summary").cloned().unwrap_or(Value::Null);
    let memory = state.get("memory").cloned().unwrap_or(Value::Null);
    let limit = state.get("memoryLimit").cloned().unwrap_or(Value::Null);
    let problem = plain(state.get("problem").unwrap_or(&Value::Null), 120);
    let memoria_pct = match (numero_objeto(&memory), numero_objeto(&limit)) {
        (Some(m), Some(l)) if m >= 0.0 && l > 0.0 => Some(100.0f64.min(js_round(m / l * 100.0)) as i64),
        _ => None,
    };
    let pulse_input = if state.is_null() {
        Value::Null
    } else {
        json!({ "problem": problem, "slow": state.get("slow").unwrap_or(&Value::Null), "place": state.get("place").unwrap_or(&Value::Null) })
    };
    let memory_mb = match numero_objeto(&memory) {
        Some(m) if m >= 0.0 => integer(&Value::from(m)),
        _ => Value::Null,
    };
    let mut cartao = Map::new();
    cartao.insert("pulse".into(), json!(pulse_of(&pulse_input)));
    cartao.insert("memoryPct".into(), memoria_pct.map(|p| Value::from(p)).unwrap_or(Value::Null));
    cartao.insert("id".into(), integer(id));
    cartao.insert("name".into(), json!(plain(name, 60)));
    cartao.insert("color".into(), json!(cor(color)));
    for (campo, fonte) in [("nick", "nick"), ("place", "place"), ("placeName", "placeName"), ("hunt", "hunt")] {
        cartao.insert(campo.into(), json!(plain(state.get(fonte).unwrap_or(&Value::Null), 60)));
    }
    for campo in ["xpH", "goldH", "kills", "captures", "shinies", "drops"] {
        cartao.insert(campo.into(), integer(summary.get(campo).unwrap_or(&Value::Null)));
    }
    cartao.insert("vote".into(), Value::Bool(js_truthy(state.get("vote").unwrap_or(&Value::Null))));
    cartao.insert("problem".into(), json!(problem));
    cartao.insert("memoryMb".into(), memory_mb);
    cartao.insert("watching".into(), Value::Bool(js_truthy(state.get("watching").unwrap_or(&Value::Null))));
    cartao.insert("waiting".into(), Value::Bool(state.is_null()));
    Value::Object(cartao)
}
