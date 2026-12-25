//! Porta de `src/twitch-farm.js`: consentimento, configuração, leitura saneada e estado da vigia.
//!
//! `validChannel`, `watchUrl` e `isAllowedUrl` já estão em `regras` e só são reexportados.
//! Os scripts da página (`READ_SCRIPT`, `CLAIM_SCRIPT`) continuam em JavaScript: ver [`Script`].
use monitor::js::numero_json_opt;
use regras::jsval::{self, field};
pub use regras::twitch_farm_rules::{is_allowed_url, valid_channel, watch_url};
use serde_json::{json, Value};

pub const PARTITION: &str = "persist:pokeidle-twitch";
pub const CONSENT_TEXT: &str = "O farming pode violar os termos da Twitch. O risco para a conta é seu. O app não guarda sua senha e a vigia começa desligada.";

/// Qual script constante de `src/twitch-farm.js` a janela deve executar.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Script {
    /// `READ_SCRIPT`: `{ playing, points, claimable }`.
    Leitura,
    /// `CLAIM_SCRIPT`: `true` se clicou no bônus.
    Resgate,
}

fn verdade(v: &Value, chave: &str) -> bool {
    field(v, chave).and_then(Value::as_bool) == Some(true)
}

/// O comando exige exatamente os quatro campos.
pub fn valid_command_config(value: &Value) -> bool {
    value.as_object().is_some_and(|m| m.len() == 4)
        && ["acceptedRisk", "enabled", "autoClaim"].iter().all(|k| field(value, k).is_some_and(Value::is_boolean))
        && field(value, "channel").is_some_and(|c| c.as_str() == Some("") || !valid_channel(c).is_empty())
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Config {
    pub enabled: bool,
    pub accepted_risk: bool,
    pub auto_claim: bool,
    pub channel: String,
}

pub fn normalize_config(value: &Value) -> Config {
    let accepted_risk = verdade(value, "acceptedRisk");
    let enabled = accepted_risk && verdade(value, "enabled");
    Config {
        enabled,
        accepted_risk,
        auto_claim: enabled && verdade(value, "autoClaim"),
        channel: field(value, "channel").map(valid_channel).unwrap_or_default(),
    }
}

/// `/^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d+))?\s*(mil|mi|k|m)?$/i` e a conta em pontos inteiros.
pub fn parse_points(texto: &Value) -> Option<f64> {
    let texto = texto.as_str().filter(|t| jsval::js_len(t) <= 64)?;
    let texto = jsval::js_trim(texto);
    let contar = |s: &str| s.bytes().take_while(u8::is_ascii_digit).count();
    let mut fim = contar(texto);
    if fim == 0 {
        return None;
    }
    if fim <= 3 {
        while texto[fim..].starts_with('.') && contar(&texto[fim + 1..]) >= 3 {
            fim += 4;
        }
    }
    let inteiro = texto[..fim].replace('.', "");
    let mut resto = &texto[fim..];
    let mut fracao = "";
    if let Some(r) = resto.strip_prefix(',') {
        let n = contar(r);
        if n == 0 {
            return None;
        }
        (fracao, resto) = r.split_at(n);
    }
    let casas = match resto.trim_start_matches(jsval::regex_s).to_ascii_lowercase().as_str() {
        "" => 0,
        "k" | "mil" => 3,
        "m" | "mi" => 6,
        _ => return None,
    };
    let (usada, sobra) = fracao.split_at(casas.min(fracao.len()));
    if sobra.bytes().any(|b| b != b'0') {
        return None;
    }
    let pontos: f64 = format!("{inteiro}{usada:0<casas$}").parse().ok()?;
    monitor::js::f64_seguro(pontos).then_some(pontos)
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Leitura {
    pub playing: bool,
    pub points: Option<f64>,
    pub claimable: bool,
}

pub fn sanitize_reading(value: &Value) -> Leitura {
    Leitura {
        playing: verdade(value, "playing"),
        points: field(value, "points")
            .filter(|p| jsval::is_integer(p))
            .and_then(jsval::as_f64)
            .filter(|p| (0.0..=1e12).contains(p)),
        claimable: verdade(value, "claimable"),
    }
}

/// O que `state()` devolve.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Estado {
    pub config: Config,
    pub connected: bool,
    pub watching: bool,
    pub claims: f64,
    pub last_claim_at: Option<f64>,
    pub leitura: Leitura,
    pub last_read_at: Option<f64>,
    pub error: &'static str,
}

impl Estado {
    fn parado(&mut self) {
        let (config, connected) = (std::mem::take(&mut self.config), self.connected);
        *self = Estado { config, connected, ..Estado::default() };
    }

    pub fn valor(&self) -> Value {
        json!({
            "enabled": self.config.enabled, "acceptedRisk": self.config.accepted_risk,
            "autoClaim": self.config.auto_claim, "channel": self.config.channel,
            "connected": self.connected, "watching": self.watching, "claims": numero_json_opt(Some(self.claims)),
            "lastClaimAt": numero_json_opt(self.last_claim_at), "playing": self.leitura.playing,
            "points": numero_json_opt(self.leitura.points), "claimable": self.leitura.claimable,
            "lastReadAt": numero_json_opt(self.last_read_at), "error": self.error,
        })
    }
}

/// `createTwitchFarm`. Cada método diz com `true` que houve `onChange` (o estado já é o novo).
#[derive(Clone, Debug, Default)]
pub struct TwitchFarm {
    dados: Estado,
}

impl TwitchFarm {
    pub fn novo() -> Self {
        Self::default()
    }

    pub fn state(&self) -> &Estado {
        &self.dados
    }

    pub fn configure(&mut self, value: &Value) -> bool {
        let config = normalize_config(value);
        if !config.enabled || config.channel != self.dados.config.channel {
            self.dados.parado();
        }
        self.dados.config = config;
        true
    }

    pub fn set_connected(&mut self, conectado: bool) -> bool {
        if !conectado {
            self.dados.parado();
        }
        self.dados.connected = conectado;
        true
    }

    pub fn start_watching(&mut self) -> bool {
        let d = &mut self.dados;
        d.error = if !d.config.enabled || !d.config.accepted_risk {
            "risco-nao-aceito"
        } else if d.config.channel.is_empty() {
            "canal-invalido"
        } else if !d.connected {
            "nao-conectado"
        } else {
            ""
        };
        d.watching = d.error.is_empty();
        true
    }

    pub fn stop_watching(&mut self) -> bool {
        self.dados.parado();
        true
    }

    pub fn apply_reading(&mut self, value: &Value, agora: f64) -> bool {
        if self.dados.watching {
            self.dados.leitura = sanitize_reading(value);
            self.dados.last_read_at = Some(agora).filter(|a| a.is_finite());
            self.dados.error = "";
        }
        self.dados.watching
    }

    pub fn claimed(&mut self, agora: f64) -> bool {
        if self.dados.watching {
            self.dados.claims += 1.0;
            self.dados.last_claim_at = Some(agora).filter(|a| a.is_finite());
        }
        self.dados.watching
    }

    pub fn reading_failed(&mut self) -> bool {
        if self.dados.watching {
            self.dados.leitura = Leitura::default();
            self.dados.last_read_at = None;
            self.dados.error = "leitura-falhou";
        }
        self.dados.watching
    }
}
