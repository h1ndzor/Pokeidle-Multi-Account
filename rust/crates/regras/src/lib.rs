//! Regras: portas de permissões, políticas de site/comando, alertas, objetivos,
//! atividade, contadores raros e políticas de lives (lote B).
//! Cada arquivo espelha um módulo de `src/`; os arquivos `*_rules` são apoio
//! (validadores de outros módulos que `command-guard` e `lives-policy` usam).
pub mod jsval;
pub mod jsurl;
pub mod url_policy;
pub mod permissions;
pub mod site_policy;
pub mod twitch_farm_rules;
pub mod kick_rules;
pub mod mobile_rules;
pub mod quiet_hours_rules;
pub mod varias_rules;
pub mod command_guard;
pub mod alert_rules;
pub mod game_clock;
pub mod objectives;
pub mod objective_alerts;
pub mod pulse;
pub mod activity;
pub mod account_health;
pub mod rare_tracker;
pub mod twitch_watch_policy;
pub mod lives_policy;
