//! Porta de `src/hunt-decisao.js`: decisão pura de hunt.
//!
//! Recebe `{ config, evento, ranking, agora, ultimaTroca, atual, estado }` e
//! devolve `{ acao, destino, motivo }`. Sem efeitos colaterais e sem relógio
//! interno; as regras e a ordem das recusas são as do original.

use crate::js::{js_trim, numero_finito, numero_str_js, verdadeiro};
use crate::ranking::{melhor_outland, melhor_por, normalizar_ranking};
use serde_json::{json, Map, Value};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Padroes {
    pub plano: &'static str,
    pub modo: &'static str,
    pub limiar_xp_evento: f64,
    pub restante_minimo_evento: f64,
    pub carencia_minima: f64,
}

pub const PADROES: Padroes = Padroes {
    plano: "farm",
    modo: "sugerir",
    limiar_xp_evento: 200.0,
    restante_minimo_evento: 900.0,
    carencia_minima: 600.0,
};

pub const CARENCIA_MIN: f64 = 120.0;
pub const CARENCIA_MAX: f64 = 86_400.0;
pub const MAX_BONUS: f64 = 10_000.0;
pub const MAX_RESTA: f64 = 7.0 * 86_400.0;
pub const VETOS: [&str; 8] = [
    "torre",
    "arena",
    "misticoSafari",
    "casa",
    "bloqueado",
    "foraDeAgenda",
    "ampliada",
    "ocupada",
];

#[derive(Clone, Copy, Debug)]
struct Config {
    plano: &'static str,
    modo: &'static str,
    limiar_xp_evento: f64,
    restante_minimo_evento: f64,
    carencia_minima: f64,
}

fn esperar(motivo: &str) -> Value {
    json!({ "acao": "esperar", "destino": null, "motivo": motivo })
}

fn ler_config(config: Option<&Value>) -> Option<Config> {
    let obj: Option<&Map<String, Value>> = match config {
        None | Some(Value::Null) => None,
        Some(Value::Object(m)) => Some(m),
        Some(_) => return None,
    };
    let plano = match obj.and_then(|m| m.get("plano")) {
        None | Some(Value::Null) => PADROES.plano,
        Some(Value::String(s)) if s == "farm" || s == "xp" => {
            if s == "xp" {
                "xp"
            } else {
                "farm"
            }
        }
        Some(_) => return None,
    };
    let modo = match obj.and_then(|m| m.get("modo")) {
        Some(Value::String(s)) if s == "trocar" => "trocar",
        _ => PADROES.modo,
    };
    let numero = |chave: &str, padrao: f64, min: f64, max: f64| -> f64 {
        match obj.and_then(|m| m.get(chave)).and_then(numero_finito) {
            Some(v) => v.clamp(min, max),
            None => padrao,
        }
    };
    Some(Config {
        plano,
        modo,
        limiar_xp_evento: numero(
            "limiarXpEvento",
            PADROES.limiar_xp_evento,
            0.0,
            MAX_BONUS,
        ),
        restante_minimo_evento: numero(
            "restanteMinimoEvento",
            PADROES.restante_minimo_evento,
            0.0,
            MAX_RESTA,
        ),
        carencia_minima: numero(
            "carenciaMinima",
            PADROES.carencia_minima,
            CARENCIA_MIN,
            CARENCIA_MAX,
        ),
    })
}

fn evento_valido(evento: Option<&Value>) -> bool {
    let Some(Value::Object(m)) = evento else {
        return false;
    };
    if !matches!(m.get("ativo"), Some(Value::Bool(_))) {
        return false;
    }
    for chave in ["bonusXp", "bonusFarm", "bonusShiny"] {
        let Some(v) = m.get(chave).and_then(numero_finito) else {
            return false;
        };
        if !(0.0..=MAX_BONUS).contains(&v) {
            return false;
        }
    }
    match m.get("restaSegundos") {
        Some(Value::Null) => true,
        Some(v) => match numero_finito(v) {
            Some(r) => (0.0..=MAX_RESTA).contains(&r),
            None => false,
        },
        None => false,
    }
}

fn slug_decisao(s: &str) -> bool {
    let b = s.as_bytes();
    (1..=40).contains(&b.len())
        && b.iter()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == b'-')
}

/// `decidir(entrada)` do original.
pub fn decidir(entrada: &Value) -> Value {
    let Some(obj) = entrada.as_object() else {
        return esperar("Entrada inválida");
    };

    let config = match ler_config(obj.get("config")) {
        Some(c) => c,
        None => return esperar("Configuração inválida"),
    };

    let Some(estado) = obj.get("estado").and_then(|v| v.as_object()) else {
        return esperar("Estado desconhecido");
    };
    for veto in VETOS {
        if estado.get(veto).map(verdadeiro).unwrap_or(false) {
            return esperar(&format!("Vetado: {veto}"));
        }
    }

    let Some(agora) = obj.get("agora").and_then(numero_finito) else {
        return esperar("Agora inválido");
    };
    if agora < 0.0 {
        return esperar("Agora inválido");
    }

    let mut ultima: Option<f64> = None;
    if let Some(v) = obj.get("ultimaTroca") {
        if !v.is_null() {
            let Some(n) = numero_finito(v) else {
                return esperar("Última troca inválida");
            };
            if n < 0.0 {
                return esperar("Última troca inválida");
            }
            ultima = Some(n);
        }
    }

    if !evento_valido(obj.get("evento")) {
        return esperar("Evento inválido");
    }
    let evento = obj.get("evento").and_then(|v| v.as_object()).unwrap();
    let ativo = matches!(evento.get("ativo"), Some(Value::Bool(true)));
    let bonus_xp = evento.get("bonusXp").and_then(numero_finito).unwrap_or(0.0);
    let resta = match evento.get("restaSegundos") {
        Some(Value::Null) | None => None,
        Some(v) => numero_finito(v),
    };

    let ranking = obj.get("ranking").unwrap_or(&Value::Null);
    let linhas = normalizar_ranking(ranking, None);
    if linhas.is_empty() {
        return esperar("Sem ranking da /hunt");
    }

    let mut atual_normal: Option<String> = None;
    if let Some(v) = obj.get("atual") {
        if !v.is_null() && !(v.is_string() && v.as_str() == Some("")) {
            let Some(texto) = v.as_str() else {
                return esperar("Hunt atual desconhecida");
            };
            let normal = js_trim(texto).to_lowercase();
            if !slug_decisao(&normal) {
                return esperar("Hunt atual desconhecida");
            }
            atual_normal = Some(normal);
        }
    }

    let evento_xp = ativo
        && bonus_xp >= config.limiar_xp_evento
        && resta
            .map(|r| r >= config.restante_minimo_evento)
            .unwrap_or(false);
    let objetivo = if config.plano == "xp" || evento_xp {
        "xp"
    } else {
        "farm"
    };

    let linhas_val = Value::Array(linhas);
    let linha = if objetivo == "xp" {
        melhor_por(&linhas_val, &Value::String("xp".to_string()), None)
    } else {
        melhor_outland(&linhas_val, None)
    };
    if linha.is_null() {
        return esperar(if objetivo == "xp" {
            "Sem hunt liberada para XP"
        } else {
            "Sem Outland liberada no ranking"
        });
    }
    let destino = linha
        .get("slug")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    if atual_normal.as_deref() == Some(destino.as_str()) {
        return esperar("Já está na hunt de destino");
    }

    let motivo = if objetivo == "xp" {
        if evento_xp {
            let minutos = (resta.unwrap_or(0.0) / 60.0).floor() as i64;
            format!(
                "Evento de XP +{}% com {} min restantes: melhor XP/h",
                numero_str_js(bonus_xp),
                minutos
            )
        } else {
            "Plano XP: melhor XP/h".to_string()
        }
    } else if ativo && bonus_xp >= config.limiar_xp_evento {
        let resto = if resta.is_none() {
            "Evento de XP sem tempo legível: mantendo o farm"
        } else {
            "Evento de XP perto do fim: mantendo o farm"
        };
        format!("Farm: {resto}")
    } else {
        "Farm: Outland liberada mais alta, área com mais abates/h".to_string()
    };

    if config.modo == "trocar" {
        if let Some(u) = ultima {
            if agora < u {
                return esperar("Relógio atrasado: carência entre trocas");
            }
            if agora - u < config.carencia_minima * 1000.0 {
                return esperar("Carência entre trocas");
            }
        }
    }

    json!({
        "acao": if config.modo == "trocar" { "trocar" } else { "sugerir" },
        "destino": destino,
        "motivo": motivo,
    })
}
