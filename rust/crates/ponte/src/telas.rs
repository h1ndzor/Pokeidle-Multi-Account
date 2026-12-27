//! As telas locais do app e quem é quem: rótulo da webview, arquivo e endereço que ela pode ter.

/// Uma tela de `src/`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Tela {
    /// `rail.html`
    Trilho,
    /// `status.html`
    Rodape,
    /// `index.html`: barra de cima e configurações.
    Principal,
    /// `toggle.html`: esconder e mostrar os controles.
    Controles,
    /// `grid-shortcut.html`: voltar ao grid com os controles escondidos.
    VoltarAoGrid,
    /// `cards.html` da conta: cartão do modo leve ou coluna do foco.
    Cartao(usize),
    /// `unlock.html`: pede a senha. Travado o app, é a única tela que aparece e a única que ele atende.
    Bloqueio,
    /// `report.html`: relatório flutuante, a única tela com janela própria. Só existe enquanto está aberto.
    Relatorio,
}

impl Tela {
    /// As telas da janela principal, na ordem de empilhamento: a última fica por cima.
    pub const DA_JANELA: [Tela; 10] = [
        Tela::Cartao(0),
        Tela::Cartao(1),
        Tela::Cartao(2),
        Tela::Cartao(3),
        Tela::Trilho,
        Tela::Rodape,
        Tela::Principal,
        Tela::Controles,
        Tela::VoltarAoGrid,
        Tela::Bloqueio,
    ];

    pub fn todas() -> impl Iterator<Item = Tela> {
        Tela::DA_JANELA.into_iter().chain([Tela::Relatorio])
    }

    /// Nome da webview. Todos começam com "tela-", o único padrão que `capabilities/telas.json` libera.
    pub fn rotulo(self) -> &'static str {
        match self {
            Tela::Trilho => "tela-trilho",
            Tela::Rodape => "tela-rodape",
            Tela::Principal => "tela-principal",
            Tela::Controles => "tela-controles",
            Tela::VoltarAoGrid => "tela-voltar",
            Tela::Bloqueio => "tela-bloqueio",
            Tela::Cartao(0) => "tela-cartao-0",
            Tela::Cartao(1) => "tela-cartao-1",
            Tela::Cartao(2) => "tela-cartao-2",
            Tela::Cartao(_) => "tela-cartao-3",
            Tela::Relatorio => "tela-relatorio",
        }
    }

    pub fn de_rotulo(rotulo: &str) -> Option<Tela> {
        Tela::todas().find(|t| t.rotulo() == rotulo)
    }

    pub fn arquivo(self) -> &'static str {
        match self {
            Tela::Trilho => "rail.html",
            Tela::Rodape => "status.html",
            Tela::Principal => "index.html",
            Tela::Controles => "toggle.html",
            Tela::VoltarAoGrid => "grid-shortcut.html",
            Tela::Bloqueio => "unlock.html",
            Tela::Cartao(_) => "cards.html",
            Tela::Relatorio => "report.html",
        }
    }

    /// O endereço é exatamente o da tela? Vale para abrir a página e para aceitar um pedido dela.
    pub fn endereco_confere(self, endereco: &str) -> bool {
        // No Windows o Tauri serve os arquivos embutidos em http://tauri.localhost e abre o index.html na raiz.
        let Some(caminho) = endereco.strip_prefix("http://tauri.localhost/") else { return false };
        caminho == self.arquivo() || (self == Tela::Principal && caminho.is_empty())
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn cada_tela_tem_nome_proprio_e_so_aceita_o_seu_endereco() {
        for t in Tela::todas() {
            assert_eq!(Tela::de_rotulo(t.rotulo()), Some(t));
            assert!(t.rotulo().starts_with("tela-"));
            assert!(t.endereco_confere(&format!("http://tauri.localhost/{}", t.arquivo())));
            for u in [
                "", "about:blank", "https://pokeidle.io/", "http://tauri.localhost.evil.com/index.html", "https://tauri.localhost/index.html",
                "http://tauri.localhost/outra.html", "http://tauri.localhost/index.html?x", "http://tauri.localhost/index.html#x",
                "http://tauri.localhost:80/index.html", "http://eu@tauri.localhost/index.html",
            ] {
                assert!(!t.endereco_confere(u), "{t:?} {u}");
            }
        }
        assert!(Tela::Principal.endereco_confere("http://tauri.localhost/") && !Tela::Trilho.endereco_confere("http://tauri.localhost/"));
        for r in ["conta-0", "principal", "tela-", "tela-cartao-4", "TELA-TRILHO"] {
            assert_eq!(Tela::de_rotulo(r), None);
        }
    }

    /// A CI só libera o `.exe` com as conferências de cada webview desta lista (`app/ci/passos.json`). O relatório tem passos próprios.
    #[test]
    fn a_ci_confere_todas_as_telas_e_contas() {
        let lista: serde_json::Value = serde_json::from_str(include_str!("../../../app/ci/passos.json")).unwrap();
        let telas = Tela::DA_JANELA.map(|t| format!("{} ({})", t.rotulo(), t.arquivo()));
        assert_eq!(lista["telas"], serde_json::json!(telas));
        assert_eq!(crate::nucleo::CONTAS, 4, "conferir.ps1 exige as contas 1 a 4");
    }
}
