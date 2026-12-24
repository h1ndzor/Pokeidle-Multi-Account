//! Porta de `src/hunt-evento.js`: leitura pura do aviso de evento de XP.
//!
//! Recebe `{ texto, tempo }` e devolve
//! `{ ativo, bonusXp, bonusFarm, bonusShiny, restaSegundos }`.
//! As expressões regulares do original são feitas à mão para não depender de
//! crate de regex; a ordem de casamento é a mesma (`matchAll` global).

use crate::js::{espaco_js, js_trim, limpar_controle, num_val, utf16_len};
use serde_json::{json, Value};

pub const MAX_TEXTO: usize = 500;
pub const MAX_TEMPO: usize = 32;
pub const MAX_BONUS: f64 = 10000.0;
pub const MAX_RESTA: f64 = 7.0 * 86400.0;

const MAX_RESTA_I: i64 = 7 * 86400;

fn inativo() -> Value {
    json!({
        "ativo": false,
        "bonusXp": 0,
        "bonusFarm": 0,
        "bonusShiny": 0,
        "restaSegundos": null,
    })
}

fn limpar(s: &str) -> String {
    js_trim(&limpar_controle(s)).to_string()
}

fn limitar_bonus(captura: &str) -> f64 {
    let normal = captura.replacen(',', ".", 1);
    let n = normal.parse::<f64>().unwrap_or(f64::NAN);
    if !n.is_finite() || n <= 0.0 {
        0.0
    } else {
        n.min(MAX_BONUS)
    }
}

fn pular_espacos(s: &str, i: usize) -> usize {
    let mut pos = i;
    for (off, c) in s[i..].char_indices() {
        if espaco_js(c) {
            pos = i + off + c.len_utf8();
        } else {
            break;
        }
    }
    pos
}

fn palavra_em(s: &str, i: usize, palavra: &str) -> bool {
    let b = s.as_bytes();
    let pb = palavra.as_bytes();
    i + pb.len() <= b.len() && b[i..i + pb.len()].eq_ignore_ascii_case(pb)
}

fn casar_numero(s: &str, i: usize) -> Option<usize> {
    let b = s.as_bytes();
    let mut j = i;
    if j < b.len() && (b[j] == b'+' || b[j] == b'-') {
        j += 1;
    }
    let inicio = j;
    while j < b.len() && b[j].is_ascii_digit() {
        j += 1;
    }
    if j == inicio {
        return None;
    }
    if j < b.len() && (b[j] == b'.' || b[j] == b',') {
        let mut k = j + 1;
        let inicio_frac = k;
        while k < b.len() && b[k].is_ascii_digit() {
            k += 1;
        }
        if k > inicio_frac {
            j = k;
        }
    }
    Some(j)
}

/// Casa `([+-]?\d+(?:[.,]\d+)?)\s*%\s*(xp|farm|shiny)` em `i`.
fn casar_bonus_pct(s: &str, i: usize) -> Option<(f64, &'static str, usize)> {
    let fim_num = casar_numero(s, i)?;
    let captura = &s[i..fim_num];
    let mut j = pular_espacos(s, fim_num);
    if s.as_bytes().get(j) != Some(&b'%') {
        return None;
    }
    j += 1;
    j = pular_espacos(s, j);
    for tipo in ["xp", "farm", "shiny"] {
        if palavra_em(s, j, tipo) {
            return Some((limitar_bonus(captura), tipo, j + tipo.len()));
        }
    }
    None
}

/// Casa `(xp|farm|shiny)\s*[:=]?\s*([+-]?\d+(?:[.,]\d+)?)\s*%` em `i`.
fn casar_bonus_tipo(s: &str, i: usize) -> Option<(f64, &'static str, usize)> {
    let mut tipo = "";
    let mut j = i;
    for candidato in ["xp", "farm", "shiny"] {
        if palavra_em(s, j, candidato) {
            tipo = candidato;
            j += candidato.len();
            break;
        }
    }
    if tipo.is_empty() {
        return None;
    }
    j = pular_espacos(s, j);
    if let Some(&c) = s.as_bytes().get(j) {
        if c == b':' || c == b'=' {
            j += 1;
        }
    }
    j = pular_espacos(s, j);
    let fim_num = casar_numero(s, j)?;
    let captura = &s[j..fim_num];
    let mut k = pular_espacos(s, fim_num);
    if s.as_bytes().get(k) != Some(&b'%') {
        return None;
    }
    k += 1;
    Some((limitar_bonus(captura), tipo, k))
}

fn indice_tipo(tipo: &str) -> usize {
    match tipo {
        "xp" => 0,
        "farm" => 1,
        _ => 2,
    }
}

fn guardar(bonus: &mut [f64; 3], tipo: &str, valor: f64) {
    let i = indice_tipo(tipo);
    if valor > bonus[i] {
        bonus[i] = valor;
    }
}

fn tem_marca_evento(s: &str) -> bool {
    let b = s.as_bytes();
    let mut i = 0usize;
    while i < b.len() {
        if palavra_em(s, i, "evento") {
            let j = pular_espacos(s, i + "evento".len());
            if b.get(j) == Some(&b'!') {
                return true;
            }
        }
        // Avança um caractere (o padrão só começa em ASCII).
        let len = s[i..].chars().next().map(|c| c.len_utf8()).unwrap_or(1);
        i += len;
    }
    false
}

fn parse_tempo(tempo: Option<&Value>) -> Option<i64> {
    let texto = tempo?.as_str()?;
    if utf16_len(texto) > MAX_TEMPO {
        return None;
    }
    let limpo = limpar(texto);
    let partes: Vec<&str> = limpo.split(':').collect();
    let (horas, minutos, segundos) = if partes.len() == 3 {
        let (a, b, c) = (partes[0], partes[1], partes[2]);
        let ok = (1..=4).contains(&a.len())
            && (1..=2).contains(&b.len())
            && (1..=2).contains(&c.len())
            && a.bytes().all(|x| x.is_ascii_digit())
            && b.bytes().all(|x| x.is_ascii_digit())
            && c.bytes().all(|x| x.is_ascii_digit());
        if !ok {
            return None;
        }
        let h: i64 = a.parse().ok()?;
        let m: i64 = b.parse().ok()?;
        let s: i64 = c.parse().ok()?;
        if m > 59 || s > 59 {
            return None;
        }
        (h, m, s)
    } else if partes.len() == 2 {
        let (a, b) = (partes[0], partes[1]);
        let ok = (1..=5).contains(&a.len())
            && (1..=2).contains(&b.len())
            && a.bytes().all(|x| x.is_ascii_digit())
            && b.bytes().all(|x| x.is_ascii_digit());
        if !ok {
            return None;
        }
        let m: i64 = a.parse().ok()?;
        let s: i64 = b.parse().ok()?;
        if s > 59 {
            return None;
        }
        (0, m, s)
    } else {
        return None;
    };
    let total = horas
        .checked_mul(3600)?
        .checked_add(minutos.checked_mul(60)?)?
        .checked_add(segundos)?;
    if total < 0 {
        return None;
    }
    Some(total.min(MAX_RESTA_I))
}

/// `parseEvento(snapshot)` do original.
pub fn parse_evento(snapshot: &Value) -> Value {
    let Some(obj) = snapshot.as_object() else {
        return inativo();
    };
    let texto = match obj.get("texto").and_then(|v| v.as_str()) {
        Some(t) if utf16_len(t) <= MAX_TEXTO => t,
        _ => return inativo(),
    };
    let limpo = limpar(texto);
    if limpo.is_empty() {
        return inativo();
    }

    let mut bonus = [0.0f64; 3];
    // Primeira passada global: número % tipo.
    let mut i = 0usize;
    while i < limpo.len() {
        if let Some((valor, tipo, fim)) = casar_bonus_pct(&limpo, i) {
            guardar(&mut bonus, tipo, valor);
            i = fim;
            continue;
        }
        let len = limpo[i..].chars().next().map(|c| c.len_utf8()).unwrap_or(1);
        i += len;
    }
    // Segunda passada global: tipo [:|=] número %.
    i = 0;
    while i < limpo.len() {
        if let Some((valor, tipo, fim)) = casar_bonus_tipo(&limpo, i) {
            guardar(&mut bonus, tipo, valor);
            i = fim;
            continue;
        }
        let len = limpo[i..].chars().next().map(|c| c.len_utf8()).unwrap_or(1);
        i += len;
    }

    let marca = tem_marca_evento(&limpo);
    let algum_bonus = bonus[0] > 0.0 || bonus[1] > 0.0 || bonus[2] > 0.0;
    if !marca && !algum_bonus {
        return inativo();
    }

    json!({
        "ativo": true,
        "bonusXp": num_val(bonus[0]),
        "bonusFarm": num_val(bonus[1]),
        "bonusShiny": num_val(bonus[2]),
        "restaSegundos": parse_tempo(obj.get("tempo")).map(|v| num_val(v as f64)).unwrap_or(Value::Null),
    })
}
