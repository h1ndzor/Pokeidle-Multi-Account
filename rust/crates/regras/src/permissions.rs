//! Porta de src/permissions.js (a parte sem Electron).
//! NÃO portado: installAccountPermissions e blockAccountDownloads (só fazem sentido com a
//! sessão do Electron; WeakSet e ouvintes de download não existem aqui).
use serde_json::Value;

/// allowsGameCopy: só a permissão de área de transferência higienizada, e só no servidor do jogo.
pub fn allows_game_copy(permission: &Value, url: &Value) -> bool {
    permission.as_str() == Some("clipboard-sanitized-write") && crate::url_policy::game_url(url)
}
