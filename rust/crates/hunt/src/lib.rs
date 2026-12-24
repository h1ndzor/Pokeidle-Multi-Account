//! Hunt: portas dos módulos puros de caça/auto hunt do PokeIdle.
//!
//! Os módulos seguem `src/hunt-ranking.js`, `src/hunt-evento.js`,
//! `src/hunt-cotas.js`, `src/hunt-intervalo.js`, `src/hunt-decisao.js` e
//! `src/auto-hunt.js`. O relógio entra por parâmetro e os estados são
//! `serde_json::Value` (JSON puro), como no app.

pub mod auto_hunt;
pub mod evento;
pub mod cotas;
pub mod decisao;
pub mod intervalo;
pub mod ranking;

mod js;
