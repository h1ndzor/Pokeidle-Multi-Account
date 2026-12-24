//! Porta de src/alert-rules.js: regras de alerta (valid) e o amostrador com estado (create).
use crate::jsval;
use serde_json::Value;
use std::collections::HashMap;

const MINUTOS: &[f64] = &[5.0, 10.0, 15.0, 30.0, 60.0];
const TIPOS: &[&str] = &["xpH", "goldH", "missing", "drop"];

/// valid(rules) do JS.
pub fn valid(rules: &Value) -> bool {
    let Some(lista) = rules.as_array() else { return false };
    if lista.len() > 5 {
        return false;
    }
    lista.iter().all(|r| {
        let Some(m) = r.as_object() else { return false };
        if m.len() != 5 {
            return false;
        }
        for k in ["enabled", "type", "account", "limit", "minutes"] {
            if !m.contains_key(k) {
                return false;
            }
        }
        if !m["enabled"].is_boolean() {
            return false;
        }
        if !matches!(m["type"].as_str(), Some(t) if TIPOS.contains(&t)) {
            return false;
        }
        if !jsval::is_integer(&m["account"]) {
            return false;
        }
        let Some(account) = jsval::as_f64(&m["account"]) else { return false };
        if !(-1.0..=3.0).contains(&account) {
            return false;
        }
        if !jsval::safe_integer(&m["limit"]) {
            return false;
        }
        let Some(limit) = jsval::as_f64(&m["limit"]) else { return false };
        if !(1.0..=1000000000.0).contains(&limit) {
            return false;
        }
        jsval::is_integer(&m["minutes"])
            && jsval::as_f64(&m["minutes"]).is_some_and(|f| MINUTOS.contains(&f))
    })
}

#[derive(Debug, Clone)]
struct Slot {
    id: f64,
    slot: f64,
    start: Option<f64>,
    last: f64,
    fired: f64,
    active: bool,
}

impl Slot {
    fn novo(id: f64, slot: f64) -> Self {
        Slot { id, slot, start: None, last: f64::NEG_INFINITY, fired: f64::NEG_INFINITY, active: false }
    }
}

/// create() do JS: estado dos intervalos por (regra, conta).
#[derive(Default)]
pub struct Alertas {
    slots: HashMap<i64, Slot>,
}

pub struct Aviso {
    pub tipo: &'static str,
    pub texto: String,
}

impl Alertas {
    /// interrupt(id, slot): zera os intervalos dos slots que casarem (parâmetros opcionais).
    pub fn interrupt(&mut self, id: Option<f64>, slot: Option<f64>) {
        for s in self.slots.values_mut() {
            let casa_id = id.map(|i| s.id == i).unwrap_or(true);
            let casa_slot = slot.map(|sl| s.slot == sl).unwrap_or(true);
            if casa_id && casa_slot {
                s.start = None;
                s.active = false;
            }
        }
    }

    /// sample(rules, id, data, now) do JS; devolve os avisos que dispararam.
    pub fn sample(&mut self, rules: &Value, id: &Value, data: &Value, now: f64) -> Vec<Aviso> {
        let mut out = Vec::new();
        if !valid(rules)
            || !jsval::is_integer(id)
            || jsval::as_f64(id).is_none_or(|f| f < 0.0 || f > 3.0)
            || !now.is_finite()
            || now < 0.0
        {
            return out;
        }
        let idf = jsval::as_f64(id).unwrap();
        for (i, r) in rules.as_array().unwrap().iter().enumerate() {
            let m = r.as_object().unwrap();
            let enabled = m["enabled"].as_bool().unwrap();
            let tipo = m["type"].as_str().unwrap();
            let account = jsval::as_f64(&m["account"]).unwrap();
            let limit = jsval::as_f64(&m["limit"]).unwrap();
            let minutes = jsval::as_f64(&m["minutes"]).unwrap();
            if !enabled || (account != -1.0 && account != idf) {
                continue;
            }
            let drop_ativo = jsval::field(data, "drop").and_then(|d| d.as_bool()).unwrap_or(false);
            if (tipo == "drop") != drop_ativo {
                continue;
            }
            let key = (i as f64) * 4.0 + idf;
            let s = self.slots.entry(key as i64).or_insert_with(|| Slot::novo(idf, i as f64));
            if now < s.last {
                continue;
            }
            if now - s.last > 90000.0 {
                s.start = None;
            }
            s.last = now;
            let rate = jsval::field(data, tipo).cloned();
            let low = rate.as_ref().is_some_and(|x| {
                jsval::safe_integer(x) && jsval::as_f64(x).is_some_and(|f| f >= 0.0 && f < limit)
            });
            let condicao = if tipo == "drop" {
                true
            } else if tipo == "missing" {
                jsval::field(data, "missing").and_then(|d| d.as_bool()).unwrap_or(false)
            } else {
                low
            };
            if !condicao {
                s.start = None;
                // Leituras ausentes não demonstram recuperação; margem de 5% para rearmar.
                let recupera = tipo == "missing"
                    || rate.as_ref().is_some_and(|x| {
                        jsval::safe_integer(x)
                            && jsval::as_f64(x).is_some_and(|f| f >= (limit * 1.05).ceil())
                    });
                if recupera {
                    s.active = false;
                }
                continue;
            }
            if s.start.is_none() {
                s.start = Some(now);
            }
            let inicio = s.start.unwrap();
            if tipo != "drop" && (s.active || now - inicio < minutes * 60000.0) {
                continue;
            }
            s.active = true;
            if now - s.fired < 1800000.0 {
                continue;
            }
            s.fired = now;
            let corpo = if tipo == "drop" {
                "Drop raro apareceu.".to_string()
            } else if tipo == "missing" {
                format!("Sem leitura do jogo por {} min.", inteiro_texto(minutes))
            } else {
                let nome = if tipo == "xpH" { "XP/h" } else { "Gold/h" };
                let atual = rate
                    .as_ref()
                    .map(|x| numero_texto(jsval::as_f64(x).unwrap()))
                    .unwrap_or_else(|| "undefined".into());
                format!(
                    "{} abaixo de {} por {} min (atual: {}).",
                    nome,
                    inteiro_texto(limit),
                    inteiro_texto(minutes),
                    atual
                )
            };
            out.push(Aviso {
                tipo: if tipo == "drop" { "drop" } else { "quedas" },
                texto: format!("Conta {}: {}", inteiro_texto(idf + 1.0), corpo),
            });
        }
        out
    }
}

/// Texto de número inteiro do JS (String(n) para inteiros).
fn inteiro_texto(f: f64) -> String {
    if f == f.trunc() && f.abs() < 1e21 {
        format!("{}", f as i64)
    } else {
        format!("{f}")
    }
}

/// String de um número qualquer do JS (usado no "atual: rate" quando não inteiro).
fn numero_texto(f: f64) -> String {
    if f == f.trunc() && f.abs() < 1e21 {
        format!("{}", f as i64)
    } else {
        let s = format!("{f}");
        s
    }
}

/// Versão sem estado, para casos onde só o valid é usado.
pub fn minutos_validos() -> &'static [f64] {
    MINUTOS
}
