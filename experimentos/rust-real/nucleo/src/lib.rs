//! Partes puras do app de teste: nada aqui abre janela, rede ou navegador.
pub mod bloqueios;
pub mod extensao;
pub mod medicao;
pub mod navegacao;
pub mod porta;
pub mod prova;
pub mod relatorio;

// Copiados de exp/rust-nucleo-regras (2bcab3d, já revisado) sem mexer no código, para poder comparar com o
// original; por isso os avisos de estilo são dispensados aqui. De url_policy.rs só saiu o game_start.
#[allow(clippy::all)]
pub mod jsurl;
#[allow(clippy::all)]
pub mod site_policy;
#[allow(clippy::all)]
pub mod url_policy;
