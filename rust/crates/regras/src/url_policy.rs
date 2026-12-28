//! gameURL (de src/backup.js), webURL/isTwitchURL (de src/browser-links.js) e as regras de
//! site derivadas deles. O leitor de endereço é src/jsurl.rs; ver as diferenças documentadas lá.
use crate::jsurl::{self, JsUrl};
use serde_json::Value;

const GAME_HOST: &str = "pokeidle.io";

/// Os servidores em que a pessoa digita a senha dentro de uma conta do jogo.
pub const PROVEDORES_DE_LOGIN: &[&str] =
    &["accounts.google.com", "discord.com", "kick.com", "www.twitch.tv", "twitch.tv", "passport.twitch.tv", "id.twitch.tv"];

fn is_game_host(host: &str) -> bool {
    host == GAME_HOST || host.ends_with(&format!(".{GAME_HOST}"))
}

/// gameURL: https, sem credenciais, na porta padrão (443 some) e no servidor do jogo.
/// Nunca falha: o que não é texto nem endereço válido fica fora (false).
pub fn game_url(value: &Value) -> bool {
    let Some(s) = value.as_str() else { return false };
    match jsurl::parse(s) {
        Ok(url) => {
            url.protocol == "https:"
                && url.username.is_empty()
                && url.password.is_empty()
                && url.port.is_empty()
                && is_game_host(&url.hostname)
        }
        Err(()) => false,
    }
}

/// webURL no formato usado por loginURL/isTwitchURL: http/https sem credenciais; outro caso falha.
pub fn web_url(value: &str) -> Result<JsUrl, ()> {
    let url = jsurl::parse(value)?;
    if url.protocol != "http:" && url.protocol != "https:" {
        return Err(());
    }
    if !url.username.is_empty() || !url.password.is_empty() {
        return Err(());
    }
    Ok(url)
}

/// loginURL: https, sem porta e no host de um provedor de login.
pub fn login_url(value: &Value) -> bool {
    let Some(s) = value.as_str() else { return false };
    let Ok(url) = web_url(s) else { return false };
    url.protocol == "https:" && url.port.is_empty() && PROVEDORES_DE_LOGIN.contains(&url.hostname.as_str())
}

/// accountURL: endereço do jogo ou de login.
pub fn account_url(value: &Value) -> bool {
    game_url(value) || login_url(value)
}

/// O endereço do jogo para abrir uma conta: sem consulta nem fragmento. O que não é endereço do jogo cai no oficial.
/// É o que impede `?hunt=...` ou `#...` de chegarem à página ao reabrir uma conta.
pub fn game_url_clean(value: &Value) -> Value {
    let oficial = Value::String("https://pokeidle.io".into());
    if !game_url(value) {
        return oficial;
    }
    let Some(s) = value.as_str() else { return oficial };
    let corte = s.find(['?', '#']).unwrap_or(s.len());
    Value::String(s[..corte].to_string())
}

/// gameStart: com sites estritos, url fora do jogo vira a origem padrão; sem estrito, volta como veio.
pub fn game_start(config: &Value) -> Value {
    // estritoSites entra como verdade do JS: 1, "s" e objetos contam; 0, "" e null não.
    let estrito = crate::jsval::field(config, "estritoSites")
        .map(crate::activity::js_truthy)
        .unwrap_or(false);
    let url = crate::jsval::field(config, "url").cloned().unwrap_or(Value::Null);
    if estrito && !game_url(&url) {
        Value::String("https://pokeidle.io".into())
    } else {
        url
    }
}

/// isTwitchURL: host twitch.tv ou subdomínio dele; nunca falha.
pub fn is_twitch_url(value: &Value) -> bool {
    let Some(s) = value.as_str() else { return false };
    match web_url(s) {
        Ok(url) => url.hostname == "twitch.tv" || url.hostname.ends_with(".twitch.tv"),
        Err(()) => false,
    }
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::jsurl::testes::{variantes, CASOS_R2, OUTRAS_FAIXAS};

    fn v(s: &str) -> Value {
        Value::String(s.into())
    }

    // Regressão da r2 nas decisões de domínio: jogo, conta, login, Twitch e página inicial.
    #[test]
    fn endereco_do_jogo_limpo_tira_consulta_e_fragmento() {
        for (entrada, esperado) in [
            ("https://pokeidle.io/", "https://pokeidle.io/"),
            ("https://pokeidle.io/?hunt=1", "https://pokeidle.io/"),
            ("https://pokeidle.io/#hunt=1", "https://pokeidle.io/"),
            ("https://beta.pokeidle.io/x?a=1&hunt=2#frag", "https://beta.pokeidle.io/x"),
            ("https://pokeidle.io?a=1", "https://pokeidle.io"),
        ] {
            assert_eq!(game_url_clean(&v(entrada)), v(esperado), "{entrada}");
        }
        for ruim in ["https://google.com/?x=1", "http://pokeidle.io/?x=1", "https://pokeidle.io.evil.com/?x=1", "javascript:alert(1)", ""] {
            assert_eq!(game_url_clean(&v(ruim)), v("https://pokeidle.io"), "{ruim}");
        }
        assert_eq!(game_url_clean(&Value::Null), v("https://pokeidle.io"));
    }

    #[test]
    fn idna_divergente_fica_fora_de_todas_as_listas() {
        assert!(game_url(&v("https://ok.pokeidle.io/")));
        assert!(is_twitch_url(&v("https://ok.twitch.tv/")));
        for cp in CASOS_R2.iter().chain(OUTRAS_FAIXAS.iter()) {
            for u in variantes(*cp, "pokeidle.io") {
                assert!(!game_url(&v(&u)), "{u}");
                assert!(!account_url(&v(&u)), "{u}");
                let config = serde_json::json!({ "estritoSites": true, "url": u });
                assert_eq!(game_start(&config), v("https://pokeidle.io"), "{u}");
            }
            for u in variantes(*cp, "twitch.tv") {
                assert!(!is_twitch_url(&v(&u)), "{u}");
                assert!(web_url(&u).is_err(), "{u}");
            }
            for u in variantes(*cp, "id.twitch.tv") {
                assert!(!login_url(&v(&u)), "{u}");
            }
        }
    }

    #[test]
    fn host_internacionalizado_fica_fora() {
        for u in ["https://bücher.pokeidle.io/", "https://xn--bcher-kva.pokeidle.io/", "https://%C3%BC.twitch.tv/"] {
            assert!(!game_url(&v(u)) && !account_url(&v(u)) && !is_twitch_url(&v(u)), "{u}");
        }
    }
}
