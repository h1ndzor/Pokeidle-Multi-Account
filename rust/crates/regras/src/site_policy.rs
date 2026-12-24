//! Porta de src/site-policy.js (a parte sem Electron: loginURL, accountURL, gameStart e a
//! decisão pura do guardAccount; os ouvintes de navegação ficam no Electron).
use serde_json::Value;

/// O que o check do guardAccount decide para uma navegação.
#[derive(Debug, Clone, PartialEq)]
pub enum Navegacao {
    /// Sem preventDefault; o Electron segue.
    Segue,
    /// preventDefault e nada mais.
    Bloqueia,
    /// preventDefault + openVote(url).
    Voto(String),
    /// preventDefault + openLink(url).
    Link(String),
}

/// check(event, target, redirect) do guardAccount. url_do_evento é o event.url (pode faltar);
/// alvo é o target do ouvinte; quadro_principal é event.isMainFrame, que no JS pode estar
/// ausente — ausente NÃO é falso (undefined === false é falso).
pub fn check(
    url_do_evento: Option<&str>,
    alvo: &str,
    redireciona: bool,
    quadro_principal: Option<bool>,
    locked: bool,
    strict: bool,
    external: bool,
    eh_voto: &dyn Fn(&str) -> bool,
) -> Navegacao {
    let url: &str = url_do_evento.unwrap_or(alvo);
    if crate::url_policy::web_url(url).is_err() {
        return Navegacao::Bloqueia;
    }
    if redireciona && quadro_principal == Some(false) {
        return Navegacao::Segue;
    }
    if locked && (!redireciona || strict) {
        return Navegacao::Bloqueia;
    }
    let voto = eh_voto(url);
    if !redireciona && voto {
        return Navegacao::Voto(url.to_string());
    }
    let url_value = Value::String(url.to_string());
    if (strict && !crate::url_policy::account_url(&url_value))
        || (!redireciona && external && crate::url_policy::is_twitch_url(&url_value))
    {
        return Navegacao::Link(url.to_string());
    }
    Navegacao::Segue
}

/// Resultado do setWindowOpenHandler: sempre nega, mas pode votar ou abrir link antes.
#[derive(Debug, Clone, PartialEq)]
pub enum JanelaNova {
    /// Nega sem efeito extra (locked, ou nem voto nem link).
    SoNega,
    /// voteResponse() e nega.
    RespondeVoto,
    /// openLink(url) e nega.
    AbreLink(String),
}

pub fn janela_nova(url: &str, locked: bool, eh_voto: &dyn Fn(&str) -> bool) -> JanelaNova {
    if !locked {
        if eh_voto(url) {
            return JanelaNova::RespondeVoto;
        }
        return JanelaNova::AbreLink(url.to_string());
    }
    JanelaNova::SoNega
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::jsurl::testes::{variantes, CASOS_R2, OUTRAS_FAIXAS};

    // Regressão da r2 na navegação: o Node lança no new URL e o guardAccount bloqueia; aqui
    // também, em qualquer combinação de redirecionamento, trava, estrito e externo.
    #[test]
    fn idna_divergente_bloqueia_a_navegacao() {
        let nunca = |_: &str| false;
        assert_eq!(check(None, "https://ok.pokeidle.io/", false, Some(true), false, true, true, &nunca), Navegacao::Segue);
        for cp in CASOS_R2.iter().chain(OUTRAS_FAIXAS.iter()) {
            for sufixo in ["pokeidle.io", "twitch.tv"] {
                for u in variantes(*cp, sufixo) {
                    for (redir, locked, strict, external) in [
                        (false, false, false, false),
                        (false, false, true, true),
                        (true, false, true, false),
                        (true, true, false, true),
                    ] {
                        let r = check(Some(&u), "https://pokeidle.io/", redir, Some(true), locked, strict, external, &nunca);
                        assert_eq!(r, Navegacao::Bloqueia, "{u}");
                    }
                }
            }
        }
    }
}
