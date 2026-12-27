//! Suporte, extensões e acesso pelo celular (lote de 25/12). Cada arquivo espelha um módulo de `src/`.
//! Disco, processos, relógio, diálogos e rede entram por trait ou parâmetro: nada aqui abre
//! arquivo, processo ou conexão. Diferenças para o JS no README do crate.
pub mod browser_links;
pub mod caminho;
pub mod diagnostics;
pub mod extension_check;
pub mod google_login_log;
mod letras;
pub mod mobile_action_host;
pub mod mobile_audit;
pub mod mobile_controller;
pub mod mobile_policy;
pub mod mobile_serve;
pub mod problem_report;
pub mod process_usage;
pub mod rotom_sniper;
pub mod session_flush;
pub mod windows_memory;

/// O registro do app (`appLog.info` e `appLog.warn`). Falha de gravação não chega aqui.
pub trait Log {
    fn info(&mut self, origem: &str, texto: &str);
    fn warn(&mut self, origem: &str, texto: &str);
}
