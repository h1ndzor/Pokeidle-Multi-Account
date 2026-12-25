//! O que falta em `monitor::js` e `regras::jsval`: a coerção para texto que LANÇA no JavaScript.
use serde_json::Value;

/// Mensagem do `TypeError` do V8 quando `String(objeto)` não acha um `toString` que sirva.
pub const ERRO_TEXTO: &str = "Cannot convert object to primitive value";

/// `String(valor)` de um valor vindo de JSON. Um objeto com `toString` próprio (nunca é função em
/// JSON) lança, inclusive dentro de lista (o `join` converte item por item).
pub fn para_texto(v: &Value) -> Result<String, String> {
    match v {
        Value::Object(m) if m.contains_key("toString") => Err(ERRO_TEXTO.into()),
        Value::Array(lista) => {
            let partes: Result<Vec<String>, String> =
                lista.iter().map(|e| if e.is_null() { Ok(String::new()) } else { para_texto(e) }).collect();
            Ok(partes?.join(","))
        }
        outro => Ok(monitor::js::para_texto(outro)),
    }
}

/// `String(valor ?? '')`.
pub fn texto_ou_vazio(v: Option<&Value>) -> Result<String, String> {
    v.filter(|v| !v.is_null()).map_or(Ok(String::new()), para_texto)
}
