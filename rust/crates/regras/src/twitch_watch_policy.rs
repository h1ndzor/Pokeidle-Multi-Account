//! Porta de src/twitch-watch-policy.js: só destinos da sessão Twitch compartilhada.
use serde_json::Value;

pub const MAX_CHANNELS: usize = 2;

/// planWatch: com risco aceito e opção ligada, até dois canais únicos das escolhas válidas,
/// na ordem em que aparecem; janelas e resgates não são daqui.
pub fn plan_watch(input: &Value) -> Vec<String> {
    let risco = crate::jsval::field(input, "acceptedRisk").and_then(|v| v.as_bool()).unwrap_or(false);
    let ligada = crate::jsval::field(input, "enabled").and_then(|v| v.as_bool()).unwrap_or(false);
    let Some(choices) = crate::jsval::field(input, "choices").and_then(|c| c.as_array()) else {
        return Vec::new();
    };
    if !risco || !ligada {
        return Vec::new();
    }
    let mut canais: Vec<String> = Vec::new();
    for choice in choices {
        let ligada_escolha = crate::jsval::field(choice, "enabled").and_then(|v| v.as_bool()).unwrap_or(false);
        let conta = crate::jsval::field(choice, "account");
        let conta_ok = conta
            .map(|c| crate::jsval::is_integer(c) && crate::jsval::as_f64(c).is_some_and(|f| (0.0..=3.0).contains(&f)))
            .unwrap_or(false);
        if !ligada_escolha || !conta_ok {
            continue;
        }
        let canal = crate::twitch_farm_rules::valid_channel(&crate::jsval::field(choice, "channel").cloned().unwrap_or(Value::Null));
        if !canal.is_empty() && !canais.contains(&canal) {
            canais.push(canal);
        }
        if canais.len() == MAX_CHANNELS {
            break;
        }
    }
    canais
}
