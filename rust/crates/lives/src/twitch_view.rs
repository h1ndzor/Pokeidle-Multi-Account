//! Porta de `src/twitch-view.js`: controles e sinais da vigia. O fuso entra em minutos a leste de
//! UTC (Brasília: -180), no lugar do fuso do sistema usado por `toLocaleTimeString`.
use monitor::js::{numero_finito, prop, verdadeiro_opt};
use registro::tempo::civil;
use serde_json::{json, Value};
use util::format::full;

/// `messageOf(state.error ?? '')`.
pub fn message_of(erro: Option<&Value>) -> &'static str {
    match erro {
        None | Some(Value::Null) => "",
        Some(e) => match e.as_str() {
            Some("") => "",
            Some("nao-conectado") => "Entre na Twitch para assistir.",
            Some("canal-invalido") => "Use de 3 a 25 letras, números ou _ no canal.",
            Some("risco-nao-aceito") => "Aceite o risco e ligue a Twitch para assistir.",
            Some("leitura-falhou") => "Não foi possível ler os sinais da live.",
            _ => "Erro desconhecido na Twitch.",
        },
    }
}

/// `configFrom`: a mesma regra de `normalizeConfig` em `twitch-farm`.
pub fn config_from(estado: &Value) -> Value {
    let c = crate::twitch_farm::normalize_config(estado);
    json!({ "acceptedRisk": c.accepted_risk, "enabled": c.enabled, "autoClaim": c.auto_claim, "channel": c.channel })
}

fn hora(v: Option<&Value>, fuso_min: i32) -> String {
    let Some(ms) = v.and_then(numero_finito) else { return "—".into() };
    civil(ms, fuso_min).map_or("Invalid Date".into(), |c| format!("{:02}:{:02}:{:02}", c.hora, c.minuto, c.segundo))
}

/// `viewOf`. `null` lança no JS (só `undefined` ganha o padrão) e aqui vira estado vazio.
pub fn view_of(estado: &Value, fuso_min: i32) -> Value {
    let campo = |k: &str| prop(estado, k);
    let sim = |k: &str| campo(k).and_then(Value::as_bool) == Some(true);
    let texto = |k: &str| if sim(k) { "Sim" } else { "Não" };
    let mut saida = config_from(estado);
    let ligada = saida["enabled"] == true;
    let tem_canal = saida["channel"] != "";
    let assistindo = verdadeiro_opt(campo("watching"));
    let pontos = campo("points").filter(|p| numero_finito(p).is_some()).map_or("—".into(), full);
    let extras = json!({
        "canLogin": ligada, "canLogout": sim("connected"),
        "canWatch": sim("watching") || (ligada && verdadeiro_opt(campo("connected")) && tem_canal),
        "watchAction": if assistindo { "stop" } else { "start" },
        "watchLabel": if assistindo { "Parar" } else { "Assistir" },
        "status": [
            texto("connected"), texto("watching"), texto("playing"), &pontos, texto("claimable"),
            &hora(campo("lastReadAt"), fuso_min), &full(campo("claims").unwrap_or(&Value::Null)),
            &hora(campo("lastClaimAt"), fuso_min),
        ],
        "error": message_of(campo("error")),
    });
    if let (Value::Object(s), Value::Object(e)) = (&mut saida, extras) {
        s.extend(e);
    }
    saida
}
