//! Ponte entre as telas atuais (`src/*.html`) e os crates: recebe os pedidos de `window.poke`, guarda o estado e
#![recursion_limit = "512"] // Os objetos grandes de `json!` (preferências e estado das telas).
//! diz o que a janela deve fazer. Não abre janela, página nem rede; quem faz isso é `rust/app`.
pub mod area;
pub mod avisador;
pub mod bandeja;
mod avisos;
pub mod bloqueio;
pub mod catalogo;
pub mod celular;
pub mod config;
pub mod desenho;
pub mod disco;
pub mod envio;
pub mod estado;
pub mod extensoes;
mod guardados;
pub mod js;
pub mod leitura;
pub mod live;
pub mod lives_app;
pub mod memoria;
pub mod monitores;
pub mod navegacao;
pub mod nucleo;
pub mod problema;
pub mod prazo;
pub mod processo;
pub mod preferencias_app;
pub mod relatorio;
pub mod telas;
pub mod trava;
pub mod uso;
pub mod vaga;

/// Funções puras de `src/autostart.js` (o Windows fica em `rust/app`).
pub use util::autostart;
