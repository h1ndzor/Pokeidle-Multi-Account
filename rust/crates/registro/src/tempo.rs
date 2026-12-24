//! Datas sem dependências. O fuso local entra por parâmetro (minutos a leste de UTC).

/// Alcance do `Date` do JavaScript, em milissegundos.
const LIMITE: f64 = 8.64e15;
const DIA: i64 = 86_400_000;

/// Campos civis de um instante.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Civil {
    pub ano: i64,
    pub mes: u32,
    pub dia: u32,
    pub hora: u32,
    pub minuto: u32,
    pub segundo: u32,
    pub ms: u32,
}

/// `new Date(ms)` deslocado pelo fuso; `None` onde o JS daria data inválida.
/// `deslocamento_min` é `-getTimezoneOffset()` naquele instante (Brasília: -180).
pub fn civil(ms: f64, deslocamento_min: i32) -> Option<Civil> {
    if !ms.is_finite() || ms.abs() > LIMITE {
        return None;
    }
    let local = ms.trunc() as i64 + i64::from(deslocamento_min) * 60_000;
    let (dias, resto) = (local.div_euclid(DIA), local.rem_euclid(DIA));
    // Algoritmo civil_from_days (calendário gregoriano proléptico).
    let z = dias + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let dia = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let mes = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    let ano = yoe + era * 400 + i64::from(mes <= 2);
    Some(Civil {
        ano,
        mes,
        dia,
        hora: (resto / 3_600_000) as u32,
        minuto: (resto / 60_000 % 60) as u32,
        segundo: (resto / 1000 % 60) as u32,
        ms: (resto % 1000) as u32,
    })
}

/// `new Date(ms).toISOString()`; `None` onde o JS lançaria `RangeError`.
pub fn iso(ms: f64) -> Option<String> {
    let c = civil(ms, 0)?;
    let ano = if (0..=9999).contains(&c.ano) {
        format!("{:04}", c.ano)
    } else {
        format!("{}{:06}", if c.ano < 0 { '-' } else { '+' }, c.ano.abs())
    };
    Some(format!("{ano}-{:02}-{:02}T{:02}:{:02}:{:02}.{:03}Z", c.mes, c.dia, c.hora, c.minuto, c.segundo, c.ms))
}
