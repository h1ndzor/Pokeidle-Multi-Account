//! Porta de `src/game-clock.js`: dias contados pelo horário de Brasília (UTC−3, sem horário de verão).
//! O Passe de Batalha vira à meia-noite; a Torre Eterna renova às 18:00.
use serde_json::Value;

pub const TORRE_RESET_HOUR: i64 = 18;
const BRT: i64 = 3 * 3600_000;
const HOUR: i64 = 3600_000;
const DIA_MS: i64 = 24 * HOUR;
const LIMITE_MS: i64 = 8_640_000_000_000_000; // intervalo do toISOString: ±100 milhões de dias em ms.

/// Divisão inteira com piso (como a aritmética de datas do JS).
fn piso_div(a: i64, b: i64) -> i64 {
    let q = a / b;
    if a % b != 0 && (a < 0) != (b < 0) { q - 1 } else { q }
}

/// Dias desde a época -> (ano, mês, dia), algoritmo de Howard Hinnant.
fn civil_dos_dias(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (if m <= 2 { y + 1 } else { y }, m, d)
}

/// (ano, mês, dia) -> dias desde a época (proleptico, igual ao Date.UTC do JS).
fn dias_do_civil(y: i64, m: u32, d: u32) -> i64 {
    let y = if m <= 2 { y - 1 } else { y } as i64;
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = (y - era * 400) as u64;
    let mp = if m > 2 { m - 3 } else { m + 9 } as u64;
    let doy = (153 * mp + 2) / 5 + d as u64 - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe as i64 - 719_468
}

fn dia_chave_dias(x: i64) -> Result<String, ()> {
    // O toISOString lança RangeError pelo valor em milissegundos (±8.64e15), não pelo dia.
    if x < -LIMITE_MS || x > LIMITE_MS {
        return Err(());
    }
    let dias = piso_div(x, DIA_MS);
    let (y, m, d) = civil_dos_dias(dias);
    // Anos fora de 0000-9999 levam sinal e 6 dígitos no toISOString; o JS corta 10 caracteres.
    let completo = if y >= 0 && y <= 9999 {
        format!("{:04}-{:02}-{:02}", y, m, d)
    } else {
        format!("{}{:06}-{:02}-{:02}", if y < 0 { "-" } else { "+" }, y.abs(), m, d)
    };
    Ok(completo.chars().take(10).collect())
}

/// Dia (AAAA-MM-DD) em Brasília: é o dia do Passe. Erro = RangeError do toISOString.
pub fn day_key(ms: i64) -> Result<String, ()> {
    let x = ms.checked_sub(BRT).ok_or(())?;
    dia_chave_dias(x)
}

/// Hora do dia em Brasília, com fração (16.5 = 16:30). None = NaN do JS (data fora da faixa).
pub fn hour_of(ms: i64) -> Option<f64> {
    let x = ms.checked_sub(BRT)?;
    if x < -LIMITE_MS || x > LIMITE_MS {
        return None;
    }
    let sod = x - piso_div(x, DIA_MS) * DIA_MS;
    let horas = (sod / HOUR) as f64;
    let minutos = ((sod % HOUR) / 60_000) as f64;
    Some(horas + minutos / 60.0)
}

/// "Dia da Torre": começa às 18:00 e vai até as 18:00 do dia seguinte, com o nome do dia em que começou.
pub fn torre_day_key(ms: i64) -> Result<String, ()> {
    let x = ms.checked_sub(TORRE_RESET_HOUR * HOUR).ok_or(())?.checked_sub(BRT).ok_or(())?;
    dia_chave_dias(x)
}

/// Próxima renovação da Torre (18:00 de Brasília), em ms. None = NaN do JS (data fora da faixa).
pub fn next_torre_reset(ms: i64) -> Option<i64> {
    let x = ms.checked_sub(BRT)?;
    if x < -LIMITE_MS || x > LIMITE_MS {
        return None; // getUTCFullYear dá NaN; Date.UTC segue NaN.
    }
    let dias = piso_div(x, DIA_MS);
    let (y, m, d) = civil_dos_dias(dias);
    // Date.UTC trata anos 0-99 como 1900-1999.
    let ano = if (0..=99).contains(&y) { y + 1900 } else { y };
    let utc = dias_do_civil(ano, m, d)
        .checked_mul(DIA_MS)?
        .checked_add(TORRE_RESET_HOUR * HOUR)?;
    if utc < -LIMITE_MS || utc > LIMITE_MS {
        return None; // TimeClip do Date.UTC: fora do intervalo é NaN.
    }
    let mut reset = utc + BRT;
    if reset <= ms {
        reset += DIA_MS;
    }
    Some(reset)
}

/// Envolve o resultado opcional no formato da fixture: {ok} ou {erro}.
pub fn resultado(r: Result<String, ()>) -> Value {
    match r {
        Ok(s) => serde_json::json!({ "ok": s }),
        Err(()) => serde_json::json!({ "erro": "RangeError" }),
    }
}
