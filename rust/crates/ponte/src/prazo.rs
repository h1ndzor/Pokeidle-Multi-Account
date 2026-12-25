//! Prazo de um pedido das telas. Quem desiste de esperar lê "não respondeu": o pedido não pode acontecer depois disso.
use std::time::Duration;

pub const VENCIDO: &str = "O app não respondeu. Tente de novo.";
/// Quanto a tela espera pela resposta.
pub const RESPOSTA: Duration = Duration::from_secs(30);
/// Quanto o pedido pode esperar na fila. A diferença é o tempo de atender antes de a tela desistir.
const NA_FILA: Duration = Duration::from_secs(25);

/// Um pedido que esperou `na_fila` ainda deve ser atendido?
pub fn ainda_vale(na_fila: Duration) -> bool {
    na_fila < NA_FILA
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn pedido_vencido_e_descartado_antes_de_a_tela_desistir() {
        assert!(ainda_vale(Duration::ZERO) && ainda_vale(NA_FILA - Duration::from_millis(1)));
        assert!(!ainda_vale(NA_FILA) && !ainda_vale(RESPOSTA) && !ainda_vale(Duration::MAX));
        assert!(NA_FILA < RESPOSTA);
    }
}
