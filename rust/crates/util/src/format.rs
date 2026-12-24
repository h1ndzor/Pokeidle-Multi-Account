//! Porta de `src/format.js`: números em pt-BR, formato compacto e completo, sem dependências.
//!
//! O `Intl.NumberFormat('pt-BR')` é reimplementado: tabela compacta do CLDR
//! pt-BR (mil, mi, bi, tri — acima de 1e12 segue com "tri"), separador de milhar
//! ".", decimal ",", arredondamento halfExpand para 1 (compacto) ou 3 (completo)
//! casas, e "-" preservado para -0. Inteiros até 2^53 são arredondados por
//! aritmética exata (igual ao Intl); acima disso seguem os dígitos curtos do
//! double, exatos em dígitos, como o JS usa para valores grandes.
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

/// Incrementa dígitos decimais exatos ("99" -> "100", "9" -> "10").
fn incrementar(s: &str) -> String {
    let mut b = s.as_bytes().to_vec();
    let mut i = b.len();
    while i > 0 {
        i -= 1;
        if b[i] == b'9' {
            b[i] = b'0';
        } else {
            b[i] += 1;
            return String::from_utf8(b).unwrap_or_default();
        }
    }
    format!("1{}", String::from_utf8(b).unwrap_or_default())
}

/// Décimos de D × 10^-f na escala 10^(k-1) por halfExpand, com dígitos exatos:
/// é o que o Intl usa quando o valor passa da aritmética exata do f64.
fn decimos_de_digitos(digs: &str, f: i64, k: i64) -> String {
    let shift = 1 - k - f;
    if shift >= 0 {
        return format!("{}{}", digs, "0".repeat(shift as usize));
    }
    let m = (-shift) as usize;
    if digs.len() <= m {
        return "0".to_string();
    }
    let (mantido, cortado) = digs.split_at(digs.len() - m);
    if cortado.as_bytes()[0] >= b'5' {
        incrementar(mantido)
    } else {
        mantido.to_string()
    }
}

/// Décimos de `a` (integral, acima de 2^53) na unidade 10^k. O Display do Rust expande
/// os dígitos curtos do double sem notação científica, igual ao String(a) do JS; nada
/// de divisão em f64 (que errava 1e35) nem de cast para i128 (que saturava em 1e51).
fn decimos_grande(a: f64, k: i64) -> String {
    let texto = format!("{}", a);
    let f = texto.split_once('.').map_or(0, |(_, frac)| frac.len()) as i64;
    let digs: String = texto.chars().filter(|c| c.is_ascii_digit()).collect();
    decimos_de_digitos(&digs, f, k)
}

/// dec >= 10000, com dec escrito só em dígitos ASCII.
fn dec_ge_10000(dec: &str) -> bool {
    dec.len() > 5 || (dec.len() == 5 && dec >= "10000")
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
    // Expoente da unidade escolhida (0, 3, 6, 9, 12).
    let escala = |i: Option<usize>| i.map_or(0, |i| 3 * (i as i64 + 1));
    let mut dec = if a > MAX_INTEIRO_EXATO {
        decimos_grande(a, escala(indice))
    } else {
        decimos(a, indice.map_or(1.0, |i| UNITS[i].0)).to_string()
    };
    // Se o arredondamento chega a 1000x a unidade, sobe para a próxima (até "tri").
    while dec_ge_10000(&dec) {
        match indice {
            None => indice = Some(0),
            Some(i) if i < UNITS.len() - 1 => indice = Some(i + 1),
            _ => break,
        }
        dec = if a > MAX_INTEIRO_EXATO {
            decimos_grande(a, escala(indice))
        } else {
            decimos(a, UNITS[indice.unwrap()].0).to_string()
        };
    }
    let digitos = if dec.len() > 1 { dec[..dec.len() - 1].to_string() } else { "0".to_string() };
    // No último slot ("tri") até 9999 o CLDR pt-BR usa "0000 tri": sem separador de milhar.
    let inteiro = if indice == Some(UNITS.len() - 1) && digitos.len() <= 4 { digitos } else { agrupar(&digitos) };
    let frac = dec[dec.len() - 1..].trim_end_matches('0').to_string();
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
    // Double integral: até 2^53, milésimos exatos; acima disso o Intl usa os dígitos curtos
    // do double (como String(a) no JS) e as casas viram zeros que não aparecem.
    let (inteiro, frac) = if a.fract() == 0.0 && a <= MAX_INTEIRO_EXATO {
        let q = (a as i128) * 1000;
        (agrupar(&(q / 1000).to_string()), decimais(q, 1000))
    } else if a.fract() == 0.0 {
        // Integral acima de 2^53: dígitos curtos, sem limite de tamanho (sem saturar i128).
        let digitos: String = format!("{}", a).chars().filter(|c| c.is_ascii_digit()).collect();
        (agrupar(&digitos), String::new())
    } else {
        // Fracionário só existe abaixo de 2^53: a * 1000 cabe em i128.
        let q = js_round(a * 1000.0) as i128;
        (agrupar(&(q / 1000).to_string()), decimais(q, 1000))
    };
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
