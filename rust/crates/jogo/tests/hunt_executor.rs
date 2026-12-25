//! Paridade com `src/hunt-executor.js`: roteiros congelados em `fixtures/hunt_executor.json`.
mod comum;
use comum::*;

#[test]
fn roteiros_e_sorteios_iguais_ao_js() {
    let f = fixture(include_str!("fixtures/hunt_executor.json"));
    let total = repetir(&f["roteiros"], criar, passo, colher) + repetir(&f["sorteados"], criar, passo, colher);
    assert!(total > 8000, "{total}");
}
