//! Util: porta dos módulos utilitários de `src/` com o mesmo comportamento.
//!
//! Um arquivo por módulo JS; a paridade fica em `tests/fixtures/*.json`,
//! gerados pelos scripts `tests/gerar-*.cjs` (que rodam o JS original).
//! Divergências conhecidas estão listadas no README do crate.
pub mod format;
pub mod game_clock;
pub mod schedule;
pub mod quiet_hours;
pub mod ui_layout;
pub mod light_mode;
pub mod appearance;
pub mod update_channel;
pub mod hidden_economy;
pub mod performance_profiles;
pub mod shortcuts;
pub mod setup;
pub mod autostart;
