//! Registro de erros: porta de `src/app-log.js`, com o valor JSON que as portas de
//! preferências e backup também usam.
pub mod app_log;
pub mod js;
/// Leitor de JSON igual ao `JSON.parse` (nasceu no remoto; o remoto reexporta).
pub mod jsjson;
pub mod tempo;
