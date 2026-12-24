//! Porta de src/game-clock.js: o jogo conta os dias por Brasília (UTC−3 fixo).
pub const BRT: i64 = 3 * 3_600_000;
pub const HORA: i64 = 3_600_000;
pub const TORRE_RESET_HORA: i64 = 18;
const DIA: i64 = 86_400_000;

/// Dia (AAAA-MM-DD) em Brasília: é o dia do Passe.
pub fn day_key(ms: i64) -> String {
    iso_data(ms - BRT)
}

/// Hora do dia em Brasília, com fração (16.5 = 16:30).
pub fn hour_of(ms: i64) -> f64 {
    let d = ms - BRT;
    let horas = rem_euclid_pos(d.div_euclid(HORA), 24);
    let minutos = rem_euclid_pos(d.div_euclid(60_000), 60);
    horas as f64 + minutos as f64 / 60.0
}

/// "Dia da Torre": começa às 18:00 e vai até as 18:00 do dia seguinte; leva o nome do início.
pub fn torre_day_key(ms: i64) -> String {
    day_key(ms - TORRE_RESET_HORA * HORA)
}

/// Próxima renovação da Torre (18:00 de Brasília), em ms. Entrada f64 como no JS.
pub fn next_torre_reset(ms: f64) -> i64 {
    let d = ms - BRT as f64;
    let mut reset = (d / DIA as f64).floor() as i64 * DIA + TORRE_RESET_HORA * HORA + BRT;
    if reset as f64 <= ms {
        reset += 24 * HORA;
    }
    reset
}

/// Data ISO "YYYY-MM-DD" a partir de ms UTC.
pub fn iso_data(ms: i64) -> String {
    let dias = crate::jsval::floor_div(ms, DIA);
    civil_de_dias(dias)
}

fn rem_euclid_pos(a: i64, b: i64) -> i64 {
    a.rem_euclid(b)
}

/// Dias desde a era → (ano, mês, dia). Algoritmo civil (Hinnant).
pub fn civil_de_dias(dias: i64) -> String {
    let z = dias + 719468;
    let era = crate::jsval::floor_div(z, 146097);
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    format!("{y:04}-{m:02}-{d:02}")
}

/// Dias desde a era a partir de (ano, mês, dia).
pub fn dias_de_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = crate::jsval::floor_div(y, 400);
    let yoe = y - era * 400;
    let mp = if m > 2 { m - 3 } else { m + 9 };
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}
