//! Porta de `src/hidden-economy.js`: modo econômico visual (esconde a view de contas fora de foco).
//! O objeto `win` do Electron entra aqui como os dois booleanos que ele responde.
use serde_json::Value;


/// Preferência local da máquina. Não habilitar por coerção de dados antigos.
pub fn normalize(value: &Value) -> bool {
    value == &serde_json::Value::Bool(true)
}

/// O foco não importa: uma janela visível em segundo plano mantém o layout.
pub fn should_hide(enabled: &Value, visible: bool, minimized: bool) -> bool {
    normalize(enabled) && (!visible || minimized)
}

/// Só a camada visual: devolve a visibilidade a aplicar (`view.setVisible` no app).
/// Recalcular pelo plano atual, não por uma cópia anterior à minimização.
pub fn apply(planned_visible: bool, hide: bool) -> bool {
    planned_visible && !hide
}
