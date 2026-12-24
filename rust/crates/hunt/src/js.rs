//! Ajudas internas para reproduzir detalhes do JavaScript usados pelas portas.
//! Não é um módulo do app: só concentra conversões, texto e datas.
#![allow(dead_code)]

use serde_json::{Map, Number, Value};
use std::cmp::Ordering;
use std::str::FromStr;

pub(crate) const MAX_SAFE_INT: f64 = 9_007_199_254_740_991.0;

pub(crate) fn campo<'a>(v: &'a Value, chave: &str) -> Option<&'a Value> {
    v.as_object().and_then(|o| o.get(chave))
}

pub(crate) fn campo_objeto<'a>(o: &'a Map<String, Value>, chave: &str) -> Option<&'a Value> {
    o.get(chave)
}

/// Verdade lógica do JavaScript para valores JSON.
pub(crate) fn verdadeiro(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().map(|x| x != 0.0 && !x.is_nan()).unwrap_or(false),
        Value::String(s) => !s.is_empty(),
        Value::Array(_) | Value::Object(_) => true,
    }
}

/// Número finito vindo de um `Value::Number` (não converte texto).
pub(crate) fn numero_finito(v: &Value) -> Option<f64> {
    match v {
        Value::Number(n) => n.as_f64().filter(|x| x.is_finite()),
        _ => None,
    }
}

pub(crate) fn item_numerico(v: Option<&Value>) -> Option<f64> {
    v.and_then(numero_finito)
}

/// `Number.isFinite` estrito para valores JSON.
pub(crate) fn numero_js(v: &Value) -> Option<f64> {
    numero_finito(v)
}

pub(crate) fn inteiro_seguro(x: f64) -> bool {
    x.is_finite() && x.fract() == 0.0 && x.abs() <= MAX_SAFE_INT
}

/// `Number.isSafeInteger` para um `Value` que precisa ser do tipo número.
pub(crate) fn valor_inteiro_seguro(v: &Value) -> bool {
    numero_finito(v).map(inteiro_seguro).unwrap_or(false)
}

/// Cria um `Value::Number` com o mesmo tipo que o `JSON.parse` do Node daria:
/// inteiros na faixa de `i64`/`u64` ficam inteiros; o resto vira f64.
pub(crate) fn num_val(x: f64) -> Value {
    if x.is_nan() {
        return Value::Null;
    }
    if x == 0.0 {
        return Value::from(0);
    }
    if x.is_finite() && x.fract() == 0.0 {
        if x >= 0.0 && x < 18_446_744_073_709_551_616.0 {
            return Value::from(x as u64);
        }
        if (-9_223_372_036_854_775_808.0..0.0).contains(&x) {
            return Value::from(x as i64);
        }
    }
    Number::from_f64(x).map(Value::Number).unwrap_or(Value::Null)
}

/// `Number::toString` / `JSON.stringify` do JavaScript para números finitos.
pub(crate) fn numero_str_js(x: f64) -> String {
    if x.is_nan() {
        return "NaN".to_string();
    }
    if x == 0.0 {
        return "0".to_string();
    }
    let negativo = x < 0.0;
    let ax = x.abs();
    if ax.is_infinite() {
        return if negativo { "-Infinity" } else { "Infinity" }.to_string();
    }
    let cientifico = format!("{:e}", ax);
    let (mantissa, expoente_txt) = cientifico.split_once('e').unwrap_or((&cientifico, "0"));
    let expoente: i32 = expoente_txt.parse().unwrap_or(0);
    let mut digitos: String = mantissa.chars().filter(|c| *c != '.').collect();
    while digitos.len() > 1 && digitos.ends_with('0') {
        digitos.pop();
    }
    let k = digitos.len() as i32;
    let n = expoente + 1;
    let corpo = if k <= n && n <= 21 {
        let mut s = digitos.clone();
        s.push_str(&"0".repeat((n - k) as usize));
        s
    } else if 0 < n && n <= 21 {
        format!("{}.{}", &digitos[..n as usize], &digitos[n as usize..])
    } else if (-5..=0).contains(&n) {
        format!("0.{}{}", "0".repeat((-n) as usize), digitos)
    } else {
        let mant = if k == 1 {
            digitos.clone()
        } else {
            format!("{}.{}", &digitos[..1], &digitos[1..])
        };
        let e = n - 1;
        let sinal = if e >= 0 { "+" } else { "-" };
        format!("{}e{}{}", mant, sinal, e.abs())
    };
    if negativo {
        format!("-{}", corpo)
    } else {
        corpo
    }
}

/// `JSON.stringify` de uma string (só o necessário para os estados).
pub(crate) fn string_json(s: &str) -> String {
    serde_json::to_string(s).unwrap_or_else(|_| "\"\"".to_string())
}

pub(crate) fn espaco_js(c: char) -> bool {
    matches!(
        c,
        '\u{0009}'..='\u{000D}'
            | '\u{0020}'
            | '\u{00A0}'
            | '\u{1680}'
            | '\u{2000}'..='\u{200A}'
            | '\u{2028}'
            | '\u{2029}'
            | '\u{202F}'
            | '\u{205F}'
            | '\u{3000}'
            | '\u{FEFF}'
    )
}

pub(crate) fn js_trim(s: &str) -> &str {
    s.trim_matches(espaco_js)
}

pub(crate) fn limpar_controle(s: &str) -> String {
    s.chars()
        .map(|c| {
            if c <= '\u{001f}' || ('\u{007f}'..='\u{009f}').contains(&c) {
                ' '
            } else {
                c
            }
        })
        .collect()
}

/// Troca cada grupo de espaços do JavaScript por `rep`.
pub(crate) fn substituir_espacos(s: &str, rep: &str) -> String {
    let mut saida = String::new();
    let mut em = false;
    for c in s.chars() {
        if espaco_js(c) {
            if !em {
                saida.push_str(rep);
                em = true;
            }
        } else {
            saida.push(c);
            em = false;
        }
    }
    saida
}

pub(crate) fn utf16_len(s: &str) -> usize {
    s.encode_utf16().count()
}

/// `s.slice(0, max)` em unidades UTF-16. Se o corte cair no meio de um par
/// substituto, para antes dele (Rust não guarda surrogate solto).
pub(crate) fn slice_utf16(s: &str, max: usize) -> String {
    let mut unidades = 0usize;
    let mut fim = 0usize;
    for (i, c) in s.char_indices() {
        let largura = c.len_utf16();
        if unidades + largura > max {
            break;
        }
        unidades += largura;
        fim = i + c.len_utf8();
    }
    s[..fim].to_string()
}

fn digito_valor(b: u8) -> Option<u32> {
    match b {
        b'0'..=b'9' => Some((b - b'0') as u32),
        b'a'..=b'f' => Some((b - b'a' + 10) as u32),
        b'A'..=b'F' => Some((b - b'A' + 10) as u32),
        _ => None,
    }
}

fn numero_radix(digitos: &str, radix: u32) -> Option<f64> {
    if digitos.is_empty() {
        return None;
    }
    let mut total = 0.0f64;
    for b in digitos.bytes() {
        let d = digito_valor(b)?;
        if d >= radix {
            return None;
        }
        total = total * radix as f64 + d as f64;
    }
    Some(total)
}

/// Resultado de `ToPrimitive(x, number)` para valores JSON. `Err` representa o
/// `TypeError` que o JS lança quando o objeto tem `toString` próprio que não é
/// chamável (JSON não carrega funções, então qualquer chave `toString` vira
/// valor não chamável e impede a conversão).
#[derive(Debug)]
pub(crate) enum Primitivo {
    Texto(String),
    Numero(f64),
    Bool(bool),
    Nulo,
}

impl Primitivo {
    fn para_numero(&self) -> f64 {
        match self {
            Primitivo::Texto(s) => numero_de_string(s).unwrap_or(f64::NAN),
            Primitivo::Numero(x) => *x,
            Primitivo::Bool(b) => if *b { 1.0 } else { 0.0 },
            Primitivo::Nulo => 0.0,
        }
    }
}

/// `ToString` de um elemento de array (join do JS). Em array, `null` vira
/// vazio; objetos só lançam quando têm `toString` próprio não chamável.
fn texto_de_elemento(v: &Value) -> Result<String, ()> {
    match v {
        Value::Null => Ok(String::new()),
        Value::Bool(b) => Ok(if *b { "true" } else { "false" }.to_string()),
        Value::Number(n) => Ok(numero_str_js(n.as_f64().unwrap_or(f64::NAN))),
        Value::String(s) => Ok(s.clone()),
        Value::Array(a) => {
            let mut partes = Vec::with_capacity(a.len());
            for x in a {
                partes.push(texto_de_elemento(x)?);
            }
            Ok(partes.join(","))
        }
        Value::Object(o) => {
            if o.contains_key("toString") {
                Err(())
            } else {
                Ok("[object Object]".to_string())
            }
        }
    }
}

fn to_primitive_numero(v: &Value) -> Result<Primitivo, ()> {
    match v {
        Value::Null => Ok(Primitivo::Nulo),
        Value::Bool(b) => Ok(Primitivo::Bool(*b)),
        Value::Number(n) => Ok(Primitivo::Numero(n.as_f64().unwrap_or(f64::NAN))),
        Value::String(s) => Ok(Primitivo::Texto(s.clone())),
        Value::Array(_) => Ok(Primitivo::Texto(texto_de_elemento(v)?)),
        Value::Object(o) => {
            if o.contains_key("toString") {
                Err(())
            } else {
                Ok(Primitivo::Texto("[object Object]".to_string()))
            }
        }
    }
}

/// `ToNumber` do JavaScript. Devolve `Err` onde o JS lança `TypeError` de
/// coerção; valores que viram `NaN` comum (objeto sem `toString` próprio,
/// texto inválido) continuam `Ok(NaN)`.
pub(crate) fn numero_por_coercao(v: &Value) -> Result<f64, ()> {
    Ok(to_primitive_numero(v)?.para_numero())
}

fn numero_de_string(s: &str) -> Option<f64> {
    let t = js_trim(s);
    if t.is_empty() {
        return Some(0.0);
    }
    match t {
        "Infinity" | "+Infinity" => return Some(f64::INFINITY),
        "-Infinity" => return Some(f64::NEG_INFINITY),
        _ => {}
    }
    if let Some(resto) = t.strip_prefix("0x").or_else(|| t.strip_prefix("0X")) {
        return numero_radix(resto, 16);
    }
    if let Some(resto) = t.strip_prefix("0b").or_else(|| t.strip_prefix("0B")) {
        return numero_radix(resto, 2);
    }
    if let Some(resto) = t.strip_prefix("0o").or_else(|| t.strip_prefix("0O")) {
        return numero_radix(resto, 8);
    }
    let bytes = t.as_bytes();
    let mut i = 0usize;
    if i < bytes.len() && (bytes[i] == b'+' || bytes[i] == b'-') {
        i += 1;
    }
    let inicio_inteiros = i;
    while i < bytes.len() && bytes[i].is_ascii_digit() {
        i += 1;
    }
    let tem_inteiros = i > inicio_inteiros;
    let tem_fracao;
    if i < bytes.len() && bytes[i] == b'.' {
        i += 1;
        let inicio_fracao = i;
        while i < bytes.len() && bytes[i].is_ascii_digit() {
            i += 1;
        }
        tem_fracao = i > inicio_fracao;
        if !tem_inteiros && !tem_fracao {
            return None;
        }
    } else if !tem_inteiros {
        return None;
    }
    if i < bytes.len() && (bytes[i] == b'e' || bytes[i] == b'E') {
        i += 1;
        if i < bytes.len() && (bytes[i] == b'+' || bytes[i] == b'-') {
            i += 1;
        }
        let inicio_exp = i;
        while i < bytes.len() && bytes[i].is_ascii_digit() {
            i += 1;
        }
        if i == inicio_exp {
            return None;
        }
    }
    if i != bytes.len() {
        return None;
    }
    let mut norm = t.to_string();
    if norm.starts_with('.') {
        norm.insert(0, '0');
    } else if norm.starts_with("+.") || norm.starts_with("-.") {
        norm.insert(1, '0');
    }
    if norm.ends_with('.') {
        norm.push('0');
    }
    f64::from_str(&norm).ok()
}

/// Igualdade estrita (`===`) para os valores JSON que importam aqui.
pub(crate) fn igual_estrito(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Null, Value::Null) => true,
        (Value::Bool(x), Value::Bool(y)) => x == y,
        (Value::Number(x), Value::Number(y)) => match (x.as_f64(), y.as_f64()) {
            (Some(x), Some(y)) => x == y,
            _ => false,
        },
        (Value::String(x), Value::String(y)) => x == y,
        _ => false,
    }
}

fn comparar_utf16(a: &str, b: &str) -> Ordering {
    let mut ia = a.encode_utf16();
    let mut ib = b.encode_utf16();
    loop {
        match (ia.next(), ib.next()) {
            (None, None) => return Ordering::Equal,
            (None, Some(_)) => return Ordering::Less,
            (Some(_), None) => return Ordering::Greater,
            (Some(x), Some(y)) => {
                if x != y {
                    return x.cmp(&y);
                }
            }
        }
    }
}

/// Comparação relacional `a >= b` do JavaScript (strings entre si, senão número).
/// Devolve `Err` quando a coerção de um dos lados lança `TypeError` no JS.
pub(crate) fn maior_ou_igual_resultado(a: &Value, b: &Value) -> Result<bool, ()> {
    let pa = to_primitive_numero(a)?;
    let pb = to_primitive_numero(b)?;
    if let (Primitivo::Texto(x), Primitivo::Texto(y)) = (&pa, &pb) {
        return Ok(comparar_utf16(x, y) != Ordering::Less);
    }
    let x = pa.para_numero();
    let y = pb.para_numero();
    Ok(!x.is_nan() && !y.is_nan() && x >= y)
}

pub(crate) fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = y - if m <= 2 { 1 } else { 0 };
    let era = (if y >= 0 { y } else { y - 399 }) / 400;
    let yoe = y - era * 400;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}

pub(crate) fn civil_from_days(z: i64) -> (i64, i64, i64) {
    let z = z + 719468;
    let era = (if z >= 0 { z } else { z - 146096 }) / 146097;
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = mp + if mp < 10 { 3 } else { -9 };
    (y + if m <= 2 { 1 } else { 0 }, m, d)
}

/// Data UTC (ano, mês, dia) de um instante em ms.
pub(crate) fn civil_utc(ms: i64) -> (i64, i64, i64) {
    civil_from_days(ms.div_euclid(86_400_000))
}

/// `new Date(ms).toISOString().slice(0,10)` para anos de 0 a 10000.
pub(crate) fn chave_iso(ms: i64) -> String {
    let (y, m, d) = civil_utc(ms);
    if (0..=9999).contains(&y) {
        format!("{:04}-{:02}-{:02}", y, m, d)
    } else {
        let s = format!(
            "{}{:06}-{:02}-{:02}",
            if y < 0 { "-" } else { "+" },
            y.abs(),
            m,
            d
        );
        s.chars().take(10).collect()
    }
}
