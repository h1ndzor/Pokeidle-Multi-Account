//! Porta de `src/performance-profiles.js`: perfis de desempenho, só preferências locais reversíveis.
//! ULTRA é estado da sessão do jogo, não uma preferência.
use serde_json::{json, Value};

const LABELS: [&str; 4] = ["Modo leve", "Modo econômico", "Impedir suspensão", "Recarga por memória"];
const PRESETS: [(&str, [bool; 4]); 5] = [
    ("Equilibrado", [false, false, false, true]),
    ("Economia", [true, true, false, true]),
    ("Máximo", [false, false, false, false]),
    ("Noite", [true, true, true, true]),
    ("Jogando", [true, false, false, false]),
];

pub fn valid(id: &Value) -> bool {
    id.as_str().map(|s| PRESETS.iter().any(|(nome, _)| *nome == s)).unwrap_or(false)
}

/// `[c.lightMode, c.economy, c.keepAwake, c.memory.enabled]`. Err replica o TypeError do JS
/// quando falta `memory` no config.
pub fn read_values(c: &Value) -> Result<Vec<Value>, String> {
    let Some(memory) = c.get("memory") else { return Err("TypeError".into()) };
    let Some(enabled) = memory.get("enabled") else { return Err("TypeError".into()) };
    Ok(vec![
        c.get("lightMode").cloned().unwrap_or(Value::Null),
        c.get("economy").cloned().unwrap_or(Value::Null),
        c.get("keepAwake").cloned().unwrap_or(Value::Null),
        enabled.clone(),
    ])
}

fn preset_de(id: &str) -> Option<[bool; 4]> {
    PRESETS.iter().find(|(nome, _)| *nome == id).map(|(_, v)| *v)
}

/// O perfil ativo só quando o config bate exatamente com o preset.
pub fn active(c: &Value) -> Result<Option<String>, String> {
    let atual = read_values(c)?;
    let Some(id) = c.get("performanceProfile").and_then(Value::as_str) else { return Ok(None) };
    let Some(preset) = preset_de(id) else { return Ok(None) };
    let bate = atual.len() == 4
        && atual.iter().zip(preset).all(|(v, p)| *v == Value::Bool(p));
    Ok(if bate { Some(id.to_string()) } else { None })
}

/// Para cada perfil, o que mudaria no config atual.
pub fn describe(c: &Value) -> Result<Value, String> {
    let atual = read_values(c)?;
    Ok(Value::Array(
        PRESETS.iter().map(|(id, valores)| {
            let mut mudancas: Vec<Value> = Vec::new();
            for (i, label) in LABELS.iter().enumerate() {
                if atual.get(i) != Some(&Value::Bool(valores[i])) {
                    mudancas.push(json!(format!("{}{}", if valores[i] { "Ligar: " } else { "Desligar: " }, label)));
                }
            }
            json!({ "id": id, "changes": mudancas })
        }).collect(),
    ))
}

pub fn snapshot(c: &Value) -> Result<Value, String> {
    Ok(json!({ "values": read_values(c)?, "id": active(c)? }))
}

/// Aplica os valores guardados de volta no config. Err replica o TypeError (sem `memory`).
pub fn restore(c: &mut Value, snap: &Value) -> Result<(), String> {
    let Some(values) = snap.get("values").and_then(Value::as_array) else { return Err("TypeError".into()) };
    if values.len() != 4 {
        return Err("TypeError".into());
    }
    c["lightMode"] = values[0].clone();
    c["economy"] = values[1].clone();
    c["keepAwake"] = values[2].clone();
    let Some(memory) = c.get_mut("memory") else { return Err("TypeError".into()) };
    memory["enabled"] = values[3].clone();
    c["performanceProfile"] = snap.get("id").cloned().unwrap_or(Value::Null);
    Ok(())
}

/// Como [`describe`], sem o rótulo da recarga por memória: no app em Rust essa opção não existe, e nenhuma prévia
/// pode prometê-la. Err replica o TypeError do JS (sem `memory`).
pub fn describe_sem_memoria(c: &Value) -> Result<Value, String> {
    let mut lista = describe(c)?;
    for perfil in lista.as_array_mut().into_iter().flatten() {
        if let Some(mudancas) = perfil.get_mut("changes").and_then(Value::as_array_mut) {
            mudancas.retain(|m| !m.as_str().is_some_and(|t| t.ends_with(LABELS[3])));
        }
    }
    Ok(lista)
}

/// Como [`active`], ignorando a recarga por memória (opção que não existe no app em Rust): o perfil vale quando os
/// três valores que agem batem com o preset. Err replica o TypeError do JS (sem `memory`).
pub fn active_sem_memoria(c: &Value) -> Result<Option<String>, String> {
    let atual = read_values(c)?;
    let Some(id) = c.get("performanceProfile").and_then(Value::as_str) else { return Ok(None) };
    let Some(preset) = preset_de(id) else { return Ok(None) };
    let bate = atual.len() == 4 && atual.iter().take(3).zip(preset.iter().take(3)).all(|(v, p)| *v == Value::Bool(*p));
    Ok(if bate { Some(id.to_string()) } else { None })
}

/// Aplica um perfil; devolve o retrato de antes para permitir desfazer. Err replica os erros do JS.
pub fn apply(c: &mut Value, id: &Value) -> Result<Value, String> {
    if !valid(id) {
        return Err("Perfil inválido".into());
    }
    let antes = snapshot(c)?;
    let id_str = id.as_str().unwrap();
    let valores = preset_de(id_str).unwrap();
    restore(c, &json!({ "values": valores, "id": id_str }))?;
    Ok(antes)
}
