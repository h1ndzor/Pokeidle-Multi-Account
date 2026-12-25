//! Porta de `src/preferences-guard.js`: quando o `preferences.json` autoriza gravações.
use registro::js::{cortar, Js};

const MAX_SUFIXO: u32 = 100;

/// `REASONS[next]` do original: verdadeiro para os motivos próprios e também para
/// nomes herdados de `Object.prototype` (funções como `toString`, `hasOwnProperty`,
/// `constructor`… e o próprio `__proto__`). O motivo guardado é o texto do nome,
/// exatamente como o JS faz com a consulta `REASONS[next] ? next : ''`.
const MOTIVOS: &[&str] = &[
    "unreadable",
    "invalid",
    "constructor",
    "toString",
    "toLocaleString",
    "valueOf",
    "hasOwnProperty",
    "isPrototypeOf",
    "propertyIsEnumerable",
    "__proto__",
    "__defineGetter__",
    "__defineSetter__",
    "__lookupGetter__",
    "__lookupSetter__",
];

pub fn is_absent(codigo: Option<&str>) -> bool {
    codigo == Some("ENOENT")
}

pub fn valid_root(valor: &Js) -> bool {
    valor.is_obj()
}

/// Decisão da abertura.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Decisao {
    pub outcome: &'static str,
    pub reason: &'static str,
    pub preserve: bool,
}

pub fn classify_start(existe: bool, legivel: bool, valido: bool) -> Decisao {
    let (outcome, reason, preserve) = match (existe, legivel, valido) {
        (false, _, _) => ("first-run", "", false),
        (true, true, true) => ("normal", "", false),
        (true, false, _) => ("suspended", "unreadable", false),
        (true, true, false) => ("suspended", "invalid", true),
    };
    Decisao { outcome, reason, preserve }
}

/// Resultado de `startRead`.
#[derive(Debug, Clone, PartialEq)]
pub struct Abertura {
    pub decisao: Decisao,
    pub exists: bool,
    pub saved: Option<Js>,
}

/// `startRead`: `Ok(bytes lidos)` ou `Err(código do erro de leitura)`. Bytes que não são UTF-8
/// e JSON que o Rust não lê igual ao Node contam como inválidos (suspendem as gravações e
/// preservam o original).
pub fn start_read(leitura: Result<&[u8], Option<&str>>) -> Abertura {
    match leitura {
        Err(codigo) if is_absent(codigo) => Abertura { decisao: classify_start(false, false, false), exists: false, saved: None },
        Err(_) => Abertura { decisao: classify_start(true, false, false), exists: true, saved: None },
        Ok(cru) => {
            let salvo = std::str::from_utf8(cru)
                .ok()
                .and_then(|t| Js::parse(t).ok())
                // Muito funda não vira valores salvos: quem consome (clone,
                // comparação, gravação indentada) é recursivo — recusa segura.
                // (ver LIMITE_NIVEIS no lib.rs; o original aceita e é divergência
                // consciente, na mesma direção de "recusa a mais" do remoto.)
                .filter(|salvo| salvo.profundidade() <= crate::LIMITE_NIVEIS)
                .filter(valid_root);
            Abertura { decisao: classify_start(true, true, salvo.is_some()), exists: true, saved: salvo }
        }
    }
}

/// `uniqueCopyName`; `None` quando os nomes se esgotam.
pub fn unique_copy_name(base: &str, carimbo: &str, existe: impl Fn(&str) -> bool) -> Option<String> {
    let tronco = base.rfind('.').map_or(base, |i| &base[..i]);
    let extensao = if tronco.len() == base.len() { ".json" } else { &base[tronco.len()..] };
    let mut momento = String::new();
    for c in carimbo.chars() {
        if c.is_ascii_alphanumeric() || c == '-' {
            momento.push(c);
        } else {
            momento.extend(std::iter::repeat_n('-', c.len_utf16()));
        }
    }
    let momento = cortar(&momento, 40);
    let com = |sufixo: &str| {
        let meio = if momento.is_empty() { String::new() } else { format!("-{momento}") };
        format!("{tronco}.quebrado{meio}{sufixo}{extensao}")
    };
    std::iter::once(com(""))
        .chain((2..MAX_SUFIXO).map(|n| com(&format!("-{n}"))))
        .find(|nome| !existe(nome))
}

/// `createPreferencesGuard`.
#[derive(Default)]
pub struct Guarda {
    suspended: bool,
    reason: &'static str,
    carimbo: String,
}

impl Guarda {
    pub fn new(carimbo: &str) -> Guarda {
        Guarda { carimbo: carimbo.to_string(), ..Guarda::default() }
    }

    pub fn suspended(&self) -> bool {
        self.suspended
    }

    pub fn reason(&self) -> &'static str {
        self.reason
    }

    /// O primeiro motivo fica.
    pub fn suspend(&mut self, proximo: &str) {
        if self.suspended {
            return;
        }
        self.suspended = true;
        self.reason = MOTIVOS.iter().copied().find(|m| *m == proximo).unwrap_or("");
    }

    pub fn resume(&mut self) {
        self.suspended = false;
        self.reason = "";
    }

    pub fn can_save(&self) -> bool {
        !self.suspended
    }

    pub fn copy_name(&self, existe: impl Fn(&str) -> bool) -> Option<String> {
        unique_copy_name("preferences.json", &self.carimbo, existe)
    }
}
