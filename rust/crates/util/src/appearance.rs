//! Porta de `src/appearance.js`: paleta, densidade, texto e movimento, com valores fechados.
use serde_json::{json, Map, Value};

const CHOICES: [(&str, [&str; 3], &str); 4] = [
    ("palette", ["gelo", "brasa", "nevoa"], "gelo"),
    ("density", ["comfortable", "compact", "comfortable"], "comfortable"),
    ("text", ["standard", "large", "standard"], "standard"),
    ("motion", ["system", "on", "off"], "system"),
];

fn lista_de(key: &str) -> Option<&'static [&'static str; 3]> {
    CHOICES.iter().find(|(k, _, _)| *k == key).map(|(_, v, _)| v)
}

/// O par chave/valor é uma escolha válida?
pub fn valid_appearance(key: &Value, value: &Value) -> bool {
    let Some(key) = key.as_str() else { return false };
    let Some(lista) = lista_de(key) else { return false };
    lista.iter().any(|v| value == &json!(v))
}

/// A aparência completa: o que veio vale, o que faltar (ou vier errado) fica no padrão.
pub fn appearance_of(raw: &Value) -> Value {
    let mut out = Map::new();
    for (key, _, padrao) in CHOICES {
        let chave = Value::from(key);
        let valor = raw.get(key).cloned().unwrap_or(Value::Null);
        let uso = if valid_appearance(&chave, &valor) { valor } else { json!(padrao) };
        out.insert(key.into(), uso);
    }
    Value::Object(out)
}

/// Muda uma chave da aparência e grava; se a gravação falhar, volta ao que estava e repassa o erro.
pub fn set_appearance(
    config: &mut Value,
    key: &str,
    value: &Value,
    save: impl FnOnce() -> Result<(), String>,
) -> Result<(), String> {
    if !valid_appearance(&json!(key), value) {
        return Err("Aparência inválida".into());
    }
    let anterior = config.get("appearance").cloned();
    let mut nova = appearance_of(anterior.as_ref().unwrap_or(&Value::Null));
    nova[key] = value.clone();
    config["appearance"] = nova;
    match save() {
        Ok(()) => Ok(()),
        Err(e) => {
            match anterior {
                Some(v) => config["appearance"] = v,
                None => {
                    if let Some(mapa) = config.as_object_mut() {
                        mapa.remove("appearance");
                    }
                }
            }
            Err(e)
        }
    }
}

pub fn set_palette(config: &mut Value, value: &Value, save: impl FnOnce() -> Result<(), String>) -> Result<(), String> {
    set_appearance(config, "palette", value, save)
}

/// Mantém o contrato de JSON do módulo para testes: objeto de padrões explícito.
pub fn padroes() -> Value {
    let mut out = Map::new();
    for (key, _, padrao) in CHOICES {
        out.insert(key.into(), json!(padrao));
    }
    Value::Object(out)
}
