//! Porta de src/pulse.js: prioridade do pulso compartilhada entre Node e página.
use crate::jsval;
use serde_json::Value;

pub const PULSES: &[&str] = &["ok", "slow", "problem", "busy", "waiting"];

/// pulseOf: estado null/ausente = waiting; problema com texto = problem; slow = slow;
/// caçando = ok; resto = busy.
pub fn pulse_of(state: Option<&Value>) -> &'static str {
    let Some(state) = state else { return "waiting" };
    if state.is_null() {
        return "waiting";
    }
    if let Some(problem) = jsval::field(state, "problem") {
        if let Some(texto) = problem.as_str() {
            if !jsval::js_trim(texto).is_empty() {
                return "problem";
            }
        }
    }
    if jsval::field(state, "slow").and_then(|s| s.as_bool()).unwrap_or(false) {
        return "slow";
    }
    if jsval::field(state, "place").and_then(|p| p.as_str()) == Some("hunt") {
        "ok"
    } else {
        "busy"
    }
}
