//! Leitor de JSON que aceita exatamente o que o `JSON.parse` do JavaScript aceita.
//!
//! O `serde_json` recusa três coisas que o `JSON.parse` aceita: número que estoura (`1e400` vira
//! `Infinity`), metade de par substituto escapada (`"\ud800"`) e aninhamento acima de 128. Um texto
//! que o Rust não lê e o JS lê poderia manter uma decisão antiga; por isso as fronteiras de texto
//! (corpo dos pedidos do celular, resposta do Telegram) passam por aqui. O leitor é iterativo:
//! aninhamento fundo não estoura a pilha.

/// Valor do JavaScript vindo do `JSON.parse`. Texto em UTF-16, como no JS.
#[derive(Clone, Debug, PartialEq)]
pub enum Js {
    Null,
    Bool(bool),
    Num(f64),
    Str(Vec<u16>),
    Arr(Vec<Js>),
    /// Chaves sem repetição, na ordem em que apareceram; repetida fica com o último valor.
    Obj(Vec<(Vec<u16>, Js)>),
}

impl Js {
    /// `v?.[chave]` com chave de texto (lista só pelo índice canônico; o resto dá `undefined`).
    pub fn get(&self, key: &str) -> Option<&Js> {
        match self {
            Js::Obj(fields) => {
                let k: Vec<u16> = key.encode_utf16().collect();
                fields.iter().find(|(name, _)| *name == k).map(|(_, v)| v)
            }
            Js::Arr(items) => {
                let canon = !key.is_empty() && (key == "0" || !key.starts_with('0')) && key.bytes().all(|b| b.is_ascii_digit());
                if !canon {
                    return None;
                }
                key.parse::<u32>().ok().filter(|n| *n < u32::MAX).and_then(|i| items.get(i as usize))
            }
            _ => None,
        }
    }

    /// `Boolean(v)`.
    pub fn truthy(&self) -> bool {
        match self {
            Js::Null => false,
            Js::Bool(b) => *b,
            Js::Num(n) => *n != 0.0 && !n.is_nan(),
            Js::Str(s) => !s.is_empty(),
            Js::Arr(_) | Js::Obj(_) => true,
        }
    }

    /// `String(v)` (lista junta com vírgula; `null` dentro dela vira vazio).
    pub fn to_js_string(&self) -> Vec<u16> {
        match self {
            Js::Null => "null".encode_utf16().collect(),
            Js::Bool(b) => b.to_string().encode_utf16().collect(),
            Js::Num(n) => crate::js::num_to_string(*n).encode_utf16().collect(),
            Js::Str(s) => s.clone(),
            Js::Obj(_) => "[object Object]".encode_utf16().collect(),
            Js::Arr(items) => {
                let mut out = Vec::new();
                for (i, item) in items.iter().enumerate() {
                    if i > 0 {
                        out.push(b',' as u16);
                    }
                    if !matches!(item, Js::Null) {
                        out.extend(item.to_js_string());
                    }
                }
                out
            }
        }
    }

    /// Texto Rust, se for texto JS bem formado (sem metade de par solta).
    pub fn as_str(&self) -> Option<String> {
        match self {
            Js::Str(s) => String::from_utf16(s).ok(),
            _ => None,
        }
    }
}

/// Descarte sem recursão: um valor aninhado fundo não estoura a pilha ao sair de cena.
impl Drop for Js {
    fn drop(&mut self) {
        fn children(v: &mut Js, stack: &mut Vec<Js>) {
            match v {
                Js::Arr(items) => stack.append(items),
                Js::Obj(fields) => stack.extend(fields.drain(..).map(|(_, v)| v)),
                _ => {}
            }
        }
        let mut stack = Vec::new();
        children(self, &mut stack);
        while let Some(mut v) = stack.pop() {
            children(&mut v, &mut stack);
        }
    }
}

impl From<&serde_json::Value> for Js {
    fn from(v: &serde_json::Value) -> Js {
        use serde_json::Value;
        match v {
            Value::Null => Js::Null,
            Value::Bool(b) => Js::Bool(*b),
            Value::Number(n) => Js::Num(n.as_f64().unwrap_or(f64::NAN)),
            Value::String(s) => Js::Str(s.encode_utf16().collect()),
            Value::Array(items) => Js::Arr(items.iter().map(Js::from).collect()),
            Value::Object(map) => Js::Obj(map.iter().map(|(k, v)| (k.encode_utf16().collect(), Js::from(v))).collect()),
        }
    }
}

enum Frame {
    Arr(Vec<Js>),
    Obj(Vec<(Vec<u16>, Js)>, Vec<u16>),
}

struct Parser<'a> {
    b: &'a [u8],
    s: &'a str,
    i: usize,
}

impl Parser<'_> {
    fn ws(&mut self) {
        while matches!(self.b.get(self.i), Some(b' ' | b'\t' | b'\n' | b'\r')) {
            self.i += 1;
        }
    }

    fn lit(&mut self, word: &str) -> Option<()> {
        if self.b[self.i..].starts_with(word.as_bytes()) {
            self.i += word.len();
            Some(())
        } else {
            None
        }
    }

    fn hex4(&mut self) -> Option<u16> {
        let h = self.b.get(self.i..self.i + 4)?;
        if !h.iter().all(u8::is_ascii_hexdigit) {
            return None;
        }
        self.i += 4;
        u16::from_str_radix(std::str::from_utf8(h).ok()?, 16).ok()
    }

    fn string(&mut self) -> Option<Vec<u16>> {
        if self.b.get(self.i) != Some(&b'"') {
            return None;
        }
        self.i += 1;
        let mut out = Vec::new();
        loop {
            let c = *self.b.get(self.i)?;
            match c {
                b'"' => {
                    self.i += 1;
                    return Some(out);
                }
                b'\\' => {
                    self.i += 1;
                    let e = *self.b.get(self.i)?;
                    self.i += 1;
                    let u = match e {
                        b'"' => 0x22,
                        b'\\' => 0x5C,
                        b'/' => 0x2F,
                        b'b' => 0x08,
                        b'f' => 0x0C,
                        b'n' => 0x0A,
                        b'r' => 0x0D,
                        b't' => 0x09,
                        b'u' => self.hex4()?,
                        _ => return None,
                    };
                    out.push(u);
                }
                0x00..=0x1F => return None,
                _ => {
                    // Caractere inteiro (o texto de entrada já é UTF-8 válido).
                    let ch = self.s[self.i..].chars().next()?;
                    self.i += ch.len_utf8();
                    let mut buf = [0u16; 2];
                    out.extend_from_slice(ch.encode_utf16(&mut buf));
                }
            }
        }
    }

    fn number(&mut self) -> Option<f64> {
        let start = self.i;
        if self.b.get(self.i) == Some(&b'-') {
            self.i += 1;
        }
        match self.b.get(self.i) {
            Some(b'0') => self.i += 1,
            Some(b'1'..=b'9') => {
                while matches!(self.b.get(self.i), Some(b'0'..=b'9')) {
                    self.i += 1;
                }
            }
            _ => return None,
        }
        if self.b.get(self.i) == Some(&b'.') {
            self.i += 1;
            if !matches!(self.b.get(self.i), Some(b'0'..=b'9')) {
                return None;
            }
            while matches!(self.b.get(self.i), Some(b'0'..=b'9')) {
                self.i += 1;
            }
        }
        if matches!(self.b.get(self.i), Some(b'e' | b'E')) {
            self.i += 1;
            if matches!(self.b.get(self.i), Some(b'+' | b'-')) {
                self.i += 1;
            }
            if !matches!(self.b.get(self.i), Some(b'0'..=b'9')) {
                return None;
            }
            while matches!(self.b.get(self.i), Some(b'0'..=b'9')) {
                self.i += 1;
            }
        }
        // `str::parse` arredonda corretamente e estoura para infinito, como o JS.
        self.s[start..self.i].parse::<f64>().ok()
    }

    fn key(&mut self) -> Option<Vec<u16>> {
        self.ws();
        let k = self.string()?;
        self.ws();
        if self.b.get(self.i) != Some(&b':') {
            return None;
        }
        self.i += 1;
        Some(k)
    }
}

fn insert(fields: &mut Vec<(Vec<u16>, Js)>, key: Vec<u16>, value: Js) {
    match fields.iter_mut().find(|(k, _)| *k == key) {
        Some(slot) => slot.1 = value,
        None => fields.push((key, value)),
    }
}

/// `JSON.parse(texto)`; `None` quando o JS lançaria `SyntaxError`.
pub fn parse(text: &str) -> Option<Js> {
    let mut p = Parser { b: text.as_bytes(), s: text, i: 0 };
    let mut stack: Vec<Frame> = Vec::new();
    'value: loop {
        p.ws();
        let mut v = match *p.b.get(p.i)? {
            b'{' => {
                p.i += 1;
                p.ws();
                if p.b.get(p.i) == Some(&b'}') {
                    p.i += 1;
                    Js::Obj(Vec::new())
                } else {
                    let k = p.key()?;
                    stack.push(Frame::Obj(Vec::new(), k));
                    continue 'value;
                }
            }
            b'[' => {
                p.i += 1;
                p.ws();
                if p.b.get(p.i) == Some(&b']') {
                    p.i += 1;
                    Js::Arr(Vec::new())
                } else {
                    stack.push(Frame::Arr(Vec::new()));
                    continue 'value;
                }
            }
            b'"' => Js::Str(p.string()?),
            b't' => {
                p.lit("true")?;
                Js::Bool(true)
            }
            b'f' => {
                p.lit("false")?;
                Js::Bool(false)
            }
            b'n' => {
                p.lit("null")?;
                Js::Null
            }
            b'-' | b'0'..=b'9' => Js::Num(p.number()?),
            _ => return None,
        };
        loop {
            p.ws();
            match stack.last_mut() {
                None => return (p.i == p.b.len()).then_some(v),
                Some(Frame::Arr(items)) => {
                    items.push(v);
                    match p.b.get(p.i) {
                        Some(b',') => {
                            p.i += 1;
                            continue 'value;
                        }
                        Some(b']') => {
                            p.i += 1;
                            let Some(Frame::Arr(items)) = stack.pop() else { unreachable!() };
                            v = Js::Arr(items);
                        }
                        _ => return None,
                    }
                }
                Some(Frame::Obj(fields, key)) => {
                    insert(fields, std::mem::take(key), v);
                    match p.b.get(p.i) {
                        Some(b',') => {
                            p.i += 1;
                            *key = p.key()?;
                            continue 'value;
                        }
                        Some(b'}') => {
                            p.i += 1;
                            let Some(Frame::Obj(fields, _)) = stack.pop() else { unreachable!() };
                            v = Js::Obj(fields);
                        }
                        _ => return None,
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn aceita_o_que_o_serde_recusa() {
        assert_eq!(parse("1e400"), Some(Js::Num(f64::INFINITY)));
        assert_eq!(parse("\"\\ud800\""), Some(Js::Str(vec![0xD800])));
        let deep = "[".repeat(100_000) + &"]".repeat(100_000);
        assert!(parse(&deep).is_some());
        assert_eq!(parse("{\"a\":1,\"b\":2,\"a\":3}"), Some(Js::Obj(vec![(vec![97], Js::Num(3.0)), (vec![98], Js::Num(2.0))])));
    }

    #[test]
    fn recusa_o_que_o_js_recusa() {
        for t in ["", " ", "01", "1.", ".1", "+1", "-", "1e", "[1,]", "{\"a\":1,}", "'a'", "\"\t\"", "\u{feff}1", "\"\\x\"", "[1] 2", "nul", "\"\\u12\""] {
            assert_eq!(parse(t), None, "{t:?}");
        }
    }
}
