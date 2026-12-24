//! Porta de src/permissions.js (a parte sem Electron).
//! NÃO portado: installAccountPermissions e blockAccountDownloads (só fazem sentido com a
//! sessão do Electron; WeakSet e ouvintes de download não existem aqui).
use serde_json::Value;

/// allowsGameCopy: só a permissão de área de transferência higienizada, e só no servidor do jogo.
pub fn allows_game_copy(permission: &Value, url: &Value) -> bool {
    permission.as_str() == Some("clipboard-sanitized-write") && crate::url_policy::game_url(url)
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::jsurl::testes::{variantes, CASOS_R2, OUTRAS_FAIXAS};

    fn pede(url: &str) -> bool {
        allows_game_copy(&Value::String("clipboard-sanitized-write".into()), &Value::String(url.into()))
    }

    // Regressão da r2: os 18 pontos (e exemplos das outras faixas medidas) concediam a cópia
    // aqui e o allowsGameCopy do Node v24.22.1 recusava. Literais e percent-codificados.
    #[test]
    fn idna_divergente_nao_concede_copia() {
        assert!(pede("https://pokeidle.io/"));
        assert!(pede("https://ok.pokeidle.io/"));
        for cp in CASOS_R2.iter().chain(OUTRAS_FAIXAS.iter()) {
            for u in variantes(*cp, "pokeidle.io") {
                assert!(!pede(&u), "{u}");
            }
        }
        assert!(!pede("https://%D5%98.pokeidle.io/"));
        assert!(!pede("https://\u{558}.pokeidle.io/"));
    }

    // Host internacionalizado nunca concede (o Node concede bücher; aqui recusa, lado seguro).
    #[test]
    fn host_internacionalizado_nao_concede_copia() {
        for u in [
            "https://bücher.pokeidle.io/",
            "https://xn--bcher-kva.pokeidle.io/",
            "https://%C3%BC.pokeidle.io/",
            "https://\u{5d0}\u{8c9}.pokeidle.io/",
            "https://\u{628}\u{200c}\u{1e935}.pokeidle.io/",
            "https://xn--0.pokeidle.io/",
        ] {
            assert!(!pede(u), "{u}");
        }
    }
}
