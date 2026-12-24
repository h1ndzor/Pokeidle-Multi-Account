//! Porta de `src/format.js`: números em pt-BR, formato compacto e completo, sem dependências.
//!
//! O `Intl.NumberFormat('pt-BR')` é reimplementado: tabela compacta do CLDR
//! pt-BR (mil, mi, bi, tri — acima de 1e12 segue com "tri"), separador de milhar
//! ".", decimal ",", arredondamento halfExpand para 1 (compacto) ou 3 (completo)
//! casas, e "-" preservado para -0. Inteiros até 2^53 são arredondados por
//! aritmética exata (igual ao Intl); os demais passam por f64, como o JS.
use serde_json::Value;

const UNITS: &[(f64, &str)] = &[(1_000.0, " mil"), (1_000_000.0, " mi"), (1_000_000_000.0, " bi"), (1_000_000_000_000.0, " tri")];
const MAX_INTEIRO_EXATO: f64 = 9_007_199_254_740_992.0; // 2^53

/// `Number.isFinite(value) ? value : 0` — só número finito passa; o resto vira 0.
fn valido(v: &Value) -> f64 {
    match v.as_f64() {
        Some(n) if n.is_finite() => n,
        _ => 0.0,
    }
}

/// `Math.round`: meio para cima (para +infinito), diferente do halfExpand nos negativos.
fn js_round(x: f64) -> f64 {
    let f = x.floor();
    if x - f >= 0.5 { f + 1.0 } else { f }
}

/// Décimos de `a/unidade` arredondados por halfExpand (empate para longe do zero).
/// Inteiro exato: aritmética exata, igual à expansão decimal que o Intl usa.
fn decimos(a: f64, unidade: f64) -> f64 {
    if a.fract() == 0.0 && a.abs() <= MAX_INTEIRO_EXATO {
        let n = a as i128;
        let u = unidade as i128;
        let q = (2 * n * 10 + u) / (2 * u); // metade para longe do zero (a já é |a|)
        q as f64
    } else {
        js_round(a / unidade * 10.0)
    }
}

/// Número JSON a partir de f64: inteiro vira inteiro, não finito vira null (como no JSON do JS).
fn num_json(x: f64) -> Value {
    if !x.is_finite() {
        return Value::Null;
    }
    if x.fract() == 0.0 && x.abs() < 9.0e15 {
        serde_json::Number::from(x as i64).into()
    } else {
        serde_json::Number::from_f64(x).into()
    }
}

/// Parte inteira com separador de milhar "." (pt-BR).
fn agrupar(inteiro: &str) -> String {
    let bytes = inteiro.as_bytes();
    let mut out = String::with_capacity(inteiro.len() + inteiro.len() / 3);
    for (i, b) in bytes.iter().enumerate() {
        if i > 0 && (bytes.len() - i) % 3 == 0 {
            out.push('.');
        }
        out.push(*b as char);
    }
    out
}

fn decimais(q: i128, divisor: i128) -> String {
    let resto = q % divisor;
    if resto == 0 {
        return String::new();
    }
    let texto = format!("{:0width$}", resto, width = (divisor as f64).log10() as usize);
    texto.trim_end_matches('0').to_string()
}

/// `compact(value)`: igual ao Intl compacto curto de pt-BR (máx. 1 casa).
pub fn compact(value: &Value) -> String {
    let v = valido(value);
    let negativo = v.is_sign_negative();
    let a = v.abs();
    let mut indice = UNITS.iter().rposition(|(u, _)| *u <= a);
    let mut dec = decimos(a, indice.map_or(1.0, |i| UNITS[i].0));
    // Se o arredondamento chega a 1000x a unidade, sobe para a próxima (até "tri").
    while dec >= 10000.0 {
        match indice {
            None => indice = Some(0),
            Some(i) if i < UNITS.len() - 1 => indice = Some(i + 1),
            _ => break,
        }
        dec = decimos(a, UNITS[indice.unwrap()].0);
    }
    let q = dec as i128;
    let digitos = (q / 10).to_string();
    // No último slot ("tri") até 9999 o CLDR pt-BR usa "0000 tri": sem separador de milhar.
    let inteiro = if indice == Some(UNITS.len() - 1) && digitos.len() <= 4 { digitos } else { agrupar(&digitos) };
    let frac = decimais(q, 10);
    let mut texto = String::new();
    if negativo {
        texto.push('-');
    }
    texto.push_str(&inteiro);
    if !frac.is_empty() {
        texto.push(',');
        texto.push_str(&frac);
    }
    if let Some(i) = indice {
        texto.push_str(UNITS[i].1);
    }
    texto
}

/// `full(value)`: pt-BR completo, sem casas fixas e com no máximo 3 decimais.
pub fn full(value: &Value) -> String {
    let v = valido(value);
    let negativo = v.is_sign_negative();
    let a = v.abs();
    // Double integral: até 2^53, milésimos exatos; acima disso, o Intl usa os dígitos curtos
    // (como String(a) no JS), que o Display do Rust reproduz.
    let q = if a.fract() == 0.0 && a <= MAX_INTEIRO_EXATO {
        (a as i128) * 1000
    } else if a.fract() == 0.0 && a < 1.0e33 {
        let digitos: String = format!("{}", a).chars().filter(|c| c.is_ascii_digit()).collect();
        digitos.parse::<i128>().unwrap_or(0) * 1000
    } else {
        js_round(a * 1000.0) as i128
    };
    let inteiro = agrupar(&(q / 1000).to_string());
    let frac = decimais(q, 1000);
    let mut texto = String::new();
    if negativo {
        texto.push('-');
    }
    texto.push_str(&inteiro);
    if !frac.is_empty() {
        texto.push(',');
        texto.push_str(&frac);
    }
    texto
}

/// Iguala o número com o JSON que o JS produziria (inteiro sem casa, não finito vira null).
pub fn num_para_json(x: f64) -> Value {
    num_json(x)
}
