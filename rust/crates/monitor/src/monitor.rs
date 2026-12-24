//! Partes puras de `src/monitor.js`: `nextDaily`, `memoryLimit`, `PLACE_NAMES`
//! e a regra interna `isSlow`. O restante de `createMonitor` (timers, depurador,
//! notificações, recarga) não é lógica pura e fica fora da porta.
use crate::js::*;
use serde_json::{json, Map, Value};

/// `TIME_ZONE` do monitor é `America/Sao_Paulo`, sem horário de verão desde 2019.
const OFFSET_BRASILIA_MS: i64 = -3 * 3600 * 1000;

pub const PACE_MIN: f64 = 30.0;
pub const PACE_DROP: f64 = 0.4;

/// `PLACE_NAMES` de monitor.js.
pub fn place_names() -> Value {
    let mut m = Map::new();
    for (chave, nome) in [
        ("hunt", "Caçando"),
        ("centro", "Centro Pokémon"),
        ("casa", "Casa"),
        ("arena", "Arena do Boss"),
        ("torre", "Torre Eterna"),
        ("mistico", "Místico"),
        ("safari", "Safari"),
        ("login", "Tela de login"),
        ("outro", "No jogo"),
    ] {
        m.insert(chave.to_string(), Value::String(nome.to_string()));
    }
    Value::Object(m)
}

pub fn place_name(place: &str) -> Option<&'static str> {
    match place {
        "hunt" => Some("Caçando"),
        "centro" => Some("Centro Pokémon"),
        "casa" => Some("Casa"),
        "arena" => Some("Arena do Boss"),
        "torre" => Some("Torre Eterna"),
        "mistico" => Some("Místico"),
        "safari" => Some("Safari"),
        "login" => Some("Tela de login"),
        "outro" => Some("No jogo"),
        _ => None,
    }
}

fn dias_desde_civil(y: i64, m: u32, d: u32) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let mp = (m as i64 + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d as i64 - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}

fn civil_desde_dias(z: i64) -> (i64, u32, u32) {
    let z = z + 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (if m <= 2 { y + 1 } else { y }, m, d)
}

/// `nextDaily(hour, from, 'America/Sao_Paulo')` de monitor.js, em ms.
///
/// Só o fuso padrão do monitor (`America/Sao_Paulo`) é atendido; o offset é
/// fixo em UTC-3 (o Brasil não tem horário de verão desde 2019). Datas
/// anteriores a 2019 com horário de verão e fusos diferentes não são
/// reproduzidas (documentado no README do crate).
pub fn next_daily(hour: f64, from: f64) -> f64 {
    if !from.is_finite() || from.abs() > 8.64e15 || !hour.is_finite() {
        return f64::NAN;
    }
    let n = from.trunc() as i64;
    let local = n + OFFSET_BRASILIA_MS;
    let dias = local.div_euclid(86_400_000);
    let resto = local.rem_euclid(86_400_000);
    let hora_local = resto / 3_600_000;
    let minuto_local = (resto % 3_600_000) / 60_000;
    let segundo_local = (resto % 60_000) / 1000;
    let (ano, mes, dia) = civil_desde_dias(dias);
    let as_utc = dias_desde_civil(ano, mes, dia) * 86_400_000
        + hora_local * 3_600_000
        + minuto_local * 60_000
        + segundo_local * 1000;
    let offset = as_utc as f64 - (from / 1000.0).floor() * 1000.0;
    let base = dias_desde_civil(ano, mes, dia) as f64 * 86_400_000.0
        + hour.trunc() * 3_600_000.0;
    let mut target = base - offset;
    if target <= from + 1000.0 {
        target += 86_400_000.0;
    }
    target
}

/// `memoryLimit(limitMb, baseline)` de monitor.js.
pub fn memory_limit(limit_mb: Option<&Value>, baseline: Option<&Value>) -> Value {
    let do_base = if verdadeiro_opt(baseline) {
        arredondar(para_numero(baseline.unwrap()) * 1.6)
    } else {
        0.0
    };
    let limite = limit_mb.map(para_numero).unwrap_or(f64::NAN);
    let resultado = if limite.is_nan() || do_base.is_nan() {
        f64::NAN
    } else if limite >= do_base {
        limite
    } else {
        do_base
    };
    numero_json(resultado)
}

/// `isSlow(pace)` de monitor.js:
/// `Boolean(pace && pace.prev >= PACE_MIN && pace.last < pace.prev * PACE_DROP)`.
pub fn is_slow(pace: Option<&Value>) -> bool {
    let Some(pace) = pace else {
        return false;
    };
    if !verdadeiro(pace) {
        return false;
    }
    let prev = match prop(pace, "prev") {
        Some(v) => para_numero(v),
        None => return false,
    };
    if !(prev >= PACE_MIN) {
        return false;
    }
    let last = match prop(pace, "last") {
        Some(v) => para_numero(v),
        None => return false,
    };
    last < prev * PACE_DROP
}

/// Ajuda a montar um pace para testes e chamadas.
pub fn pace_json(last: f64, prev: f64) -> Value {
    json!({"last": numero_json(last), "prev": numero_json(prev)})
}
