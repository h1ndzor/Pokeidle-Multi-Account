//! O que cada webview pode abrir. Usa a decisão já portada de src/site-policy.js no modo ESTRITO
//! (jogo e provedores de login), com links "internos" e sem votação: na dúvida, bloqueia.
use crate::{jsurl, site_policy, url_policy};
use serde_json::Value;

pub const JOGO: &str = "https://pokeidle.io";

/// Regra de uma webview.
#[derive(Debug, Clone, Default, PartialEq)]
pub enum Politica {
    /// Antes de as travas e as extensões estarem prontas: só a página vazia.
    #[default]
    Preparando,
    /// Conta do jogo.
    Conta,
    /// Painel de uma extensão: só páginas da própria extensão (o ID).
    Painel(String),
}

/// Pode abrir este endereço na página principal? (vale também para redirecionamento)
pub fn permite(politica: &Politica, endereco: &str) -> bool {
    match politica {
        Politica::Preparando => endereco == "about:blank",
        Politica::Conta => [false, true].iter().all(|&redireciona| {
            site_policy::check(Some(endereco), endereco, redireciona, Some(true), false, true, false, &|_| false)
                == site_policy::Navegacao::Segue
        }),
        Politica::Painel(id) => id_valido(id) && endereco.starts_with(&format!("chrome-extension://{id}/")),
    }
}

/// Janela nova pedida pela página: nunca abre janela. Devolve true se o endereço pode abrir na
/// própria conta (o mesmo que o app atual faz com "links dentro do app").
pub fn janela_vira_navegacao(politica: &Politica, endereco: &str) -> bool {
    *politica == Politica::Conta
        && matches!(site_policy::janela_nova(endereco, false, &|_| false), site_policy::JanelaNova::AbreLink(_))
        && url_policy::account_url(&Value::String(endereco.into()))
}

pub fn id_valido(id: &str) -> bool {
    id.len() == 32 && id.bytes().all(|b| (b'a'..=b'p').contains(&b))
}

/// Só o nome do site, para o relatório. Nunca devolve caminho, parâmetros, usuário ou senha.
pub fn site_para_relatorio(endereco: &str) -> String {
    match jsurl::parse(endereco) {
        Ok(u) if (u.protocol == "https:" || u.protocol == "http:") && !u.hostname.is_empty() => u.hostname.chars().take(80).collect(),
        _ => "endereço de outro tipo".into(),
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn conta_so_abre_jogo_e_login() {
        for u in ["https://pokeidle.io/", "https://beta.pokeidle.io/x?a=1", "https://accounts.google.com/o/oauth2/auth?x=1",
            "https://discord.com/oauth2/authorize", "https://kick.com/", "https://id.twitch.tv/oauth2"] {
            assert!(permite(&Politica::Conta, u), "{u}");
        }
        for u in ["", "about:blank", "http://pokeidle.io/", "https://pokeidle.io:8443/", "https://a@pokeidle.io/",
            "https://pokeidle.io.evil.com/", "https://evilpokeidle.io/", "https://google.com/", "https://idlehub.io/votar/x",
            "https://topidle.com/jogo/x", "javascript:alert(1)", "data:text/html,x", "file:///C:/x", "edge://settings",
            "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/x.html", "discord://x", "https://bücher.pokeidle.io/"] {
            assert!(!permite(&Politica::Conta, u), "{u}");
        }
    }

    #[test]
    fn preparando_e_painel_sao_fechados() {
        assert!(permite(&Politica::Preparando, "about:blank"));
        assert!(!permite(&Politica::Preparando, "https://pokeidle.io/"));
        let id = "a".repeat(32);
        let p = Politica::Painel(id.clone());
        assert!(permite(&p, &format!("chrome-extension://{id}/cockpit.html")));
        for u in ["https://pokeidle.io/".to_string(), format!("chrome-extension://{}/x", "b".repeat(32)), format!("chrome-extension://{id}.evil/x"), "about:blank".into()] {
            assert!(!permite(&p, &u), "{u}");
        }
        assert!(!permite(&Politica::Painel(String::new()), "chrome-extension:///x"));
    }

    #[test]
    fn janela_nova_nunca_escapa() {
        assert!(janela_vira_navegacao(&Politica::Conta, "https://accounts.google.com/x"));
        assert!(!janela_vira_navegacao(&Politica::Conta, "https://idlehub.io/votar/pokeidle-io"));
        assert!(!janela_vira_navegacao(&Politica::Conta, "about:blank"));
        assert!(!janela_vira_navegacao(&Politica::Painel("a".repeat(32)), "https://pokeidle.io/"));
        assert!(!janela_vira_navegacao(&Politica::Preparando, "https://pokeidle.io/"));
    }

    #[test]
    fn relatorio_so_recebe_o_nome_do_site() {
        assert_eq!(site_para_relatorio("https://login.exemplo.com/cb?code=SEGREDO#token=SEGREDO"), "login.exemplo.com");
        for u in ["https://eu:SEGREDO@exemplo.com/", "data:text/html,SEGREDO", "discord://SEGREDO", "SEGREDO"] {
            assert!(!site_para_relatorio(u).contains("SEGREDO"), "{u}");
        }
    }
}
