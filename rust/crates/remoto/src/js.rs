//! Pedaços do comportamento do JavaScript que as portas precisam reproduzir.
use serde_json::Value;

pub const MAX_SAFE: f64 = 9_007_199_254_740_991.0;

/// `Number.isSafeInteger(n)`.
pub fn safe_f(n: f64) -> bool {
    n.is_finite() && n.trunc() == n && n.abs() <= MAX_SAFE
}

/// Número JSON lido como o `JSON.parse` lê (inteiros grandes viram o double mais próximo).
pub fn num(v: Option<&Value>) -> Option<f64> {
    v.and_then(Value::as_f64)
}

/// `Number.isSafeInteger(v)` para um valor JSON.
pub fn safe(v: Option<&Value>) -> Option<f64> {
    num(v).filter(|n| safe_f(*n))
}

/// `Boolean(v)`; ausência é `undefined`.
pub fn truthy(v: Option<&Value>) -> bool {
    match v {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().is_some_and(|f| f != 0.0 && !f.is_nan()),
        Some(Value::String(s)) => !s.is_empty(),
        Some(Value::Array(_)) | Some(Value::Object(_)) => true,
    }
}

/// `v?.[chave]` com chave de texto. Só objeto e lista têm propriedades que importam aqui: em texto
/// e número o JS devolve letras, `length` ou métodos do protótipo, nunca `true` nem número inteiro
/// das chaves usadas por estas portas. `null` e `undefined` dão `undefined` (o `?.`).
pub fn prop<'a>(v: Option<&'a Value>, key: &str) -> Option<&'a Value> {
    match v? {
        Value::Object(map) => map.get(key),
        Value::Array(items) => index_key(key).and_then(|i| items.get(i)),
        _ => None,
    }
}

/// `v?.[i]` com índice numérico (o JS transforma em texto: `obj[0]` é `obj["0"]`).
pub fn prop_i(v: Option<&Value>, i: usize) -> Option<&Value> {
    match v? {
        Value::Object(map) => map.get(&i.to_string()),
        Value::Array(items) => items.get(i),
        _ => None,
    }
}

/// `v === true`.
pub fn is_true(v: Option<&Value>) -> bool {
    matches!(v, Some(Value::Bool(true)))
}

/// Índice canônico de lista ("0", "12"; nunca "01", "-1" nem "1.0").
fn index_key(key: &str) -> Option<usize> {
    if key.is_empty() || (key.len() > 1 && key.starts_with('0')) || !key.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    key.parse::<u32>().ok().filter(|n| *n < u32::MAX).map(|n| n as usize)
}

/// `texto.slice(0, n)` em unidades UTF-16, como o JS.
pub fn slice16(s: &str, n: usize) -> Vec<u16> {
    s.encode_utf16().take(n).collect()
}

/// `JSON.stringify(texto)` para texto em UTF-16 (inclusive metade de par substituto, que vira `\udXXX`).
pub fn stringify16(units: &[u16]) -> String {
    let mut out = String::with_capacity(units.len() + 2);
    out.push('"');
    let mut i = 0;
    while i < units.len() {
        let u = units[i];
        if (0xD800..0xDC00).contains(&u) && i + 1 < units.len() && (0xDC00..0xE000).contains(&units[i + 1]) {
            let c = 0x10000 + ((u as u32 - 0xD800) << 10) + (units[i + 1] as u32 - 0xDC00);
            out.push(char::from_u32(c).expect("par válido"));
            i += 2;
            continue;
        }
        match u {
            0x22 => out.push_str("\\\""),
            0x5C => out.push_str("\\\\"),
            0x08 => out.push_str("\\b"),
            0x0C => out.push_str("\\f"),
            0x0A => out.push_str("\\n"),
            0x0D => out.push_str("\\r"),
            0x09 => out.push_str("\\t"),
            0..=0x1F | 0xD800..=0xDFFF => out.push_str(&format!("\\u{u:04x}")),
            _ => out.push(char::from_u32(u as u32).expect("fora dos substitutos")),
        }
        i += 1;
    }
    out.push('"');
    out
}

/// `JSON.stringify(texto)` para texto Rust.
pub fn stringify(s: &str) -> String {
    stringify16(&s.encode_utf16().collect::<Vec<_>>())
}

/// UTF-16 para texto Rust. Metade de par solta vira U+FFFD (o `String` não guarda; o JS guardaria).
pub fn lossy16(units: &[u16]) -> String {
    String::from_utf16_lossy(units)
}

/// `String(n)` / `Number.prototype.toString()` para double.
pub fn num_to_string(x: f64) -> String {
    if x.is_nan() {
        return "NaN".into();
    }
    if x == 0.0 {
        return "0".into();
    }
    if x < 0.0 {
        return format!("-{}", num_to_string(-x));
    }
    if x.is_infinite() {
        return "Infinity".into();
    }
    // `{:e}` dá os dígitos mais curtos que voltam ao mesmo double, como o JS.
    let e = format!("{x:e}");
    let (mant, exp) = e.split_once('e').expect("formato exponencial");
    let digits: String = mant.chars().filter(char::is_ascii_digit).collect();
    let exp: i32 = exp.parse().expect("expoente");
    let k = digits.len() as i32;
    let n = exp + 1;
    if k <= n && n <= 21 {
        format!("{digits}{}", "0".repeat((n - k) as usize))
    } else if 0 < n && n <= 21 {
        format!("{}.{}", &digits[..n as usize], &digits[n as usize..])
    } else if -6 < n && n <= 0 {
        format!("0.{}{digits}", "0".repeat((-n) as usize))
    } else {
        let sign = if n - 1 >= 0 { '+' } else { '-' };
        let abs = (n - 1).abs();
        if k == 1 {
            format!("{digits}e{sign}{abs}")
        } else {
            format!("{}.{}e{sign}{abs}", &digits[..1], &digits[1..])
        }
    }
}

/// `Math.round(x)`: metade arredonda para cima (+∞).
pub fn round(x: f64) -> f64 {
    if !x.is_finite() || x.trunc() == x {
        return x;
    }
    let f = x.floor();
    if x - f >= 0.5 {
        f + 1.0
    } else {
        f
    }
}

/// Número de saída: estas portas só devolvem inteiros seguros não negativos.
pub fn out(n: f64) -> Value {
    debug_assert!(safe_f(n) && n >= 0.0);
    Value::from(n as u64)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numero_como_texto() {
        for (x, s) in [
            (1.0, "1"),
            (-1001234567890.0, "-1001234567890"),
            (1e21, "1e+21"),
            (1.5, "1.5"),
            (0.000001, "0.000001"),
            (1e-7, "1e-7"),
            (123456789012345680000.0, "123456789012345680000"),
            (1.2345e-10, "1.2345e-10"),
            (f64::INFINITY, "Infinity"),
            (-0.0, "0"),
        ] {
            assert_eq!(num_to_string(x), s);
        }
    }

    #[test]
    fn texto_json() {
        assert_eq!(stringify16(&[0x61, 0xD83D]), "\"a\\ud83d\"");
        assert_eq!(stringify("\u{1F600}\u{7f}\u{2028}\"\\\n\u{1}"), "\"\u{1F600}\u{7f}\u{2028}\\\"\\\\\\n\\u0001\"");
    }

    #[test]
    fn arredonda_como_js() {
        assert_eq!(round(2.5), 3.0);
        assert_eq!(round(-2.5), -2.0);
        assert_eq!(round(0.49999999999999994), 0.0);
    }
}
