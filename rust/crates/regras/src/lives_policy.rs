//! Porta de src/lives-policy.js: preferências e escolhas das janelas de lives.
//! As janelas ativas são os canais, nunca URLs da interface. O parâmetro valor dos comandos
//! usa Option para separar undefined (ausente) de null.
use crate::jsval;
use serde_json::{json, Value};

const REWARD_FLAGS: &[&str] = &["autoBau", "mostrarPontos", "dailyKick"];

/// normalizeConfig: só o que interessa, com padrões quando o valor não serve.
pub fn normalize_config(value: &Value) -> Value {
    let boleano = |k: &str| -> bool {
        jsval::field(value, k).and_then(|v| v.as_bool()).unwrap_or(false)
    };
    let limite = |k: &str, teto: i64| -> i64 {
        jsval::field(value, k)
            .filter(|n| jsval::is_integer(n) && jsval::as_f64(n).is_some_and(|f| f >= 0.0 && f <= teto as f64))
            .and_then(|n| jsval::as_f64(n))
            .map(|f| f as i64)
            .unwrap_or(1)
    };
    let max_twitch = limite("maxTwitch", 2);
    let max_kick = limite("maxKick", 4);
    let accepted_risk = boleano("acceptedRisk");
    let enabled = accepted_risk && boleano("enabled");
    let mut mapa = serde_json::Map::new();
    mapa.insert("acceptedRisk".into(), Value::Bool(accepted_risk));
    mapa.insert("enabled".into(), Value::Bool(enabled));
    for k in REWARD_FLAGS {
        mapa.insert((*k).into(), Value::Bool(enabled && boleano(k)));
    }
    mapa.insert("maxTwitch".into(), Value::from(max_twitch));
    mapa.insert("maxKick".into(), Value::from(max_kick));
    for k in ["quality160", "saveData", "hideChat", "memoryGuard"] {
        mapa.insert(k.into(), Value::Bool(boleano(k)));
    }
    Value::Object(mapa)
}

/// channel: nome validado por plataforma; vazio quando não serve.
pub fn channel(platform: &str, name: &Value) -> String {
    if platform == "twitch" {
        return crate::twitch_farm_rules::valid_channel(name);
    }
    if platform != "kick" {
        return String::new();
    }
    let Some(s) = name.as_str() else { return String::new() };
    if s.is_empty() || !s.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
        return String::new();
    }
    let slug = s.to_ascii_lowercase();
    if crate::kick_rules::valid_priority(&json!([slug])) {
        slug
    } else {
        String::new()
    }
}

/// validCommand dos comandos "lives-app-*".
pub fn valid_command(command: &str, value: Option<&Value>) -> bool {
    match command {
        "lives-app-config" => {
            let Some(v) = value else { return false };
            let boleano = |k: &str| -> bool {
                jsval::field(v, k).map(|x| x.is_boolean()).unwrap_or(false)
            };
            if !["acceptedRisk", "enabled", "quality160"].iter().all(|k| boleano(k)) {
                return false;
            }
            let enabled = jsval::field(v, "enabled").and_then(|x| x.as_bool()).unwrap_or(false);
            let accepted = jsval::field(v, "acceptedRisk").and_then(|x| x.as_bool()).unwrap_or(false);
            if enabled && !accepted {
                return false;
            }
            let Some(mapa) = v.as_object() else { return false };
            if mapa.len() == 4 {
                let max = jsval::field(v, "max").and_then(|m| jsval::as_f64(m));
                return max == Some(1.0) || max == Some(2.0);
            }
            let flags_ok = REWARD_FLAGS.iter().all(|k| boleano(k));
            if !(mapa.len() == 8 || (mapa.len() == 11 && flags_ok)) {
                return false;
            }
            let bools_ok = ["saveData", "hideChat", "memoryGuard"].iter().all(|k| boleano(k));
            let limite = |k: &str, teto: i64| -> bool {
                jsval::field(v, k)
                    .map(|n| jsval::is_integer(n) && jsval::as_f64(n).is_some_and(|f| f >= 0.0 && f <= teto as f64))
                    .unwrap_or(false)
            };
            bools_ok && limite("maxTwitch", 2) && limite("maxKick", 4)
        }
        "lives-app-logout" | "lives-app-open" => value.is_none(),
        "lives-app-swap" => matches!(value.and_then(|v| v.as_str()), Some("auto") | Some("notify")),
        "lives-app-favorite" => {
            let Some(v) = value else { return false };
            let Some(mapa) = v.as_object() else { return false };
            if mapa.len() != 3 { return false; }
            let Some(favorito) = mapa.get("favorite") else { return false };
            if !favorito.is_boolean() { return false; }
            let plataforma = mapa.get("platform").and_then(|p| p.as_str()).unwrap_or("");
            let canal = channel(plataforma, mapa.get("channel").unwrap_or(&Value::Null));
            !canal.is_empty()
        }
        "lives-app-login" => {
            matches!(value.and_then(|v| v.as_str()), Some("twitch") | Some("kick"))
        }
        "lives-app-close" | "lives-app-reload" => {
            let Some(v) = value else { return false };
            let canal = channel(
                jsval::field(v, "platform").and_then(|p| p.as_str()).unwrap_or(""),
                &jsval::field(v, "channel").cloned().unwrap_or(Value::Null),
            );
            !canal.is_empty() && v.as_object().map(|m| m.len() == 2).unwrap_or(false)
        }
        _ => false,
    }
}

/// officialRows: uma linha por oficial do jogo ao vivo e ativo.
pub fn official_rows(estado: &Value) -> Vec<Value> {
    let mut rows = Vec::new();
    for platform in ["twitch", "kick"] {
        let Some(lista) = jsval::field(estado, platform)
            .and_then(|p| jsval::field(p, "oficiais"))
            .and_then(|l| l.as_array())
        else {
            continue;
        };
        for item in lista {
            let ao_vivo = jsval::field(item, "aoVivo").and_then(|v| v.as_bool()).unwrap_or(false);
            let ativo = jsval::field(item, "ativo").and_then(|v| v.as_bool()).unwrap_or(false);
            if !ao_vivo || !ativo {
                continue;
            }
            let campo = if platform == "twitch" { "login" } else { "slug" };
            let nome = channel(platform, &jsval::field(item, campo).cloned().unwrap_or(Value::Null));
            if nome.is_empty() {
                continue;
            }
            let espectadores = jsval::field(item, "espectadores")
                .filter(|e| jsval::safe_integer(e) && jsval::as_f64(e).is_some_and(|f| f > 0.0))
                .and_then(|e| jsval::as_f64(e))
                .unwrap_or(0.0) as i64;
            rows.push(json!({ "platform": platform, "channel": nome, "viewers": espectadores }));
        }
    }
    rows
}

/// key(live): "plataforma:canal".
pub fn key(live: &Value) -> String {
    format!(
        "{}:{}",
        jsval::field(live, "platform").and_then(|p| p.as_str()).unwrap_or(""),
        jsval::field(live, "channel").and_then(|c| c.as_str()).unwrap_or("")
    )
}

/// capacity: comando legado, uma vaga por plataforma e teto total antigo.
pub struct Capacity {
    twitch: i64,
    kick: i64,
    total: i64,
}

impl Capacity {
    pub fn nova(config: &Value) -> Self {
        let normalizada = normalize_config(config);
        let max_twitch = jsval::as_f64(&normalizada["maxTwitch"]).unwrap_or(0.0) as i64;
        let max_kick = jsval::as_f64(&normalizada["maxKick"]).unwrap_or(0.0) as i64;
        let total = if jsval::field(config, "max").and_then(|m| jsval::as_f64(m)) == Some(1.0) {
            1
        } else {
            max_twitch + max_kick
        };
        Capacity { twitch: max_twitch, kick: max_kick, total }
    }

    pub fn reserve(&mut self, platform: &str) -> bool {
        let slot = match platform {
            "twitch" => &mut self.twitch,
            "kick" => &mut self.kick,
            _ => return false,
        };
        if self.total == 0 || *slot == 0 {
            return false;
        }
        *slot -= 1;
        self.total -= 1;
        true
    }
}

/// select: escolhe as lives para abrir, por audiência descrescente, respeitando vagas.
pub fn select(config: &Value, rows: &Value, active: &Value) -> Vec<Value> {
    if !normalize_config(config)["enabled"].as_bool().unwrap_or(false) {
        return Vec::new();
    }
    let mut reserve = Capacity::nova(config);
    let mut seen: Vec<String> = Vec::new();
    for live in active.as_array().cloned().unwrap_or_default() {
        let platform = jsval::field(&live, "platform").and_then(|p| p.as_str()).unwrap_or("").to_string();
        reserve.reserve(&platform);
        seen.push(key(&live));
    }
    let mut ordenadas: Vec<Value> = rows.as_array().cloned().unwrap_or_default();
    ordenadas.sort_by(|a, b| {
        let av = jsval::as_f64(&a["viewers"]).unwrap_or(0.0);
        let bv = jsval::as_f64(&b["viewers"]).unwrap_or(0.0);
        bv.partial_cmp(&av).unwrap_or(std::cmp::Ordering::Equal)
    });
    let mut chosen = Vec::new();
    for row in ordenadas {
        let platform = jsval::field(&row, "platform").and_then(|p| p.as_str()).unwrap_or("").to_string();
        let nome = channel(&platform, &jsval::field(&row, "channel").cloned().unwrap_or(Value::Null));
        if nome.is_empty() {
            continue;
        }
        let live = json!({ "platform": platform, "channel": nome });
        let chave = key(&live);
        if seen.contains(&chave) || !reserve.reserve(live["platform"].as_str().unwrap_or("")) {
            continue;
        }
        seen.push(chave);
        chosen.push(live);
    }
    chosen
}

/// watchUrl: a URL da janela; canal inválido é erro (o JS lança 'Canal inválido.').
pub fn watch_url(live: &Value) -> Result<String, String> {
    let platform = jsval::field(live, "platform").and_then(|p| p.as_str()).unwrap_or("").to_string();
    let nome = channel(&platform, &jsval::field(live, "channel").cloned().unwrap_or(Value::Null));
    if nome.is_empty() {
        return Err("Canal inválido.".into());
    }
    if platform == "kick" {
        Ok("https://kick.com/".to_string() + &nome)
    } else {
        crate::twitch_farm_rules::watch_url(&Value::String(nome)).map_err(|_| "Canal inválido.".to_string())
    }
}

/// allowedPage: o destino é exatamente a URL de assistir (ou de login da Twitch).
/// Diferença documentada: no JS, target.channel com canal inválido LANÇA; aqui devolve Err
/// com a mesma mensagem.
pub fn allowed_page(target: &Value, url: &Value) -> Result<bool, String> {
    let Some(url_s) = url.as_str() else { return Ok(false) };
    let tem_canal = jsval::field(target, "channel").map(js_truthy).unwrap_or(false);
    if tem_canal {
        return watch_url(target).map(|esperada| url_s == esperada);
    }
    let platform = jsval::field(target, "platform").and_then(|p| p.as_str()).unwrap_or("");
    if platform == "twitch" {
        return Ok(crate::twitch_farm_rules::is_allowed_url(url, "login"));
    }
    if platform != "kick" {
        return Ok(false);
    }
    Ok(regex_kick_pagina(url_s) && !hostil_texto(url_s))
}

/// Verdade do JS para o target.channel (texto vazio e ausente são falsos).
fn js_truthy(v: &Value) -> bool {
    crate::activity::js_truthy(v)
}

/// /^https:\/\/kick\.com(?:[\/?#]|$)/
fn regex_kick_pagina(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("https://kick.com") else { return false };
    rest.is_empty() || rest.starts_with('/') || rest.starts_with('?') || rest.starts_with('#')
}

/// Caracteres hostis: barra invertida, \s do JS, C0 e 0x7f.
fn hostil_texto(s: &str) -> bool {
    s.chars().any(|c| {
        c == '\\' || (c as u32) <= 0x1f || c == '\u{7f}' || jsval::regex_s(c)
    })
}

/// allowedResource: só sub-recursos HTTPS das listas fechadas.
pub fn allowed_resource(platform: &str, url: &Value) -> bool {
    if platform == "twitch" {
        return crate::twitch_farm_rules::is_allowed_url(url, "watch");
    }
    let Some(url_s) = url.as_str() else { return false };
    if platform != "kick" || hostil_texto(url_s) {
        return false;
    }
    let Some(rest) = url_s.strip_prefix("https://") else { return false };
    let host_fim = rest
        .find(|c: char| c == '/' || c == '?' || c == '#')
        .unwrap_or(rest.len());
    let host = &rest[..host_fim];
    let depois = &rest[host_fim..];
    let depois_ok = depois.is_empty()
        || depois.starts_with('/')
        || depois.starts_with('?')
        || depois.starts_with('#');
    if !depois_ok {
        return false;
    }
    for prefixo in ["web.kick.com", "files.kick.com", "assets.kick.com"] {
        if host == prefixo {
            return true;
        }
    }
    if host == "kick.com" {
        return true;
    }
    // (?:[a-z0-9-]+\.)*playback\.live-video\.net — inclui o host exato, sem rótulo extra.
    if host == "playback.live-video.net" {
        return true;
    }
    if let Some(base) = host.strip_suffix(".playback.live-video.net") {
        return base
            .split('.')
            .all(|rotulo| !rotulo.is_empty() && rotulo.bytes().all(|b| {
                b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-'
            }));
    }
    false
}

/// Todos os servidores que alguma janela de live pode procurar, no formato `*.dominio`. É a união exata do que
/// `allowed_resource` aceita na Twitch e na Kick: serve de segunda barreira, na rede do navegador das lives.
pub fn servidores() -> Vec<String> {
    let kick = ["kick.com", "web.kick.com", "files.kick.com", "assets.kick.com", "playback.live-video.net", "*.playback.live-video.net"];
    crate::twitch_farm_rules::servidores().into_iter().chain(kick.map(String::from)).collect()
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn servidores_sao_exatamente_os_da_lista_fechada() {
        let aceita = |u: &str| ["twitch", "kick"].iter().any(|p| allowed_resource(p, &json!(format!("https://{u}/x"))));
        let lista = servidores();
        assert_eq!(lista.len(), 15);
        for s in &lista {
            assert!(aceita(&s.replace('*', "a-1")), "{s}");
        }
        // O domínio puro das CDNs não está na política, e "*." também não o alcança.
        for fora in ["ttvnw.net", "jtvnw.net", "twitchcdn.net", "irc-ws.chat.twitch.tv", "m.twitch.tv", "chat.kick.com", "live-video.net", "google.com"] {
            assert!(!aceita(fora) && !lista.iter().any(|s| s == fora || s.strip_prefix('*').is_some_and(|d| fora.ends_with(d))), "{fora}");
        }
    }
}
