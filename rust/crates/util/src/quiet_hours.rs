//! Porta de `src/quiet-hours.js`: "não incomodar" e modo privacidade dos avisos.
//! Regras puras: relógio e preferências entram por parâmetro; nada aqui lança.
use serde_json::{json, Value};

/// Tipo do aviso que passa sempre: shiny e lendário.
pub const ALWAYS_PASS: &str = "shiny";

/// Padrões da janela quando o arquivo traz algo inválido.
pub fn defaults() -> Value {
    json!({ "enabled": false, "start": "23:00", "end": "07:00" })
}

/// Texto do modo privacidade.
pub fn private_const() -> Value {
    json!({ "title": "PokeIdle Multi", "text": "Aviso de uma conta" })
}

/// Minutos depois da meia-noite de um "HH:MM" válido (0 a 1439); None para qualquer outra coisa.
pub fn minutes_of(value: &Value) -> Option<i64> {
    let s = value.as_str()?;
    let b = s.as_bytes();
    if b.len() != 5 || b[2] != b':' {
        return None;
    }
    let hora = match (b[0], b[1]) {
        (b'0' | b'1', d) if d.is_ascii_digit() => (10 * (b[0] - b'0') + (d - b'0')) as i64,
        (b'2', d) if (b'0'..=b'3').contains(&d) => 20 + (d - b'0') as i64,
        _ => return None,
    };
    if !b[3].is_ascii_digit() || b[3] > b'5' || !b[4].is_ascii_digit() {
        return None;
    }
    Some(hora * 60 + 10 * (b[3] - b'0') as i64 + (b[4] - b'0') as i64)
}

/// Inteiro no alcance do relógio (0 a 1439) vindo do JSON: `Number.isInteger` aceita 5.0
/// (igual a 5 para o JS, mesmo com casa decimal no JSON), mas não 5.5, NaN, infinito,
/// texto ou booleano.
fn minuto_json(value: &Value) -> Option<i64> {
    let n = value.as_f64()?;
    if !n.is_finite() || n.fract() != 0.0 || !(0.0..=1439.0).contains(&n) {
        return None;
    }
    Some(n as i64)
}

/// O minuto está dentro da janela? Início entra, fim não; início igual ao fim não é janela.
pub fn in_window(start: &Value, end: &Value, minute: &Value) -> bool {
    let (Some(from), Some(to)) = (minutes_of(start), minutes_of(end)) else { return false };
    if from == to {
        return false;
    }
    let Some(min) = minuto_json(minute) else { return false };
    if from < to { min >= from && min < to } else { min >= from || min < to }
}

/// Minutos depois da meia-noite local do instante; date null (ou inválido) vira None.
pub fn local_minute(date: &Value) -> Option<i64> {
    let h = date.get("h")?.as_i64()?;
    let m = date.get("m")?.as_i64()?;
    Some(h * 60 + m)
}

/// A janela está valendo neste instante?
pub fn is_quiet(settings: &Value, date: &Value) -> bool {
    if settings.get("enabled") != Some(&Value::Bool(true)) {
        return false;
    }
    let minuto = local_minute(date).unwrap_or(-1);
    in_window(
        settings.get("start").unwrap_or(&Value::Null),
        settings.get("end").unwrap_or(&Value::Null),
        &Value::Number(minuto.into()),
    )
}

/// O "não incomodar" segura este aviso agora? Shiny (e lendário, mesmo tipo) passa sempre.
pub fn silences(settings: &Value, types: &Value, date: &Value) -> bool {
    if !is_quiet(settings, date) {
        return false;
    }
    let passa = match types {
        Value::Array(itens) => itens.iter().any(|t| t == ALWAYS_PASS),
        outro => outro == ALWAYS_PASS,
    };
    !passa
}

/// O que sai do app: no modo privacidade, texto genérico; senão o título e o texto como vieram.
pub fn outing(private_alerts: &Value, title: &Value, text: &Value) -> Value {
    if private_alerts == &Value::Bool(true) {
        return private_const();
    }
    json!({ "title": title, "text": text })
}

/// A preferência da janela como pode ser usada: só com os dois horários válidos e diferentes.
pub fn quiet_of(value: &Value) -> Value {
    let Some(mapa) = value.as_object() else { return defaults() };
    let start = minutes_of(mapa.get("start").unwrap_or(&Value::Null));
    let end = minutes_of(mapa.get("end").unwrap_or(&Value::Null));
    match (start, end) {
        (Some(s), Some(e)) if s != e => json!({
            "enabled": mapa.get("enabled") == Some(&Value::Bool(true)),
            "start": mapa.get("start").unwrap().clone(),
            "end": mapa.get("end").unwrap().clone(),
        }),
        _ => defaults(),
    }
}

pub fn privacy_of(value: &Value) -> bool {
    value == &Value::Bool(true)
}

/// O que o comando quiet-options aceita: chaves conhecidas, cada uma com o valor certo. None se algo falhar.
pub fn options_of(value: &Value) -> Option<Value> {
    if value.is_array() {
        return None;
    }
    let mapa = value.as_object()?;
    let mut out = serde_json::Map::new();
    for (chave, item) in mapa {
        match chave.as_str() {
            "start" | "end" => {
                if minutes_of(item).is_none() {
                    return None;
                }
            }
            "enabled" | "privacy" => {
                if !item.is_boolean() {
                    return None;
                }
            }
            _ => return None,
        }
        out.insert(chave.clone(), item.clone());
    }
    if out.is_empty() { None } else { Some(Value::Object(out)) }
}

pub fn valid_options(value: &Value) -> bool {
    options_of(value).is_some()
}

/// Preferências depois de um comando da tela: só o que veio muda. None se a janela ficar vazia.
pub fn with_options(settings: &Value, value: &Value) -> Option<Value> {
    let options = options_of(value)?;
    let quiet = quiet_of(settings.get("quietHours").unwrap_or(&Value::Null));
    let privacy = privacy_of(settings.get("privateAlerts").unwrap_or(&Value::Null));
    let start = options.get("start").cloned().unwrap_or_else(|| quiet["start"].clone());
    let end = options.get("end").cloned().unwrap_or_else(|| quiet["end"].clone());
    if minutes_of(&start) == minutes_of(&end) {
        return None;
    }
    Some(json!({
        "quietHours": {
            "enabled": options.get("enabled").cloned().unwrap_or_else(|| quiet["enabled"].clone()),
            "start": start,
            "end": end,
        },
        "privateAlerts": options.get("privacy").cloned().unwrap_or(Value::Bool(privacy)),
    }))
}
