//! Apoio interno: semântica do JavaScript que os módulos originais usam
//! (texto, número, verdade, igualdade estrita, arredondamento e comparação).
use serde_json::{json, Value};

/// `Number.isSafeInteger` para um valor JSON (só número, inteiro, |x| <= 2^53-1).
pub fn inteiro_seguro(v: &Value) -> Option<f64> {
    let n = match v {
        Value::Number(n) => n,
        _ => return None,
    };
    if let Some(i) = n.as_i64() {
        if i.abs() <= 9_007_199_254_740_991 {
            return Some(i as f64);
        }
        return None;
    }
    if let Some(u) = n.as_u64() {
        if u <= 9_007_199_254_740_991 {
            return Some(u as f64);
        }
        return None;
    }
    let f = n.as_f64()?;
    if f.is_finite() && f.fract() == 0.0 && f.abs() <= 9_007_199_254_740_991.0 {
        Some(f)
    } else {
        None
    }
}

/// `Number.isSafeInteger` para um número já convertido.
pub fn f64_seguro(x: f64) -> bool {
    x.is_finite() && x.fract() == 0.0 && x.abs() <= 9_007_199_254_740_991.0
}

/// Número estrito do JS (`typeof x === 'number'`), sem coerção.
pub fn numero_estrito(v: &Value) -> Option<f64> {
    match v {
        Value::Number(n) => n.as_f64(),
        _ => None,
    }
}

pub fn numero_finito(v: &Value) -> Option<f64> {
    numero_estrito(v).filter(|x| x.is_finite())
}

/// Propriedade de objeto (`obj[key]`), ausente em primitivos e listas do JSON.
pub fn prop<'a>(v: &'a Value, k: &str) -> Option<&'a Value> {
    match v {
        Value::Object(m) => m.get(k),
        _ => None,
    }
}

/// Verdade do JS (`if (x)`).
pub fn verdadeiro(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().map(|x| x != 0.0 && !x.is_nan()).unwrap_or(false),
        Value::String(s) => !s.is_empty(),
        Value::Array(_) | Value::Object(_) => true,
    }
}

pub fn verdadeiro_opt(v: Option<&Value>) -> bool {
    v.map(verdadeiro).unwrap_or(false)
}

fn espaco_js(c: char) -> bool {
    // WhiteSpace + LineTerminator do ECMAScript (não inclui U+0085).
    matches!(
        c,
        '\t' | '\n'
            | '\u{000b}'
            | '\u{000c}'
            | '\r'
            | ' '
            | '\u{00a0}'
            | '\u{1680}'
            | '\u{2000}'..='\u{200a}'
            | '\u{2028}'
            | '\u{2029}'
            | '\u{202f}'
            | '\u{205f}'
            | '\u{3000}'
            | '\u{feff}'
    )
}

fn aparar(s: &str) -> &str {
    s.trim_matches(espaco_js)
}

/// `String(number)` do ECMAScript (notação decimal curta ou exponencial).
pub fn numero_para_texto(x: f64) -> String {
    if x.is_nan() {
        return "NaN".to_string();
    }
    if x == 0.0 {
        return "0".to_string();
    }
    if x.is_infinite() {
        return if x > 0.0 { "Infinity" } else { "-Infinity" }.to_string();
    }
    let sinal = if x < 0.0 { "-" } else { "" };
    let abs = x.abs();
    // `{:e}` do Rust dá a representação decimal mais curta com expoente.
    let exp_texto = format!("{:e}", abs);
    let (mantissa, expo) = exp_texto.split_once('e').expect("notação científica");
    let exp: i32 = expo.parse().expect("expoente");
    let digitos: String = mantissa.chars().filter(|c| *c != '.').collect();
    let k = digitos.len() as i32;
    let n = exp + 1;
    let corpo = if k <= n && n <= 21 {
        format!("{}{}", digitos, "0".repeat((n - k) as usize))
    } else if 0 < n && n <= 21 {
        let corte = n as usize;
        format!("{}.{}", &digitos[..corte], &digitos[corte..])
    } else if -6 < n && n <= 0 {
        format!("0.{}{}", "0".repeat((-n) as usize), digitos)
    } else {
        let e = n - 1;
        let mant = if k == 1 {
            digitos.clone()
        } else {
            format!("{}.{}", &digitos[..1], &digitos[1..])
        };
        format!("{}e{}{}", mant, if e >= 0 { "+" } else { "" }, e)
    };
    format!("{}{}", sinal, corpo)
}

/// `String(value)` do JS.
pub fn para_texto(v: &Value) -> String {
    match v {
        Value::Null => "null".to_string(),
        Value::Bool(b) => if *b { "true" } else { "false" }.to_string(),
        Value::Number(n) => n
            .as_f64()
            .map(numero_para_texto)
            .unwrap_or_else(|| n.to_string()),
        Value::String(s) => s.clone(),
        Value::Array(lista) => {
            let partes: Vec<String> = lista
                .iter()
                .map(|e| match e {
                    Value::Null => String::new(),
                    outro => para_texto(outro),
                })
                .collect();
            partes.join(",")
        }
        Value::Object(_) => "[object Object]".to_string(),
    }
}

/// `String(value ?? '')` seguido de troca de controles por espaço, `trim` e
/// `slice(0, max)` em unidades UTF-16 (sem partir par substituto).
pub fn texto(v: Option<&Value>, max: usize) -> String {
    let cru = match v {
        None | Some(Value::Null) => String::new(),
        Some(outro) => para_texto(outro),
    };
    let limpo: String = cru
        .chars()
        .map(|c| if (c as u32) <= 0x1f { ' ' } else { c })
        .collect();
    let aparado = aparar(&limpo);
    cortar_utf16(aparado, max)
}

pub fn cortar_utf16(s: &str, max: usize) -> String {
    let mut unidades = 0usize;
    let mut saida = String::new();
    for c in s.chars() {
        let n = c.len_utf16();
        if unidades + n > max {
            break;
        }
        unidades += n;
        saida.push(c);
    }
    saida
}

pub fn minusculas(s: &str) -> String {
    s.to_lowercase()
}

/// `Number(value)` do JS para valores JSON.
pub fn para_numero(v: &Value) -> f64 {
    match v {
        Value::Null => 0.0,
        Value::Bool(b) => if *b { 1.0 } else { 0.0 },
        Value::Number(n) => n.as_f64().unwrap_or(f64::NAN),
        Value::String(s) => numero_de_texto(s),
        Value::Array(lista) => {
            let cru = para_texto(&Value::Array(lista.clone()));
            numero_de_texto(&cru)
        }
        Value::Object(_) => f64::NAN,
    }
}

fn numero_de_texto(cru: &str) -> f64 {
    let s = aparar(cru);
    if s.is_empty() {
        return 0.0;
    }
    let (neg, corpo) = match s.strip_prefix('+') {
        Some(resto) => (false, resto),
        None => match s.strip_prefix('-') {
            Some(resto) => (true, resto),
            None => (false, s),
        },
    };
    if corpo == "Infinity" {
        return if neg { f64::NEG_INFINITY } else { f64::INFINITY };
    }
    let lower = corpo.to_ascii_lowercase();
    for (prefixo, base) in [("0x", 16u32), ("0b", 2), ("0o", 8)] {
        if let Some(digitos) = lower.strip_prefix(prefixo) {
            if digitos.is_empty() {
                return f64::NAN;
            }
            let mut valor = 0f64;
            for c in digitos.chars() {
                let d = c.to_digit(base);
                match d {
                    Some(d) => valor = valor * base as f64 + d as f64,
                    None => return f64::NAN,
                }
            }
            return if neg { -valor } else { valor };
        }
    }
    // Decimal: [-+]?(\d+(\.\d*)?|\.\d+)([eE][-+]?\d+)?
    let bytes = corpo.as_bytes();
    let mut i = 0usize;
    let mut digitos_antes = 0usize;
    while i < bytes.len() && bytes[i].is_ascii_digit() {
        i += 1;
        digitos_antes += 1;
    }
    let mut digitos_depois = 0usize;
    if i < bytes.len() && bytes[i] == b'.' {
        i += 1;
        while i < bytes.len() && bytes[i].is_ascii_digit() {
            i += 1;
            digitos_depois += 1;
        }
    }
    if digitos_antes == 0 && digitos_depois == 0 {
        return f64::NAN;
    }
    if i < bytes.len() && (bytes[i] == b'e' || bytes[i] == b'E') {
        i += 1;
        if i < bytes.len() && (bytes[i] == b'+' || bytes[i] == b'-') {
            i += 1;
        }
        let mut exp_digitos = 0usize;
        while i < bytes.len() && bytes[i].is_ascii_digit() {
            i += 1;
            exp_digitos += 1;
        }
        if exp_digitos == 0 {
            return f64::NAN;
        }
    }
    if i != bytes.len() {
        return f64::NAN;
    }
    let valor: f64 = corpo.parse().unwrap_or(f64::NAN);
    if neg {
        -valor
    } else {
        valor
    }
}

/// `count` de game-watch.js: `Number.isFinite(Number(value)) ? max(0, floor(Number(value))) : 0`.
pub fn contar(v: &Value) -> f64 {
    let n = para_numero(v);
    if n.is_finite() {
        n.floor().max(0.0)
    } else {
        0.0
    }
}

pub fn contar_opt(v: Option<&Value>) -> f64 {
    v.map(contar).unwrap_or(0.0)
}

/// `Math.round` do JS (meio para +∞; inteiros já exatos ficam iguais).
pub fn arredondar(x: f64) -> f64 {
    if !x.is_finite() {
        return x;
    }
    if x.fract() == 0.0 {
        return x;
    }
    let base = x.floor();
    if x - base < 0.5 {
        base
    } else {
        base + 1.0
    }
}

/// `Number` do JS em JSON: não finito vira `null`; inteiros seguros viram inteiro.
pub fn numero_json(x: f64) -> Value {
    if !x.is_finite() {
        return Value::Null;
    }
    if x == 0.0 {
        return json!(0);
    }
    if x.fract() == 0.0 && x.abs() <= 9_007_199_254_740_991.0 {
        return json!(x as i64);
    }
    json!(x)
}

pub fn numero_json_opt(x: Option<f64>) -> Value {
    match x {
        Some(v) => numero_json(v),
        None => Value::Null,
    }
}

/// Igualdade estrita (`===`) entre valores JSON.
pub fn estrito_igual(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Null, Value::Null) => true,
        (Value::Bool(x), Value::Bool(y)) => x == y,
        (Value::Number(x), Value::Number(y)) => match (x.as_f64(), y.as_f64()) {
            (Some(x), Some(y)) => x == y,
            _ => false,
        },
        (Value::String(x), Value::String(y)) => x == y,
        // Objetos e listas do JSON são referências distintas no JS.
        _ => false,
    }
}

/// Igualdade SameValueZero (chaves de Map/Set) para valores JSON. Objetos e
/// listas distintos nunca são iguais; `NaN` não existe em JSON.
pub fn mesmo_valor_zero(a: &Value, b: &Value) -> bool {
    estrito_igual(a, b)
}

pub fn mesmo_option(a: &Option<Value>, b: &Option<Value>) -> bool {
    match (a, b) {
        (None, None) => true,
        (Some(x), Some(y)) => mesmo_valor_zero(x, y),
        _ => false,
    }
}

/// Comparação relacional `a > b` depois de ToNumber nos dois lados.
pub fn maior_que(a: Option<&Value>, b: Option<&Value>) -> bool {
    let x = a.map(para_numero).unwrap_or(f64::NAN);
    let y = b.map(para_numero).unwrap_or(f64::NAN);
    x > y
}

pub fn espaco_js_char(c: char) -> bool {
    espaco_js(c)
}

pub fn aparar_js(s: &str) -> &str {
    aparar(s)
}

#[cfg(test)]
mod testes {
    use super::*;
    use serde_json::json;

    #[test]
    fn numeros_para_texto_iguais_ao_js() {
        for (valor, esperado) in [
            (0.0, "0"),
            (1.0, "1"),
            (-1.0, "-1"),
            (1.5, "1.5"),
            (0.1, "0.1"),
            (1e21, "1e+21"),
            (1e20, "100000000000000000000"),
            (1e-6, "0.000001"),
            (1e-7, "1e-7"),
            (1e-10, "1e-10"),
            (123456789012345680000.0, "123456789012345680000"),
            (5e-324, "5e-324"),
            (1.7976931348623157e308, "1.7976931348623157e+308"),
            (100.0, "100"),
            (1000000.0, "1000000"),
            (1234567.89, "1234567.89"),
            (0.000001234, "0.000001234"),
            (1.2345678901234568e21, "1.2345678901234568e+21"),
            (9007199254740992.0, "9007199254740992"),
            (9007199254740994.0, "9007199254740994"),
            (0.00001, "0.00001"),
            (1.23e-7, "1.23e-7"),
            (999999999999999999999.0, "1e+21"),
        ] {
            assert_eq!(numero_para_texto(valor), esperado, "valor {valor}");
        }
    }

    #[test]
    fn para_numero_igual_ao_js() {
        for (texto, esperado) in [
            ("", "0"),
            (" ", "0"),
            (" 12 ", "12"),
            ("0x10", "16"),
            ("0b101", "5"),
            ("0o17", "15"),
            ("1.", "1"),
            (".5", "0.5"),
            ("+5", "5"),
            ("-5", "-5"),
            ("1e3", "1000"),
            ("1E+3", "1000"),
            ("1e999", "Infinity"),
            ("-1e999", "-Infinity"),
            ("Infinity", "Infinity"),
            ("-Infinity", "-Infinity"),
            ("infinity", "NaN"),
            ("nan", "NaN"),
            ("1,5", "NaN"),
            ("12abc", "NaN"),
            ("\u{00a0}1\u{00a0}", "1"),
            ("\u{feff}7\u{feff}", "7"),
            ("\u{0085}1\u{0085}", "NaN"),
            ("0x", "NaN"),
            ("0x1g", "NaN"),
            ("2.5e-3", "0.0025"),
            ("  0b11  ", "3"),
            ("00012", "12"),
            ("-0", "0"),
        ] {
            let obtido = para_numero(&json!(texto));
            let alvo: f64 = match esperado {
                "NaN" => f64::NAN,
                "Infinity" => f64::INFINITY,
                "-Infinity" => f64::NEG_INFINITY,
                outro => outro.parse().unwrap(),
            };
            let igual = if alvo.is_nan() {
                obtido.is_nan()
            } else {
                obtido == alvo
            };
            assert!(igual, "texto {texto:?}: obtido {obtido} esperado {esperado}");
        }
    }

    #[test]
    fn arredondar_igual_ao_js() {
        for (valor, esperado) in [
            (2.5, 3.0),
            (-2.5, -2.0),
            (0.5, 1.0),
            (-0.5, 0.0),
            (0.49999999999999994, 0.0),
            (4503599627370497.0, 4503599627370497.0),
            (-4503599627370497.0, -4503599627370497.0),
            (2.4999999999999996, 2.0),
        ] {
            assert_eq!(arredondar(valor), esperado, "valor {valor}");
        }
    }

    #[test]
    fn texto_igual_ao_js() {
        for (entrada, esperado) in [
            ("  a\tb  ", "a b"),
            ("\u{0085}x\u{0085}", "\u{0085}x\u{0085}"),
            ("\u{feff} y \u{feff}", "y"),
            ("\u{00a0}z\u{00a0}", "z"),
            ("a\u{0000}b\u{001f}c", "a b c"),
            ("abc\u{2028}", "abc"),
        ] {
            assert_eq!(texto(Some(&json!(entrada)), 100), esperado, "entrada {entrada:?}");
        }
        assert_eq!(texto(Some(&json!(null)), 40), "");
        assert_eq!(texto(None, 40), "");
        // O JS devolveria um surrogate solto ao cortar o par; JSON não o representa,
        // então o Rust para antes do par (divergência documentada).
        assert_eq!(texto(Some(&json!("😀😀😀")), 5), "😀😀");
        assert_eq!(texto(Some(&json!(1234)), 40), "1234");
        assert_eq!(texto(Some(&json!([1, null, 2])), 40), "1,,2");
        assert_eq!(texto(Some(&json!({"a": 1})), 40), "[object Object]");
    }
}
