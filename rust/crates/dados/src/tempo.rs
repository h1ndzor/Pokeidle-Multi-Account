//! Calendário civil local, sem relógio próprio: o instante e o fuso entram por parâmetro.

pub const DIA_MS: i64 = 86_400_000;

/// Dia civil, contado em dias desde 1970-01-01.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Dia(pub i64);

/// O que o original lê de `new Date()`: o dia e a hora locais.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Agora {
    pub dia: Dia,
    pub hora: u32,
}

impl Dia {
    /// `mes` de 1 a 12; dia além do fim do mês transborda, como no `new Date(a, m, d)`.
    pub fn de(ano: i64, mes: u32, dia: i64) -> Dia {
        let ano = if mes <= 2 { ano - 1 } else { ano };
        let era = ano.div_euclid(400);
        let ano_era = ano.rem_euclid(400);
        let mes_marco = i64::from((mes + 9) % 12);
        let dia_ano = (153 * mes_marco + 2) / 5 + dia - 1;
        let dia_era = ano_era * 365 + ano_era / 4 - ano_era / 100 + dia_ano;
        Dia(era * 146_097 + dia_era - 719_468)
    }

    pub fn partes(self) -> (i64, u32, u32) {
        let z = self.0 + 719_468;
        let era = z.div_euclid(146_097);
        let dia_era = z.rem_euclid(146_097);
        let ano_era = (dia_era - dia_era / 1460 + dia_era / 36_524 - dia_era / 146_096) / 365;
        let dia_ano = dia_era - (365 * ano_era + ano_era / 4 - ano_era / 100);
        let mes_marco = (5 * dia_ano + 2) / 153;
        let dia = dia_ano - (153 * mes_marco + 2) / 5 + 1;
        let mes = if mes_marco < 10 { mes_marco + 3 } else { mes_marco - 9 };
        let ano = ano_era + era * 400 + i64::from(mes <= 2);
        (ano, mes as u32, dia as u32)
    }

    pub fn mover(self, dias: i64) -> Dia {
        Dia(self.0 + dias)
    }

    /// `getDay()`: 0 é domingo.
    pub fn semana(self) -> i64 {
        (self.0 + 4).rem_euclid(7)
    }

    /// `AAAA-MM-DD` como o original monta (cada parte com pelo menos 2 casas).
    pub fn chave(self) -> String {
        let (ano, mes, dia) = self.partes();
        format!("{ano:02}-{mes:02}-{dia:02}")
    }

    /// `validDay`: só aceita a chave que volta idêntica (anos de 1000 a 9999).
    pub fn de_chave(chave: &str) -> Option<Dia> {
        let b = chave.as_bytes();
        let formato = b.len() == 10
            && b.iter().enumerate().all(|(i, c)| if i == 4 || i == 7 { *c == b'-' } else { c.is_ascii_digit() });
        if !formato {
            return None;
        }
        let mes: u32 = chave.get(5..7)?.parse().ok()?;
        let dia = Dia::de(chave.get(..4)?.parse().ok()?, mes, chave.get(8..)?.parse().ok()?);
        ((1..=12).contains(&mes) && dia.chave() == chave).then_some(dia)
    }
}

pub trait Fuso {
    /// Hora local menos UTC, em ms, no instante dado.
    fn deslocamento_ms(&self, utc_ms: i64) -> i64;

    fn agora(&self, utc_ms: i64) -> Agora {
        let local = utc_ms + self.deslocamento_ms(utc_ms);
        Agora { dia: Dia(local.div_euclid(DIA_MS)), hora: (local.rem_euclid(DIA_MS) / 3_600_000) as u32 }
    }

    /// Instante da meia-noite local, com a regra do JavaScript para hora repetida (a primeira)
    /// ou inexistente (usa o deslocamento de antes da virada).
    fn meia_noite(&self, dia: Dia) -> i64 {
        let local = dia.0 * DIA_MS;
        let antes = self.deslocamento_ms(local - DIA_MS);
        let depois = self.deslocamento_ms(local + DIA_MS);
        [antes, depois]
            .into_iter()
            .map(|d| (d, local - d))
            .filter(|&(d, utc)| self.deslocamento_ms(utc) == d)
            .map(|(_, utc)| utc)
            .min()
            .unwrap_or(local - antes)
    }
}
