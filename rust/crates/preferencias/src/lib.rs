//! Preferências e backup: portas de `src/preferences-guard.js`, `src/restricted-write.js`,
//! `src/backup.js`, `src/backup-session.js` e da política de `src/password-lock.js`.
//! Disco, relógio, sorteio, registro e derivação de senha entram por parâmetro. A derivação de verdade é [`senha::derivar`].
pub mod backup;
pub mod backup_session;
pub mod bloqueio;
pub mod gravacao;
pub mod guarda;
pub mod senha;
pub mod validadores;
