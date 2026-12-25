//! O pedaço da semântica do JavaScript de que as portas dependem: valor JSON com a ordem de
//! chaves do `Object.keys`, `JSON.stringify`, `String(n)`, `trim` e cortes em UTF-16.
//!
//! Base igual à de `crates/dados/src/js.rs` (branch `exp/rust-nucleo-dados`), que ainda não
//! existe na base deste lote; unificar na junção.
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

/// Largura em bytes do caractere UTF-8 que começa com este byte.
fn largura_utf8(b: u8) -> usize {
    if b < 0x80 {
        1
    } else if b >= 0xF0 {
        4
    } else if b >= 0xE0 {
        3
    } else if b >= 0xC0 {
        2
    } else {
        1
    }
}

/// Escaneia o texto de um JSON e troca cada número que estoura o `f64` por um
/// marcador em texto; devolve o texto trocado e os valores na ordem.
///
/// O `JSON.parse` do JS devolve `±Infinity` para esses números (não é erro);
/// o `serde_json` os recusa, o que fazia um `preferences.json` aceitável pelo
/// original suspender as gravações à toa. O marcador usa BEL (\u0007), que
/// nunca aparece cru num texto JSON válido.
fn trocar_numeros_infinitos(texto: &str, nonce: u64) -> (String, Vec<f64>) {
    let bytes = texto.as_bytes();
    let mut saida = String::with_capacity(texto.len());
    let mut valores = Vec::new();
    let mut i = 0;
    let mut em_texto = false;
    let mut escapado = false;
    let digito = |j: usize| bytes.get(j).is_some_and(|c| c.is_ascii_digit());
    while i < bytes.len() {
        let b = bytes[i];
        let largura = largura_utf8(b);
        if em_texto {
            saida.push_str(&texto[i..i + largura]);
            if escapado {
                escapado = false;
            } else if b == b'\\' {
                escapado = true;
            } else if b == b'"' {
                em_texto = false;
            }
            i += largura;
            continue;
        }
        if b == b'"' {
            em_texto = true;
            saida.push('"');
            i += 1;
            continue;
        }
        if b >= 0x80 || (b != b'-' && !b.is_ascii_digit()) {
            saida.push_str(&texto[i..i + largura]);
            i += largura;
            continue;
        }
        // Token de número (ou algo que o serde rejeitará depois, sem tocar aqui).
        let inicio = i;
        if b == b'-' {
            i += 1;
        }
        if !digito(i) {
            saida.push_str(&texto[inicio..i]);
            continue;
        }
        if bytes[i] == b'0' {
            i += 1;
        } else {
            while digito(i) {
                i += 1;
            }
        }
        if bytes.get(i) == Some(&b'.') && digito(i + 1) {
            i += 2;
            while digito(i) {
                i += 1;
            }
        }
        if matches!(bytes.get(i), Some(b'e') | Some(b'E')) {
            let mut j = i + 1;
            if matches!(bytes.get(j), Some(b'+') | Some(b'-')) {
                j += 1;
            }
            if digito(j) {
                while digito(j) {
                    j += 1;
                }
                i = j;
            }
        }
        let token = &texto[inicio..i];
        let valor: f64 = token.parse().unwrap_or_else(|_| {
            if token.starts_with('-') {
                f64::NEG_INFINITY
            } else {
                f64::INFINITY
            }
        });
        if valor.is_finite() {
            saida.push_str(token);
        } else {
            let indice = valores.len();
            valores.push(valor);
            saida.push_str(&format!("\"\\u0007{nonce}:{indice}\\u0007\""));
        }
    }
    (saida, valores)
}

/// Índice guardado num marcador do nonce, se o texto é um.
fn marcador_de_infinito(texto: &str, nonce: u64) -> Option<usize> {
    let meio = texto.strip_prefix('\u{7}')?.strip_suffix('\u{7}')?;
    let (n, i) = meio.split_once(':')?;
    if n != nonce.to_string() {
        return None;
    }
    i.parse().ok()
}

/// Restaura os `±Infinity` nos valores marcados; devolve quantos achou.
/// Chaves de objeto não são tocadas (um marcador ali seria só texto).
fn restaurar_infinitos(js: Js, nonce: u64, valores: &[f64], achados: &mut usize) -> Js {
    match js {
        Js::Str(s) => match marcador_de_infinito(&s, nonce) {
            Some(i) if i < valores.len() => {
                *achados += 1;
                Js::Num(valores[i])
            }
            _ => Js::Str(s),
        },
        Js::Arr(itens) => Js::Arr(
            itens
                .into_iter()
                .map(|item| restaurar_infinitos(item, nonce, valores, achados))
                .collect(),
        ),
        Js::Obj(campos) => Js::Obj(
            campos
                .into_iter()
                .map(|(k, v)| (k, restaurar_infinitos(v, nonce, valores, achados)))
                .collect(),
        ),
        outro => outro,
    }
}

/// Nível máximo de aninhamento aceito no parse. O `JSON.parse` do JS não tem
/// limite fixo (estoura com a pilha do motor), então este é um limite de
/// segurança da porta, acima de qualquer estrutura real do app.
const LIMITE_NIVEIS: usize = 1000;

/// Maior aninhamento de listas/objetos fora de textos.
fn profundidade_maxima(texto: &str) -> usize {
    let bytes = texto.as_bytes();
    let mut nivel = 0usize;
    let mut maximo = 0usize;
    let mut em_texto = false;
    let mut escapado = false;
    let mut i = 0;
    while i < bytes.len() {
        let b = bytes[i];
        if em_texto {
            if escapado {
                escapado = false;
            } else if b == b'\\' {
                escapado = true;
            } else if b == b'"' {
                em_texto = false;
            }
            i += 1;
            continue;
        }
        match b {
            b'"' => em_texto = true,
            b'[' | b'{' => {
                nivel += 1;
                if nivel > maximo {
                    maximo = nivel;
                }
            }
            b']' | b'}' => nivel = nivel.saturating_sub(1),
            _ => {}
        }
        i += 1;
    }
    maximo
}

fn ler_com_serde(texto: &str) -> Result<Js, serde_json::Error> {
    let mut des = serde_json::Deserializer::from_str(texto);
    des.disable_recursion_limit();
    let js = Js::deserialize(&mut des)?;
    des.end()?; // conteúdo depois do valor é erro, como no from_str
    Ok(js)
}

impl Js {
    /// `JSON.parse`, só que mais rígido: surrogate solitário vira erro (a `String` do
    /// Rust não representa surrogate; o original aceita — divergência consciente da
    /// porta). Números fora do alcance do `f64` seguem o original (`±Infinity`, não
    /// erro) e a profundidade tem limite próprio de segurança, acima de qualquer
    /// estrutura real do app.
    pub fn parse(texto: &str) -> Result<Js, serde_json::Error> {
        if profundidade_maxima(texto) > LIMITE_NIVEIS {
            // Sem o limite do serde desligado, é o scanner que barra aqui.
            return serde_json::from_str(texto);
        }
        let mut nonce = 0u64;
        loop {
            let (trocado, valores) = trocar_numeros_infinitos(texto, nonce);
            if valores.is_empty() {
                return ler_com_serde(&trocado);
            }
            let js: Js = ler_com_serde(&trocado)?;
            let mut achados = 0;
            let js = restaurar_infinitos(js, nonce, &valores, &mut achados);
            if achados == valores.len() {
                return Ok(js);
            }
            nonce += 1;
            if nonce > 8 {
                // Marcador colidindo com texto real repetidas vezes: sem leitura
                // confiável por aqui, caia no erro do serde com o texto original.
                return serde_json::from_str(texto);
            }
        }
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

    /// `delete objeto[chave]`.
    pub fn remove(&mut self, chave: &str) {
        if let Js::Obj(campos) = self {
            campos.retain(|(k, _)| k != chave);
        }
    }

    /// Entradas próprias na ordem do `Object.keys`; vazio para o que não é objeto.
    pub fn entradas(&self) -> &[(String, Js)] {
        match self {
            Js::Obj(campos) => campos,
            _ => &[],
        }
    }

    /// `{ ...valor }`: listas e textos viram chaves "0", "1"…; o resto, objeto vazio.
    pub fn espalhar(valor: Option<&Js>) -> Js {
        let campos = match valor {
            Some(Js::Obj(c)) => c.clone(),
            Some(Js::Arr(a)) => a.iter().enumerate().map(|(i, v)| (i.to_string(), v.clone())).collect(),
            Some(Js::Str(s)) => s
                .encode_utf16()
                .enumerate()
                .map(|(i, u)| (i.to_string(), Js::Str(String::from_utf16_lossy(&[u]))))
                .collect(),
            _ => Vec::new(),
        };
        Js::Obj(campos)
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

    pub fn as_arr(&self) -> Option<&[Js]> {
        match self {
            Js::Arr(a) => Some(a),
            _ => None,
        }
    }

    pub fn is_obj(&self) -> bool {
        matches!(self, Js::Obj(_))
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

    /// `JSON.stringify(valor)`.
    pub fn stringify(&self) -> String {
        let mut saida = String::new();
        self.escrever(&mut saida, None);
        saida
    }

    /// `JSON.stringify(valor, null, 2)`.
    pub fn stringify_indentado(&self) -> String {
        let mut saida = String::new();
        self.escrever(&mut saida, Some(0));
        saida
    }

    fn escrever(&self, saida: &mut String, nivel: Option<usize>) {
        let quebra = |saida: &mut String, n: usize| {
            saida.push('\n');
            saida.extend(std::iter::repeat_n(' ', n * 2));
        };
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
                    if let Some(n) = nivel {
                        quebra(saida, n + 1);
                    }
                    item.escrever(saida, nivel.map(|n| n + 1));
                }
                if let (Some(n), false) = (nivel, itens.is_empty()) {
                    quebra(saida, n);
                }
                saida.push(']');
            }
            Js::Obj(campos) => {
                saida.push('{');
                for (i, (chave, valor)) in campos.iter().enumerate() {
                    if i > 0 {
                        saida.push(',');
                    }
                    if let Some(n) = nivel {
                        quebra(saida, n + 1);
                    }
                    escrever_texto(chave, saida);
                    saida.push(':');
                    if nivel.is_some() {
                        saida.push(' ');
                    }
                    valor.escrever(saida, nivel.map(|n| n + 1));
                }
                if let (Some(n), false) = (nivel, campos.is_empty()) {
                    quebra(saida, n);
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

/// O `\s` (e o `trim`) do JavaScript: difere do `char::is_whitespace` em U+0085 e U+FEFF.
pub fn espaco(c: char) -> bool {
    c != '\u{85}' && (c.is_whitespace() || c == '\u{feff}')
}

/// `String.prototype.trim`.
pub fn trim(texto: &str) -> &str {
    texto.trim_matches(espaco)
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
