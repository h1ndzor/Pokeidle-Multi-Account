//! Porta de `src/hunt-intervalo.js`: intervalo mínimo entre trocas e tetos por hora/dia.
//!
//! O estado é JSON puro com os carimbos das tentativas ACEITAS. `pode` só
//! consulta; `registrarAceite` grava depois do aceite. Relógio por parâmetro.

use crate::js::{num_val, numero_finito, numero_str_js, utf16_len};
use serde_json::{json, Value};

pub const VERSAO: i64 = 1;
pub const HORA_MS: i64 = 3_600_000;
pub const DIA_MS: i64 = 86_400_000;
pub const MAX_TEMPO: f64 = 253_402_300_799_000.0;
pub const INTERVALO_MIN_S: f64 = 120.0;
pub const INTERVALO_MAX_S: f64 = 86_400.0;
const MAX_ACEITAS: usize = 2000;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Padrao {
    pub intervalo_minimo: f64,
    pub teto_hora: i64,
    pub teto_dia: i64,
}

pub const PADRAO: Padrao = Padrao {
    intervalo_minimo: 600.0,
    teto_hora: 3,
    teto_dia: 12,
};

#[derive(Clone, Copy, Debug)]
struct Config {
    intervalo_minimo: f64,
    teto_hora: i64,
    teto_dia: i64,
}

fn ler_config(config: &Value) -> Config {
    let obj = config.as_object();
    let numero = |chave: &str, padrao: f64, min: f64, max: f64| -> f64 {
        if let Some(mapa) = obj {
            if let Some(v) = mapa.get(chave) {
                if let Some(n) = numero_finito(v) {
                    return n.clamp(min, max);
                }
            }
        }
        padrao
    };
    let inteiro = |chave: &str, padrao: i64, min: i64, max: i64| -> i64 {
        if let Some(mapa) = obj {
            if let Some(v) = mapa.get(chave) {
                if let Some(n) = numero_finito(v) {
                    if n.fract() == 0.0 {
                        return (n as i64).clamp(min, max);
                    }
                }
            }
        }
        padrao
    };
    Config {
        intervalo_minimo: numero(
            "intervaloMinimo",
            PADRAO.intervalo_minimo,
            INTERVALO_MIN_S,
            INTERVALO_MAX_S,
        ),
        teto_hora: inteiro("tetoHora", PADRAO.teto_hora, 0, 1000),
        teto_dia: inteiro("tetoDia", PADRAO.teto_dia, 0, 10000),
    }
}

fn tempo_valido(v: &Value) -> Option<f64> {
    let n = numero_finito(v)?;
    if (0.0..=MAX_TEMPO).contains(&n) {
        Some(n)
    } else {
        None
    }
}

fn base() -> Vec<f64> {
    Vec::new()
}

fn sanear_aceitas(estado: &Value) -> Vec<f64> {
    let Some(lista) = estado.get("aceitas").and_then(|v| v.as_array()) else {
        return base();
    };
    let origem: &[Value] = if lista.len() > MAX_ACEITAS {
        &lista[lista.len() - MAX_ACEITAS..]
    } else {
        lista
    };
    let mut bons: Vec<f64> = origem
        .iter()
        .filter_map(tempo_valido)
        .collect();
    bons.sort_by(|a, b| a.total_cmp(b));
    if bons.len() > MAX_ACEITAS {
        bons = bons[bons.len() - MAX_ACEITAS..].to_vec();
    }
    bons
}

fn estado_para_value(aceitas: &[f64]) -> Value {
    let lista: Vec<Value> = aceitas.iter().map(|v| num_val(*v)).collect();
    json!({ "versao": VERSAO, "aceitas": lista })
}

/// `sanear(estado)`.
pub fn sanear(estado: &Value) -> Value {
    estado_para_value(&sanear_aceitas(estado))
}

/// `criarEstado()`.
pub fn criar_estado() -> Value {
    estado_para_value(&base())
}

/// `serializar(estado)`: compacto, com a ordem de chaves do original.
pub fn serializar(estado: &Value) -> String {
    let aceitas = sanear_aceitas(estado);
    let lista: Vec<String> = aceitas.iter().map(|v| numero_str_js(*v)).collect();
    format!("{{\"versao\":1,\"aceitas\":[{}]}}", lista.join(","))
}

/// `desserializar(dados)`: string JSON (até 200 mil unidades) ou valor direto.
pub fn desserializar(dados: &Value) -> Value {
    if let Value::String(texto) = dados {
        if utf16_len(texto) > 200_000 {
            return criar_estado();
        }
        return match serde_json::from_str::<Value>(texto) {
            Ok(v) => sanear(&v),
            Err(_) => criar_estado(),
        };
    }
    sanear(dados)
}

/// `pode(estado, agora, config)`: consulta pura (nunca grava carimbo).
pub fn pode(estado: &Value, agora: &Value, config: &Value) -> Value {
    let cfg = ler_config(config);
    let aceitas = sanear_aceitas(estado);
    let Some(atual) = tempo_valido(agora) else {
        return json!({ "permitido": false, "motivo": "invalido", "esperaMs": null });
    };
    let ultima = aceitas.last().copied();
    let intervalo_ms = cfg.intervalo_minimo * 1000.0;
    if let Some(u) = ultima {
        if atual - u < intervalo_ms {
            let espera = (intervalo_ms - (atual - u)).max(0.0);
            return json!({ "permitido": false, "motivo": "intervalo", "esperaMs": num_val(espera) });
        }
    }
    if cfg.teto_hora <= 0 {
        return json!({ "permitido": false, "motivo": "tetoHora", "esperaMs": null });
    }
    let na_hora: Vec<f64> = aceitas
        .iter()
        .copied()
        .filter(|t| atual - *t < HORA_MS as f64)
        .collect();
    if na_hora.len() >= cfg.teto_hora as usize {
        let alvo = na_hora[na_hora.len() - cfg.teto_hora as usize];
        let espera = (alvo + HORA_MS as f64 - atual).max(0.0);
        return json!({ "permitido": false, "motivo": "tetoHora", "esperaMs": num_val(espera) });
    }
    if cfg.teto_dia <= 0 {
        return json!({ "permitido": false, "motivo": "tetoDia", "esperaMs": null });
    }
    let no_dia: Vec<f64> = aceitas
        .iter()
        .copied()
        .filter(|t| atual - *t < DIA_MS as f64)
        .collect();
    if no_dia.len() >= cfg.teto_dia as usize {
        let alvo = no_dia[no_dia.len() - cfg.teto_dia as usize];
        let espera = (alvo + DIA_MS as f64 - atual).max(0.0);
        return json!({ "permitido": false, "motivo": "tetoDia", "esperaMs": num_val(espera) });
    }
    json!({ "permitido": true, "motivo": "ok", "esperaMs": 0 })
}

/// `registrarAceite(estado, agora, config)` (o config não é usado, como no original).
pub fn registrar_aceite(estado: &Value, agora: &Value, _config: &Value) -> Value {
    let mut aceitas = sanear_aceitas(estado);
    let Some(atual) = tempo_valido(agora) else {
        return estado_para_value(&aceitas);
    };
    let ultima = aceitas.last().copied();
    let t = match ultima {
        Some(u) if atual < u => u,
        _ => atual,
    };
    aceitas.push(t);
    let mut filtradas: Vec<f64> = aceitas
        .into_iter()
        .filter(|x| t - *x < DIA_MS as f64)
        .collect();
    filtradas.sort_by(|a, b| a.total_cmp(b));
    if filtradas.len() > MAX_ACEITAS {
        filtradas = filtradas[filtradas.len() - MAX_ACEITAS..].to_vec();
    }
    estado_para_value(&filtradas)
}
