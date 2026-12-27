//! Preferências e backup: portas de `src/preferences-guard.js`, `src/restricted-write.js`,
//! `src/backup.js`, `src/backup-session.js` e da política de `src/password-lock.js`.
//! Disco, relógio, sorteio, registro e derivação de senha entram por parâmetro. A derivação de verdade é [`senha::derivar`].

/// Profundidade máxima de um arquivo local de preferências/bloqueio que entra no
/// ciclo de carregar, aplicar, copiar, comparar e gravar. O `JSON.parse` do JS não
/// tem limite, mas clone, comparação e gravação indentada daqui são recursivos;
/// mais fundo que isso conta como arquivo ilegível (recusa segura, erro controlado,
/// nada alterado). Decisão própria de profundidade, separada da de números, que
/// segue o `JSON.parse` do Node.
pub const LIMITE_NIVEIS: usize = 1000;

pub mod backup;
pub mod backup_session;
pub mod bloqueio;
pub mod gravacao;
pub mod guarda;
pub mod senha;
pub mod validadores;
