//! Torre: política de escolha (porta de `src/torre-escolha.js`) e as decisões
//! refeitas em Rust com a regra "na dúvida o app não age" (ver o README).
mod entrada;
pub mod escolha;
mod escolha_andar;
pub mod intencao;
mod lembrete;
pub mod registro;
pub mod relogio;
pub mod retrato;
mod sessao;
mod torre;
mod troca;

pub use entrada::{Consulta, Fase, Pedido};
pub use sessao::Sessao;
pub use torre::{Homologacao, Torre, VERSOES_HOMOLOGADAS};
pub use troca::escolher_troca;

/// Texto curto, em português, do porquê de não agir.
pub type Motivo = &'static str;
