//! Porta de `src/shortcuts.js`: atalhos do app. Lista fechada — nenhuma sequência da tela
//! vira código ou nome de IPC.
use serde_json::{json, Map, Value};

/// Atalhos fixos: id -> acorde padrão (na ordem do JS).
pub const KEYS: [(&str, &str); 11] = [
    ("palette", "Ctrl+K"), ("grid", "Ctrl+Alt+G"), ("columns", "Ctrl+Alt+C"), ("focus", "Ctrl+Alt+F"),
    ("collapse", "Ctrl+Alt+J"), ("painel", "Ctrl+Alt+H"), ("contas", "Ctrl+Alt+N"), ("atividade", "Ctrl+Alt+A"),
    ("ajustes", "Ctrl+Alt+T"), ("ultra", "Ctrl+Alt+U"), ("global", "Ctrl+Alt+M"),
];
const BLOQUEADOS: [&str; 5] = ["Ctrl+Shift+N", "Ctrl+Shift+T", "Ctrl+Shift+J", "Ctrl+Shift+C", "Ctrl+Shift+V"];

pub fn keys() -> Value {
    let mut m = Map::new();
    for (id, acorde) in KEYS {
        m.insert(id.into(), json!(acorde));
    }
    Value::Object(m)
}

pub fn defaults() -> Value {
    let mut m = Map::new();
    for (id, acorde) in KEYS {
        m.insert(id.into(), json!(acorde));
    }
    m.insert("enabled".into(), Value::Bool(false));
    Value::Object(m)
}

fn letra_valida(key: &str) -> bool {
    let b = key.as_bytes();
    b.len() == 1 && b"ACFGHJKMNTUVY".contains(&b[0])
}

/// `Ctrl+K` sozinho vale; com um segundo modificador, tudo menos a lista bloqueada.
fn acorde_permitido(acorde: &str, modificadores: usize) -> bool {
    acorde == "Ctrl+K" || (modificadores > 1 && !BLOQUEADOS.contains(&acorde))
}

/// A sequência vira acorde canônico, ou None quando não serve.
/// O comprimento conta como no JS (unidades UTF-16; entradas de teste são ASCII).
pub fn normalize(s: &Value) -> Option<String> {
    let texto = s.as_str()?;
    if texto.chars().count() > 22 {
        return None;
    }
    let mut parts: Vec<String> = texto.to_uppercase().split('+').map(str::to_string).collect();
    let key = parts.pop()?;
    if !letra_valida(&key) || !parts.iter().any(|p| p == "CTRL") {
        return None;
    }
    let mut vistos: Vec<&String> = Vec::new();
    for p in &parts {
        if !["CTRL", "ALT", "SHIFT"].contains(&p.as_str()) || vistos.contains(&p) {
            return None;
        }
        vistos.push(p);
    }
    let mut acorde = String::from("Ctrl");
    if parts.iter().any(|p| p == "ALT") {
        acorde.push_str("+Alt");
    }
    if parts.iter().any(|p| p == "SHIFT") {
        acorde.push_str("+Shift");
    }
    acorde.push('+');
    acorde.push_str(&key);
    acorde_permitido(&acorde, parts.len()).then_some(acorde)
}

/// A preferência inteira é válida: chaves exatas, acordes distintos e sem roubar o padrão dos outros.
pub fn valid(p: &Value) -> bool {
    let Some(mapa) = p.as_object() else { return false };
    // O atalho do ULTRA saiu: a lista nova tem 10 teclas e a antiga 11. As duas são aceitas (preferência antiga não quebra).
    let antiga = mapa.contains_key("ultra");
    let chaves: Vec<(&str, &str)> = KEYS.iter().copied().filter(|(id, _)| antiga || *id != "ultra").collect();
    if mapa.len() != chaves.len() + 1 {
        return false;
    }
    if mapa.get("enabled") != Some(&Value::Bool(true)) && mapa.get("enabled") != Some(&Value::Bool(false)) {
        return false;
    }
    let mut usados: Vec<String> = Vec::new();
    for (id, padrao) in &chaves {
        let Some(c) = mapa.get(*id) else { return false };
        if !js_truthy(c) {
            return false;
        }
        let Some(canônico) = normalize(c) else { return false };
        if c.as_str() != Some(canônico.as_str()) {
            return false;
        }
        if usados.contains(&canônico) {
            return false;
        }
        if c.as_str() != Some(*padrao) && chaves.iter().any(|(_, outro)| *outro == c.as_str().unwrap_or("")) {
            return false;
        }
        usados.push(canônico);
    }
    true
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

/// String como o `String(...)` do JS produziria (suficiente para o normalize recusar o que não é texto).
fn js_string(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Null => "null".into(),
        Value::Bool(b) => b.to_string(),
        Value::Number(n) => n.to_string(),
        _ => "[object Object]".into(),
    }
}

/// Monta o acorde a partir das teclas modificadoras; meta sempre anula.
pub fn chord(key: &Value, ctrl: bool, alt: bool, shift: bool, meta: bool) -> Option<String> {
    if meta {
        return None;
    }
    let mut partes: Vec<&str> = Vec::new();
    if ctrl {
        partes.push("Ctrl");
    }
    if alt {
        partes.push("Alt");
    }
    if shift {
        partes.push("Shift");
    }
    let chave = js_string(key);
    partes.push(&chave);
    normalize(&json!(partes.join("+")))
}

/// O id do atalho local com esse acorde (ignora `global`); None se nenhum.
pub fn local_action(pref: &Value, combo: &Value) -> Option<&'static str> {
    KEYS.iter()
        .find(|(id, _)| *id != "global" && pref.get(*id) == Some(combo))
        .map(|(id, _)| *id)
}

/// Acelerador do Electron: como o normalize, com Ctrl vira Control.
pub fn accelerator(s: &Value) -> Option<String> {
    normalize(s).map(|a| a.replacen("Ctrl", "Control", 1))
}
