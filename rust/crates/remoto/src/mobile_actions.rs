//! Só a parte de `src/mobile-actions.js` que a autenticação usa: o formato das operações
//! assinadas (`validOp`). A fila de ações em si não foi portada.

pub const NAMES: [&str; 4] = ["hunt.pause", "hunt.resume", "alerts.mute", "alerts.unmute"];

/// `parseIntentOp(op)`: `acao-intencao/<ação>/<conta 0-3>`.
pub fn parse_intent_op(op: &str) -> Option<(&str, u8)> {
    let rest = op.strip_prefix("acao-intencao/")?;
    let (action, account) = rest.rsplit_once('/')?;
    if action.is_empty() || !action.bytes().all(|b| b.is_ascii_lowercase() || b == b'.') {
        return None;
    }
    let account = match account.as_bytes() {
        [d @ b'0'..=b'3'] => d - b'0',
        _ => return None,
    };
    NAMES.contains(&action).then_some((action, account))
}

/// `parseConfirmOp(op)`: `acao-confirmar/<id de 22>`.
pub fn parse_confirm_op(op: &str) -> Option<&str> {
    let id = op.strip_prefix("acao-confirmar/")?;
    (id.len() == 22 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')).then_some(id)
}

/// `validOp(op)`.
pub fn valid_op(op: &str) -> bool {
    op == "snapshot" || parse_intent_op(op).is_some() || parse_confirm_op(op).is_some()
}
