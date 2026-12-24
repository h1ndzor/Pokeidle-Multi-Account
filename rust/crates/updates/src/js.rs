//! O pedaço da semântica do JavaScript de que as portas dependem: valor JSON com a ordem de
//! chaves do `Object.keys`, `JSON.stringify`, `String(n)`, `trim` e cortes em UTF-16.
use serde::de::{Deserialize, Deserializer, MapAccess, SeqAccess, Visitor};
use std::collections::HashMap;
use std::fmt;

pub const MAX_SEGURO: f64 = 9_007_199_254_740_991.0;

/// Valor vindo de JSON. `undefined` é representado por `None` em quem consulta.
#[derive(Clone, Debug, PartialEq, Default)]
pub enum Js {
    #[default]
    Null,
    Bool(bool),
    Num(f64),
    Str(String),
    Arr(Vec<Js>),
    /// Entradas já na ordem do `Object.keys`: índices inteiros crescentes, depois inserção.
    Obj(Vec<(String, Js)>),
}

impl Js {
    /// `JSON.parse`. Não aceita o que o `serde_json` recusa (ver README).
    pub fn parse(texto: &str) -> Result<Js, serde_json::Error> {
        serde_json::from_str(texto)
    }

    pub fn obj<const N: usize>(campos: [(&str, Js); N]) -> Js {
        Js::Obj(campos.into_iter().map(|(k, v)| (k.to_string(), v)).collect())
    }

    /// Propriedade própria de um objeto (as portas só consultam nomes, nunca índices).
    pub fn get(&self, chave: &str) -> Option<&Js> {
        match self {
            Js::Obj(campos) => campos.iter().find(|(k, _)| k == chave).map(|(_, v)| v),
            _ => None,
        }
    }

    /// Define uma propriedade como o JS: troca no lugar ou acrescenta no fim.
    pub fn set(&mut self, chave: &str, valor: Js) {
        if let Js::Obj(campos) = self {
            match campos.iter_mut().find(|(k, _)| k == chave) {
                Some(campo) => campo.1 = valor,
                None => campos.push((chave.to_string(), valor)),
            }
        }
    }

    pub fn as_num(&self) -> Option<f64> {
        match self {
            Js::Num(n) => Some(*n),
            _ => None,
        }
    }

    pub fn as_str(&self) -> Option<&str> {
        match self {
            Js::Str(s) => Some(s),
            _ => None,
        }
    }

    pub fn as_bool(&self) -> Option<bool> {
        match self {
            Js::Bool(b) => Some(*b),
            _ => None,
        }
    }

    pub fn truthy(&self) -> bool {
        match self {
            Js::Null => false,
            Js::Bool(b) => *b,
            Js::Num(n) => *n != 0.0 && !n.is_nan(),
            Js::Str(s) => !s.is_empty(),
            Js::Arr(_) | Js::Obj(_) => true,
        }
    }

    /// `JSON.stringify`.
    pub fn stringify(&self) -> String {
        let mut saida = String::new();
        self.escrever(&mut saida);
        saida
    }

    fn escrever(&self, saida: &mut String) {
        match self {
            Js::Null => saida.push_str("null"),
            Js::Bool(b) => saida.push_str(if *b { "true" } else { "false" }),
            Js::Num(n) if n.is_finite() => saida.push_str(&numero(*n)),
            Js::Num(_) => saida.push_str("null"),
            Js::Str(s) => escrever_texto(s, saida),
            Js::Arr(itens) => {
                saida.push('[');
                for (i, item) in itens.iter().enumerate() {
                    if i > 0 {
                        saida.push(',');
                    }
                    item.escrever(saida);
                }
                saida.push(']');
            }
            Js::Obj(campos) => {
                saida.push('{');
                for (i, (chave, valor)) in campos.iter().enumerate() {
                    if i > 0 {
                        saida.push(',');
                    }
                    escrever_texto(chave, saida);
                    saida.push(':');
                    valor.escrever(saida);
                }
                saida.push('}');
            }
        }
    }
}

fn escrever_texto(texto: &str, saida: &mut String) {
    // O serde_json escapa exatamente como o JSON.stringify para texto UTF-8 válido.
    saida.push_str(&serde_json::to_string(texto).unwrap_or_else(|_| "\"\"".into()));
}

impl From<bool> for Js {
    fn from(v: bool) -> Js {
        Js::Bool(v)
    }
}
impl From<f64> for Js {
    fn from(v: f64) -> Js {
        Js::Num(v)
    }
}
impl From<&str> for Js {
    fn from(v: &str) -> Js {
        Js::Str(v.to_string())
    }
}
impl From<String> for Js {
    fn from(v: String) -> Js {
        Js::Str(v)
    }
}
impl<T: Into<Js>> From<Option<T>> for Js {
    fn from(v: Option<T>) -> Js {
        v.map_or(Js::Null, Into::into)
    }
}

/// Índice de array canônico: o `Object.keys` os lista antes e em ordem numérica.
fn indice(chave: &str) -> Option<u32> {
    let canonico = chave == "0" || (!chave.starts_with('0') && !chave.is_empty());
    if !canonico || !chave.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    chave.parse::<u32>().ok().filter(|n| *n < u32::MAX)
}

struct Leitor;

impl<'de> Visitor<'de> for Leitor {
    type Value = Js;

    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("um valor JSON")
    }
    fn visit_unit<E>(self) -> Result<Js, E> {
        Ok(Js::Null)
    }
    fn visit_bool<E>(self, v: bool) -> Result<Js, E> {
        Ok(Js::Bool(v))
    }
    fn visit_i64<E>(self, v: i64) -> Result<Js, E> {
        Ok(Js::Num(v as f64))
    }
    fn visit_u64<E>(self, v: u64) -> Result<Js, E> {
        Ok(Js::Num(v as f64))
    }
    fn visit_f64<E>(self, v: f64) -> Result<Js, E> {
        Ok(Js::Num(v))
    }
    fn visit_str<E>(self, v: &str) -> Result<Js, E> {
        Ok(Js::Str(v.to_string()))
    }
    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Js, A::Error> {
        let mut itens = Vec::new();
        while let Some(item) = seq.next_element()? {
            itens.push(item);
        }
        Ok(Js::Arr(itens))
    }
    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Js, A::Error> {
        let mut campos: Vec<(String, Js)> = Vec::new();
        let mut posicao: HashMap<String, usize> = HashMap::new();
        while let Some((chave, valor)) = map.next_entry::<String, Js>()? {
            // Chave repetida: fica o último valor na posição da primeira.
            match posicao.get(&chave) {
                Some(&i) => campos[i].1 = valor,
                None => {
                    posicao.insert(chave.clone(), campos.len());
                    campos.push((chave, valor));
                }
            }
        }
        campos.sort_by_key(|(k, _)| indice(k).map_or((1, 0), |n| (0, n)));
        Ok(Js::Obj(campos))
    }
}

impl<'de> Deserialize<'de> for Js {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Js, D::Error> {
        d.deserialize_any(Leitor)
    }
}

/// `String(numero)` do ECMAScript.
pub fn numero(x: f64) -> String {
    if x.is_nan() {
        return "NaN".into();
    }
    if x == 0.0 {
        return "0".into();
    }
    if x < 0.0 {
        return format!("-{}", numero(-x));
    }
    if x.is_infinite() {
        return "Infinity".into();
    }
    let cientifico = format!("{x:e}");
    let (mantissa, expoente) = cientifico.split_once('e').unwrap_or((&cientifico, "0"));
    let digitos: String = mantissa.chars().filter(char::is_ascii_digit).collect();
    let k = digitos.len() as i32;
    let n = expoente.parse::<i32>().unwrap_or(0) + 1;
    if k <= n && n <= 21 {
        format!("{digitos}{}", "0".repeat((n - k) as usize))
    } else if 0 < n && n <= 21 {
        format!("{}.{}", &digitos[..n as usize], &digitos[n as usize..])
    } else if -6 < n && n <= 0 {
        format!("0.{}{digitos}", "0".repeat((-n) as usize))
    } else {
        let e = n - 1;
        let sinal = if e < 0 { '-' } else { '+' };
        let resto = if k == 1 { String::new() } else { format!(".{}", &digitos[1..]) };
        format!("{}{resto}e{sinal}{}", &digitos[..1], e.abs())
    }
}

/// `Number.isSafeInteger`.
pub fn inteiro_seguro(x: f64) -> bool {
    x.is_finite() && x.fract() == 0.0 && x.abs() <= MAX_SEGURO
}

/// `String.prototype.trim`: difere do `str::trim` em U+0085 e U+FEFF.
pub fn trim(texto: &str) -> &str {
    texto.trim_matches(|c: char| c != '\u{85}' && (c.is_whitespace() || c == '\u{feff}'))
}

/// `texto.length` (unidades UTF-16).
pub fn comprimento(texto: &str) -> usize {
    texto.chars().map(char::len_utf16).sum()
}

/// `texto.slice(0, max)` em UTF-16. Um par partido ao meio é descartado (ver README).
pub fn cortar(texto: &str, max: usize) -> String {
    let mut usado = 0;
    texto
        .chars()
        .take_while(|c| {
            usado += c.len_utf16();
            usado <= max
        })
        .collect()
}

/// `numero.toLocaleString('pt-BR', { maximumFractionDigits: casas })`: arredonda o decimal mais
/// curto do número, meio para cima, com "." no milhar e "," no decimal.
pub fn pt_br(x: f64, casas: usize) -> String {
    if x.is_nan() {
        return "NaN".into();
    }
    let sinal = if x.is_sign_negative() { "-" } else { "" };
    if x.is_infinite() {
        return format!("{sinal}∞");
    }
    let decimal = format!("{}", x.abs()); // sem expoente
    let (inteiro, fracao) = decimal.split_once('.').unwrap_or((&decimal, ""));
    let mut digitos: Vec<u8> = inteiro.bytes().chain(fracao.bytes().chain(std::iter::repeat(b'0')).take(casas)).collect();
    let mut inteiros = inteiro.len();
    if fracao.as_bytes().get(casas).is_some_and(|d| *d >= b'5') {
        let mut i = digitos.len();
        loop {
            if i == 0 {
                digitos.insert(0, b'1');
                inteiros += 1;
                break;
            }
            i -= 1;
            if digitos[i] == b'9' {
                digitos[i] = b'0';
            } else {
                digitos[i] += 1;
                break;
            }
        }
    }
    let mut saida = String::from(sinal);
    for (i, d) in digitos[..inteiros].iter().enumerate() {
        if i > 0 && (inteiros - i) % 3 == 0 {
            saida.push('.');
        }
        saida.push(char::from(*d));
    }
    let resto: String = digitos[inteiros..].iter().map(|&d| char::from(d)).collect();
    let resto = resto.trim_end_matches('0');
    if !resto.is_empty() {
        saida.push(',');
        saida.push_str(resto);
    }
    saida
}

/// `String(valor)` para os valores que um JSON carrega.
pub fn texto(valor: &Js) -> String {
    match valor {
        Js::Null => "null".into(),
        Js::Bool(b) => b.to_string(),
        Js::Num(n) => numero(*n),
        Js::Str(s) => s.clone(),
        Js::Arr(a) => a.iter().map(|v| if *v == Js::Null { String::new() } else { texto(v) }).collect::<Vec<_>>().join(","),
        Js::Obj(_) => "[object Object]".into(),
    }
}
