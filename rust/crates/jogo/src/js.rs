//! Ajudas internas sobre valores JSON com as regras do JavaScript. Não porta nenhum módulo do app.
use serde_json::Value;

pub(crate) use regras::activity::js_truthy as verdade;
pub(crate) use regras::jsval::{as_f64, js_trim, regex_s, safe_integer};

const NULO: Value = Value::Null;

/// `obj.chave`; ausente vira nulo.
pub(crate) fn campo<'a>(v: &'a Value, chave: &str) -> &'a Value {
    v.get(chave).unwrap_or(&NULO)
}

pub(crate) fn sim(v: &Value, chave: &str) -> bool {
    verdade(campo(v, chave))
}

pub(crate) fn texto<'a>(v: &'a Value, chave: &str) -> Option<&'a str> {
    campo(v, chave).as_str()
}

/// Referência opaca (página, documento, conexão): texto não vazio.
pub(crate) fn refere(v: &Value, chave: &str) -> Option<String> {
    texto(v, chave).filter(|s| !s.is_empty()).map(str::to_string)
}

/// Número finito; outro tipo é "sem dado" (nunca zero).
pub(crate) fn numero(v: &Value, chave: &str) -> Option<f64> {
    as_f64(campo(v, chave)).filter(|n| n.is_finite())
}
