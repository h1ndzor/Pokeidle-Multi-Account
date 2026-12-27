//! Pedacos de src/twitch-farm.js que as regras deste lote usam: validChannel, watchUrl e
//! isAllowedUrl. O resto do módulo (vigia, leitura da página) não é desta porta.
use serde_json::Value;

const LOGIN: &[&str] = &[
    "www.twitch.tv",
    "twitch.tv",
    "passport.twitch.tv",
    "id.twitch.tv",
];
const CDNS: &[&str] = &["ttvnw.net", "jtvnw.net", "twitchcdn.net"];

/// validChannel: 3 a 25 caracteres [a-zA-Z0-9_]; devolve em minúsculas ou vazio.
pub fn valid_channel(name: &Value) -> String {
    let Some(s) = name.as_str() else { return String::new() };
    let ok = s.len() >= 3
        && s.len() <= 25
        && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '_');
    if ok {
        s.to_ascii_lowercase()
    } else {
        String::new()
    }
}

/// Caracteres hostis da regex [\\\s\x00-\x1f\x7f]: barra invertida, \s do JS, C0 e 0x7f.
fn hostil(c: char) -> bool {
    c == '\\' || (c as u32) <= 0x1f || c == '\u{7f}' || crate::jsval::regex_s(c)
}

/// isAllowedUrl: destinos fechados da sessão Twitch. purpose "login" ou "watch".
pub fn is_allowed_url(value: &Value, purpose: &str) -> bool {
    if purpose != "login" && purpose != "watch" {
        return false;
    }
    let Some(s) = value.as_str() else { return false };
    // Antes da normalização: sem barra invertida, espaço, controles ou escapes.
    if s.chars().any(hostil) {
        return false;
    }
    // ^https:\/\/[a-z0-9.-]+(?::443)?(?:[/?#]|$)/i
    let low = s.to_ascii_lowercase();
    let Some(rest) = low.strip_prefix("https://") else { return false };
    let host_len = rest
        .find(|c: char| c == '/' || c == '?' || c == '#' || c == ':')
        .unwrap_or(rest.len());
    let host_i = &rest[..host_len];
    if host_i.is_empty() || !host_i.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '.' || c == '-') {
        return false;
    }
    let depois = &rest[host_len..];
    let depois_ok = if let Some(p) = depois.strip_prefix(":443") {
        p.starts_with('/') || p.starts_with('?') || p.starts_with('#') || p.is_empty()
    } else {
        depois.starts_with('/') || depois.starts_with('?') || depois.starts_with('#') || depois.is_empty()
    };
    if !depois_ok {
        return false;
    }
    // Host pelo leitor de endereço (mesmo do Chromium; diferenças documentadas em jsurl.rs).
    let Ok(url) = crate::jsurl::parse(s) else { return false };
    let host = url.hostname;
    if LOGIN.contains(&host.as_str()) {
        return true;
    }
    if purpose != "watch" || host.len() > 253 {
        return false;
    }
    if host == "player.twitch.tv" || host == "gql.twitch.tv" {
        return true;
    }
    let rotulos_ok = host.split('.').all(|label| {
        !label.starts_with("xn--")
            && (1..=63).contains(&label.len())
            && {
                let b = label.as_bytes();
                // ^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$
                let ok_primeiro = b.first().is_some_and(|c| c.is_ascii_lowercase() || c.is_ascii_digit());
                let ok_ultimo = b.last().is_some_and(|c| c.is_ascii_lowercase() || c.is_ascii_digit());
                let ok_meio = b.len() >= 2
                    && b[1..b.len() - 1]
                        .iter()
                        .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == b'-');
                (b.len() == 1 && ok_primeiro) || (b.len() >= 2 && ok_primeiro && ok_ultimo && ok_meio)
            }
    });
    rotulos_ok && CDNS.iter().any(|d| host.ends_with(&format!(".{d}")))
}

/// Os servidores que `is_allowed_url` aceita com "watch", no formato `*.dominio`. Saem das mesmas listas.
pub fn servidores() -> Vec<String> {
    let exatos = LOGIN.iter().chain(&["player.twitch.tv", "gql.twitch.tv"]).map(|s| s.to_string());
    exatos.chain(CDNS.iter().map(|d| format!("*.{d}"))).collect()
}

/// watchUrl: "https://www.twitch.tv/" + canal válido; canal inválido é erro.
pub fn watch_url(channel: &Value) -> Result<String, String> {
    let name = valid_channel(channel);
    if name.is_empty() {
        return Err("canal-invalido".into());
    }
    Ok("https://www.twitch.tv/".to_string() + &name)
}
