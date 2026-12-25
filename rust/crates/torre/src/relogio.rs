//! Dia da Torre: começa às 18h de Brasília (UTC-3 fixo) e vai até as 18h
//! seguintes. Leva o nome do dia em que começou, como `game-clock.js`.

pub type Ms = u64;

pub const MINUTO: Ms = 60_000;
pub const HORA: Ms = 60 * MINUTO;
pub const DIA: Ms = 24 * HORA;
const RENOVACAO: Ms = 21 * HORA; // 18h de Brasília em UTC
const DEPOIS_DA_RENOVACAO: Ms = 5 * MINUTO;
const ANTES_DA_RENOVACAO: Ms = 30 * MINUTO;

/// Quanto passou desde a última renovação.
pub fn desde_renovacao(t: Ms) -> Ms {
    (t % DIA + DIA - RENOVACAO) % DIA
}

/// Quanto falta para a próxima renovação.
pub fn ate_renovacao(t: Ms) -> Ms {
    DIA - desde_renovacao(t)
}

/// `AAAA-MM-DD` do dia da Torre.
pub fn dia_da_torre(t: Ms) -> String {
    // Dias civis a partir da época (algoritmo de Howard Hinnant).
    let z = (t.saturating_sub(RENOVACAO) / DIA) as i64 + 719_468;
    let era = z / 146_097;
    let doe = z % 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let mes = if mp < 10 { mp + 3 } else { mp - 9 };
    let ano = yoe + era * 400 + i64::from(mes <= 2);
    format!("{ano:04}-{mes:02}-{:02}", doy - (153 * mp + 2) / 5 + 1)
}

/// Hora de Brasília (0 a 23) contada a partir da renovação: 18h vira 0.
pub fn depois_da_renovacao(hora: u8) -> Ms {
    (u64::from(hora) + 6) % 24 * HORA
}

pub fn inicio_da_entrada(hora: u8) -> Ms {
    depois_da_renovacao(hora).max(DEPOIS_DA_RENOVACAO)
}

/// A entrada automática vai do horário da conta até 30 min antes da renovação.
pub fn na_janela(t: Ms, hora: u8) -> bool {
    let passou = desde_renovacao(t);
    passou >= inicio_da_entrada(hora) && passou <= DIA - ANTES_DA_RENOVACAO
}
