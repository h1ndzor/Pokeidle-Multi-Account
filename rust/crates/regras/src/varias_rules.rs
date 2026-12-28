//! Validadores de módulos variados que o command-guard consulta:
//! update-channel, schedule, performance-profiles, appearance, period-summary e hunt-v2 (comando).
use crate::jsval;
use serde_json::{json, Map, Value};

// ===== update-channel.js =====
pub fn canal_atualizacao_valido(value: &Value) -> bool {
    matches!(value.as_str(), Some("stable") | Some("beta"))
}

// ===== schedule.js =====
fn chaves_exatas(v: &Value, lista: &[&str]) -> bool {
    match v {
        Value::Object(m) => {
            m.len() == lista.len() && lista.iter().all(|k| m.contains_key(*k))
        }
        _ => false,
    }
}

fn relogio(s: &Value) -> bool {
    let Some(t) = s.as_str() else { return false };
    let b = t.as_bytes();
    let d = [b[0], b[1], b[3], b[4]];
    b.len() == 5
        && b[2] == b':'
        && d.iter().all(|c| c.is_ascii_digit())
        && (b[0] == b'0' || b[0] == b'1' || (b[0] == b'2' && b[1] <= b'3'))
        && b[3] <= b'5'
}

/// valid de schedule.js.
pub fn agenda_valida(v: &Value) -> bool {
    if !chaves_exatas(v, &["enabled", "ranges"]) {
        return false;
    }
    let m = v.as_object().unwrap();
    if !m["enabled"].is_boolean() {
        return false;
    }
    let Some(ranges) = m["ranges"].as_array() else { return false };
    if ranges.len() > 8 {
        return false;
    }
    if m["enabled"].as_bool().unwrap() && ranges.is_empty() {
        return false;
    }
    ranges.iter().all(|r| {
        if !chaves_exatas(r, &["days", "start", "end"]) {
            return false;
        }
        let rm = r.as_object().unwrap();
        let Some(days) = rm["days"].as_array() else { return false };
        if days.is_empty() || days.len() > 7 {
            return false;
        }
        // new Set(r.days).size === r.days.length (mesmo valor; -0 conta como 0).
        let mut vistas: Vec<u64> = Vec::new();
        for d in days {
            let Some(f) = jsval::as_f64(d) else { return false };
            if !jsval::is_integer(d) || !(0.0..=6.0).contains(&f) {
                return false;
            }
            let bits = if f == 0.0 { 0u64 } else { f.to_bits() };
            if vistas.contains(&bits) {
                return false;
            }
            vistas.push(bits);
        }
        relogio(&rm["start"]) && relogio(&rm["end"]) && rm["start"] != rm["end"]
    })
}

// ===== performance-profiles.js =====
pub const PERFIS: &[&str] = &["Equilibrado", "Economia", "Máximo", "Noite", "Jogando"];

pub fn perfil_valido(id: &Value) -> bool {
    matches!(id.as_str(), Some(s) if PERFIS.contains(&s))
}

// ===== appearance.js =====
fn escolha_aparencia(key: &str) -> Option<&'static [&'static str]> {
    match key {
        "palette" => Some(&["gelo", "brasa", "nevoa"]),
        "density" => Some(&["comfortable", "compact"]),
        "text" => Some(&["standard", "large"]),
        "motion" => Some(&["system", "on", "off"]),
        _ => None,
    }
}

pub fn aparencia_valida(key: &Value, value: &Value) -> bool {
    let Some(k) = key.as_str() else { return false };
    let Some(opcoes) = escolha_aparencia(k) else { return false };
    matches!(value.as_str(), Some(v) if opcoes.contains(&v))
}

// ===== period-summary.js =====
pub fn preferencia_periodo_valida(p: &Value) -> bool {
    let Some(m) = p.as_object() else { return false };
    if m.len() != 3 || !m.contains_key("daily") || !m.contains_key("weekly") || !m.contains_key("hour") {
        return false;
    }
    m["daily"].is_boolean() && m["weekly"].is_boolean() && jsval::is_integer(&m["hour"])
        && jsval::as_f64(&m["hour"]).is_some_and(|f| (0.0..24.0).contains(&f))
}

// ===== hunt-v2.js (só o comando) =====
pub fn hunt_comando_valido(value: &Value) -> bool {
    // !value || Array.isArray(value) || !Object.hasOwn(value,'id')
    if !value.is_object() {
        return false;
    }
    let Some(m) = value.as_object() else { return false };
    let Some(id) = m.get("id") else { return false };
    if !jsval::is_integer(id) {
        return false;
    }
    let Some(idf) = jsval::as_f64(id) else { return false };
    if !(0.0..=3.0).contains(&idf) {
        return false;
    }
    // pref = value sem a chave id (resto do objeto).
    let mut pref = Map::new();
    for (k, v) in m {
        if k != "id" {
            pref.insert(k.clone(), v.clone());
        }
    }
    hunt_pref_valida(&Value::Object(pref))
}

/// valida(p) de hunt-v2.js: chaves exatas de defaults.
fn hunt_pref_valida(p: &Value) -> bool {
    let Some(m) = p.as_object() else { return false };
    const KEYS: &[&str] = &[
        "sugerirHunt",
        "plano",
        "modo",
        "limiarXpEvento",
        "restanteMinimoEvento",
        "carencia",
    ];
    if m.len() != KEYS.len() || !KEYS.iter().all(|k| m.contains_key(*k)) {
        return false;
    }
    if !m["sugerirHunt"].is_boolean() {
        return false;
    }
    if !matches!(m["modo"].as_str(), Some("trocar") | Some("sugerir")) {
        return false;
    }
    if !matches!(m["plano"].as_str(), Some("xp") | Some("farm")) {
        return false;
    }
    let inteiro_entre = |v: &Value, min: f64, max: f64| -> bool {
        jsval::is_integer(v) && jsval::as_f64(v).is_some_and(|f| f >= min && f <= max)
    };
    inteiro_entre(&m["limiarXpEvento"], 0.0, 10000.0)
        && inteiro_entre(&m["restanteMinimoEvento"], 0.0, 604800.0)
        && inteiro_entre(&m["carencia"], 120.0, 86400.0)
}

// ===== shortcuts.js (só o que o command-guard usa: valid e normalize) =====
const ATALHOS: &[(&str, &str)] = &[
    ("palette", "Ctrl+K"),
    ("grid", "Ctrl+Alt+G"),
    ("columns", "Ctrl+Alt+C"),
    ("focus", "Ctrl+Alt+F"),
    ("collapse", "Ctrl+Alt+J"),
    ("painel", "Ctrl+Alt+H"),
    ("contas", "Ctrl+Alt+N"),
    ("atividade", "Ctrl+Alt+A"),
    ("ajustes", "Ctrl+Alt+T"),
    ("ultra", "Ctrl+Alt+U"),
    ("global", "Ctrl+Alt+M"),
];

/// normalize: devolve o acorde normalizado ou None.
pub fn atalho_normalizado(s: &str) -> Option<String> {
    if jsval::js_len(s) > 22 {
        return None;
    }
    let mut parts: Vec<String> = s.to_uppercase().split('+').map(String::from).collect();
    let key = parts.pop()?;
    if key.chars().count() != 1 || !"ACFGHJKMNTUVY".contains(key.as_str()) {
        return None;
    }
    if !parts.iter().any(|p| p == "CTRL") {
        return None;
    }
    if parts.iter().any(|p| !matches!(p.as_str(), "CTRL" | "ALT" | "SHIFT")) {
        return None;
    }
    let mut vistas: Vec<&String> = Vec::new();
    for p in &parts {
        if vistas.contains(&p) {
            return None;
        }
        vistas.push(p);
    }
    let mut chord = String::from("Ctrl");
    if parts.iter().any(|p| p == "ALT") {
        chord += "+Alt";
    }
    if parts.iter().any(|p| p == "SHIFT") {
        chord += "+Shift";
    }
    chord.push('+');
    chord.push_str(&key);
    if chord == "Ctrl+K" {
        return Some(chord);
    }
    let proibidos = ["Ctrl+Shift+N", "Ctrl+Shift+T", "Ctrl+Shift+J", "Ctrl+Shift+C", "Ctrl+Shift+V"];
    if parts.len() > 1 && !proibidos.contains(&chord.as_str()) {
        return Some(chord);
    }
    None
}

/// valid de shortcuts.js sobre JSON: objeto com exatamente as 12 chaves.
pub fn atalhos_validos(p: &Value) -> bool {
    let Some(m) = p.as_object() else { return false };
    // O atalho do ULTRA saiu: a lista nova tem 10 teclas e a antiga 11. As duas são aceitas (preferência antiga não quebra).
    let antiga = m.contains_key("ultra");
    let chaves: Vec<(&str, &str)> = ATALHOS.iter().copied().filter(|(id, _)| antiga || *id != "ultra").collect();
    if m.len() != chaves.len() + 1 || !m.contains_key("enabled") || !m["enabled"].is_boolean() {
        return false;
    }
    let mut usados: Vec<String> = Vec::new();
    for (id, def) in &chaves {
        let Some(c) = m.get(*id) else { return false };
        let Some(cs) = c.as_str() else { return false };
        if cs.is_empty() {
            return false;
        }
        let Some(norm) = atalho_normalizado(cs) else { return false };
        if cs != norm {
            return false;
        }
        if usados.contains(&cs.to_string()) {
            return false;
        }
        if cs != *def && chaves.iter().any(|(_, d2)| cs == *d2) {
            return false;
        }
        usados.push(cs.to_string());
    }
    true
}

/// Mantém serde_json::json! em uso para o compilador não reclamar em variantes futuras.
#[allow(dead_code)]
fn _doc() -> Value {
    json!({})
}
