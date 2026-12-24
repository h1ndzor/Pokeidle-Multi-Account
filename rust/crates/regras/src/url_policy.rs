//! gameURL (de src/backup.js), webURL/isTwitchURL (de src/browser-links.js) e as regras de
//! site derivadas deles. O leitor de endereço é src/jsurl.rs; ver as diferenças documentadas lá.
use crate::jsurl::{self, JsUrl};
use serde_json::Value;

const GAME_HOST: &str = "pokeidle.io";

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
    const PROVIDERS: &[&str] = &[
        "accounts.google.com",
        "discord.com",
        "kick.com",
        "www.twitch.tv",
        "twitch.tv",
        "passport.twitch.tv",
        "id.twitch.tv",
    ];
    url.protocol == "https:" && url.port.is_empty() && PROVIDERS.contains(&url.hostname.as_str())
}

/// accountURL: endereço do jogo ou de login.
pub fn account_url(value: &Value) -> bool {
    game_url(value) || login_url(value)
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
