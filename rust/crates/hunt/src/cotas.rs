//! Porta de `src/hunt-cotas.js`: contadores diários de minutos por objetivo.
//!
//! O "dia" vira numa hora configurável (padrão 18:00 de Brasília, UTC-3, sem
//! horário de verão). O relógio entra por parâmetro; o estado é JSON puro.

use crate::js::{
    chave_iso, civil_from_days, days_from_civil, num_val, numero_finito, numero_str_js,
    string_json, utf16_len,
};
use serde_json::{json, Map, Value};

pub const OBJETIVOS: [&str; 4] = ["farm", "ouro", "shiny", "xp"];
pub const DIA_MS: i64 = 86_400_000;
pub const LACUNA_MAX_MS: i64 = 300_000;
pub const VERSAO: i64 = 1;
pub const MAX_TEMPO: f64 = 253_402_300_799_000.0;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Padrao {
    pub virada_hora: i64,
    pub virada_minuto: i64,
    pub fuso_minutos: i64,
}

pub const PADRAO: Padrao = Padrao {
    virada_hora: 18,
    virada_minuto: 0,
    fuso_minutos: -180,
};

#[derive(Clone, Copy, Debug)]
struct Config {
    virada_hora: i64,
    virada_minuto: i64,
    fuso_minutos: i64,
}

#[derive(Clone, Debug, PartialEq)]
struct Acumulado {
    farm: f64,
    ouro: f64,
    shiny: f64,
    xp: f64,
}

impl Acumulado {
    fn zeros() -> Self {
        Acumulado {
            farm: 0.0,
            ouro: 0.0,
            shiny: 0.0,
            xp: 0.0,
        }
    }
    fn get(&self, i: usize) -> f64 {
        match i {
            0 => self.farm,
            1 => self.ouro,
            2 => self.shiny,
            _ => self.xp,
        }
    }
    fn set(&mut self, i: usize, v: f64) {
        match i {
            0 => self.farm = v,
            1 => self.ouro = v,
            2 => self.shiny = v,
            _ => self.xp = v,
        }
    }
    fn total(&self) -> f64 {
        self.farm + self.ouro + self.shiny + self.xp
    }
}

#[derive(Clone, Debug, PartialEq)]
struct Estado {
    dia: Option<String>,
    acumulado: Acumulado,
    ultima_amostra: Option<f64>,
    ultimo_objetivo: Option<String>,
}

fn base() -> Estado {
    Estado {
        dia: None,
        acumulado: Acumulado::zeros(),
        ultima_amostra: None,
        ultimo_objetivo: None,
    }
}

fn ler_config(config: &Value) -> Config {
    let obj = config.as_object();
    let inteiro = |chave: &str, padrao: i64, min: i64, max: i64| -> i64 {
        if let Some(mapa) = obj {
            if let Some(v) = mapa.get(chave) {
                if let Some(n) = numero_finito(v) {
                    if n.fract() == 0.0 {
                        let i = n as i64;
                        return i.clamp(min, max);
                    }
                }
            }
        }
        padrao
    };
    Config {
        virada_hora: inteiro("viradaHora", PADRAO.virada_hora, 0, 23),
        virada_minuto: inteiro("viradaMinuto", PADRAO.virada_minuto, 0, 59),
        fuso_minutos: inteiro("fusoMinutos", PADRAO.fuso_minutos, -720, 840),
    }
}

fn dia_valido(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 10
        && b[4] == b'-'
        && b[7] == b'-'
        && b[..4].iter().all(|c| c.is_ascii_digit())
        && b[5..7].iter().all(|c| c.is_ascii_digit())
        && b[8..].iter().all(|c| c.is_ascii_digit())
}

fn tempo_valido(v: &Value) -> Option<f64> {
    let n = numero_finito(v)?;
    if n >= 0.0 && n <= MAX_TEMPO {
        Some(n)
    } else {
        None
    }
}

fn sanear_estado(estado: &Value) -> Estado {
    let Some(mapa) = estado.as_object() else {
        return base();
    };
    let mut saida = base();

    if let Some(dia) = mapa.get("dia").and_then(|v| v.as_str()) {
        if dia_valido(dia) {
            saida.dia = Some(dia.to_string());
        }
    }

    if let Some(acumulado) = mapa.get("acumulado").and_then(|v| v.as_object()) {
        let mut usado = 0.0f64;
        for (i, chave) in OBJETIVOS.iter().enumerate() {
            let Some(v) = acumulado.get(*chave).and_then(numero_finito) else {
                continue;
            };
            if !(v > 0.0) {
                continue;
            }
            let limite = (DIA_MS as f64 - usado).max(0.0);
            let valor = limite.min(v.floor());
            if valor > 0.0 {
                saida.acumulado.set(i, valor);
                usado += valor;
            }
        }
    }

    if let Some(v) = mapa.get("ultimaAmostra") {
        if let Some(t) = tempo_valido(v) {
            saida.ultima_amostra = Some(t);
        }
    }

    if let Some(objetivo) = mapa.get("ultimoObjetivo").and_then(|v| v.as_str()) {
        if OBJETIVOS.contains(&objetivo) {
            saida.ultimo_objetivo = Some(objetivo.to_string());
        }
    }

    saida
}

fn estado_para_value(e: &Estado) -> Value {
    json!({
        "versao": VERSAO,
        "dia": e.dia.clone().map(Value::String).unwrap_or(Value::Null),
        "acumulado": {
            "farm": num_val(e.acumulado.farm),
            "ouro": num_val(e.acumulado.ouro),
            "shiny": num_val(e.acumulado.shiny),
            "xp": num_val(e.acumulado.xp),
        },
        "ultimaAmostra": e.ultima_amostra.map(num_val).unwrap_or(Value::Null),
        "ultimoObjetivo": e.ultimo_objetivo.clone().map(Value::String).unwrap_or(Value::Null),
    })
}

/// `diaDe(at, cfg)`: chave `AAAA-MM-DD` do dia lógico.
fn dia_chave(at: f64, cfg: Config) -> String {
    let local = at + cfg.fuso_minutos as f64 * 60_000.0;
    let local_i = local.trunc() as i64;
    let dias = local_i.div_euclid(DIA_MS);
    let (ano, mes, dia) = civil_from_days(dias);
    let inicio_local = days_from_civil(ano, mes, dia) * DIA_MS
        + (cfg.virada_hora * 60 + cfg.virada_minuto) * 60_000;
    let com_virada = if local < inicio_local as f64 {
        inicio_local - DIA_MS
    } else {
        inicio_local
    };
    chave_iso(com_virada)
}

fn objetivo_de(v: Option<&Value>) -> Option<&'static str> {
    let nome = v?.as_str()?;
    OBJETIVOS.iter().copied().find(|o| *o == nome)
}

/// `estadoInicial(agora, config)`.
pub fn estado_inicial(agora: &Value, config: &Value) -> Value {
    let cfg = ler_config(config);
    let Some(at) = tempo_valido(agora) else {
        return estado_para_value(&base());
    };
    let mut e = base();
    e.dia = Some(dia_chave(at, cfg));
    estado_para_value(&e)
}

/// `registrar(estado, amostra, config)`.
pub fn registrar(estado: &Value, amostra: &Value, config: &Value) -> Value {
    let cfg = ler_config(config);
    let mut s = sanear_estado(estado);
    let Some(am) = amostra.as_object() else {
        return estado_para_value(&s);
    };
    let Some(agora) = am.get("agora").and_then(tempo_valido) else {
        return estado_para_value(&s);
    };
    let objetivo = objetivo_de(am.get("objetivo"));
    let chave = dia_chave(agora, cfg);

    if s.dia.as_deref() != Some(chave.as_str()) {
        let novo = Estado {
            dia: Some(chave),
            acumulado: Acumulado::zeros(),
            ultima_amostra: Some(agora),
            ultimo_objetivo: objetivo.map(|o| o.to_string()),
        };
        return estado_para_value(&novo);
    }

    let mut acumulado = s.acumulado.clone();
    if let Some(obj) = objetivo {
        if let Some(ultima) = s.ultima_amostra {
            if agora >= ultima {
                let mut delta = agora - ultima;
                if delta <= LACUNA_MAX_MS as f64 {
                    let total = acumulado.total();
                    let sobra = (DIA_MS as f64 - total).max(0.0);
                    delta = delta.min(sobra);
                    if delta > 0.0 {
                        let i = OBJETIVOS.iter().position(|x| *x == obj).unwrap_or(0);
                        let atual = acumulado.get(i);
                        acumulado.set(i, atual + delta);
                    }
                }
            }
        }
    }

    s.dia = Some(chave);
    s.acumulado = acumulado;
    s.ultima_amostra = Some(agora);
    s.ultimo_objetivo = objetivo.map(|o| o.to_string());
    estado_para_value(&s)
}

/// `restante(estado)`.
pub fn restante(estado: &Value) -> Value {
    let s = sanear_estado(estado);
    let mut saida = Map::new();
    let mut total = 0.0f64;
    for (i, chave) in OBJETIVOS.iter().enumerate() {
        let ac = s.acumulado.get(i);
        saida.insert(
            (*chave).to_string(),
            num_val((DIA_MS as f64 - ac).max(0.0)),
        );
        total += ac;
    }
    saida.insert(
        "total".to_string(),
        num_val((DIA_MS as f64 - total).max(0.0)),
    );
    Value::Object(saida)
}

/// `escolherObjetivo(estado)`.
pub fn escolher_objetivo(estado: &Value) -> &'static str {
    let s = sanear_estado(estado);
    let mut melhor = OBJETIVOS[0];
    let mut maior = -1.0f64;
    for (i, chave) in OBJETIVOS.iter().enumerate() {
        let falta = DIA_MS as f64 - s.acumulado.get(i);
        if falta > maior {
            maior = falta;
            melhor = chave;
        }
    }
    melhor
}

fn estado_texto(e: &Estado) -> String {
    let dia = e
        .dia
        .as_deref()
        .map(string_json)
        .unwrap_or_else(|| "null".to_string());
    let ultima = e
        .ultima_amostra
        .map(numero_str_js)
        .unwrap_or_else(|| "null".to_string());
    let objetivo = e
        .ultimo_objetivo
        .as_deref()
        .map(string_json)
        .unwrap_or_else(|| "null".to_string());
    format!(
        "{{\"versao\":1,\"dia\":{},\"acumulado\":{{\"farm\":{},\"ouro\":{},\"shiny\":{},\"xp\":{}}},\"ultimaAmostra\":{},\"ultimoObjetivo\":{}}}",
        dia,
        numero_str_js(e.acumulado.farm),
        numero_str_js(e.acumulado.ouro),
        numero_str_js(e.acumulado.shiny),
        numero_str_js(e.acumulado.xp),
        ultima,
        objetivo
    )
}

/// `serializar(estado)`: JSON compacto com a ordem de chaves do original.
pub fn serializar(estado: &Value) -> String {
    estado_texto(&sanear_estado(estado))
}

/// `desserializar(dados)`: string JSON (até 100 mil unidades) ou valor direto.
pub fn desserializar(dados: &Value) -> Value {
    if let Value::String(texto) = dados {
        if utf16_len(texto) > 100_000 {
            return estado_para_value(&base());
        }
        return match serde_json::from_str::<Value>(texto) {
            Ok(v) => estado_para_value(&sanear_estado(&v)),
            Err(_) => estado_para_value(&base()),
        };
    }
    estado_para_value(&sanear_estado(dados))
}

/// `sanear(estado)` exposto.
pub fn sanear(estado: &Value) -> Value {
    estado_para_value(&sanear_estado(estado))
}
