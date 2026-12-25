//! Orquestração da caça: portas de `src/hunt-executor.js`, `src/hunt-leitor.js`, `src/hunt-v2.js`,
//! `src/passe.js` e `src/ultra.js`.
//!
//! São máquinas de estado sem E/S própria: relógio, disco, avisos, temporizadores e páginas entram
//! por um `trait`, e cada `await` do JavaScript vira um pedido numerado que o chamador responde
//! depois. Nada aqui clica, navega ou lê sozinho. Contratos e diferenças no README do crate.

pub mod hunt_executor;
pub mod hunt_leitor;
pub mod hunt_v2;
pub mod mundo;
pub mod passe;
pub mod ultra;

mod js;
